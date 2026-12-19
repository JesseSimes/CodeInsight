const { run } = require("../config/neo4j")

// Codeforces tags that match a LeetCode topic, so both platforms share the topic nodes.
// Tags with no LeetCode equivalent (constructive algorithms, flows, fft…) are left out.
const TOPICS = {
    "greedy": "Greedy", "math": "Math", "implementation": "Simulation", "dp": "Dynamic Programming",
    "brute force": "Enumeration", "binary search": "Binary Search", "sortings": "Sorting",
    "graphs": "Graph Theory", "dfs and similar": "Depth-First Search", "trees": "Tree",
    "number theory": "Number Theory", "combinatorics": "Combinatorics", "strings": "String",
    "bitmasks": "Bit Manipulation", "two pointers": "Two Pointers", "geometry": "Geometry",
    "dsu": "Union-Find", "divide and conquer": "Divide and Conquer", "interactive": "Interactive",
    "games": "Game Theory", "shortest paths": "Shortest Path", "probabilities": "Probability and Statistics",
    "hashing": "Hash Function", "matrices": "Matrix", "string suffix structures": "Suffix Array",
}

// shortcut: fixed rating bands for LeetCode-style difficulty, tune them if comparisons look off.
const difficultyOf = (rating) => rating == null ? null : rating < 1200 ? "Easy" : rating < 1900 ? "Medium" : "Hard"

const HANDLE = /^[A-Za-z0-9_.-]{3,24}$/

// Every submission of a handle, from the public API (no login, no key).
const fetchSubmissions = async (handle) => {
    let body = null
    try {
        const res = await fetch(`https://codeforces.com/api/user.status?handle=${encodeURIComponent(handle)}`,
            { signal: AbortSignal.timeout(30_000) })
        body = await res.json()
    } catch (error) {
        console.log("Codeforces API failed", error.message)
    }
    if (body?.status === "OK") return body.result
    throw new Error(/not found/i.test(body?.comment || "") ? "Codeforces handle not found" : "Codeforces is not answering, try again later")
}

// Pure: one row per problem tried. Verdicts after the first accepted one are ignored, so
// `failed` holds the failed attempts it took to solve it (or all of them if still unsolved).
// PARTIAL is a score on an optimization (marathon) problem, not a failure, so it is skipped.
const IGNORED = new Set(["TESTING", "SKIPPED", "PARTIAL"])
const summarize = (submissions) => {
    const problems = new Map()
    const ordered = submissions
        .filter(s => s.problem?.contestId && s.verdict && !IGNORED.has(s.verdict))
        .sort((a, b) => a.creationTimeSeconds - b.creationTimeSeconds)
    for (const s of ordered) {
        const id = `${s.problem.contestId}${s.problem.index}`
        const at = new Date(s.creationTimeSeconds * 1000).toISOString()
        if (!problems.has(id)) problems.set(id, {
            id, name: s.problem.name, rating: s.problem.rating ?? null, difficulty: difficultyOf(s.problem.rating),
            topics: [...new Set((s.problem.tags || []).map(t => TOPICS[t]).filter(Boolean))],
            firstAt: at, solvedAt: null, failed: [],
        })
        const p = problems.get(id)
        if (p.solvedAt) continue
        if (s.verdict === "OK") p.solvedAt = at
        else p.failed.push(s.verdict)
    }
    return [...problems.values()]
}

// Replace the user's Codeforces data in the graph. Returns the number of problems solved.
const syncCodeforces = async (userId, handle) => {
    const rows = summarize(await fetchSubmissions(handle))
    // One statement = one transaction, like the GitHub sync: old edges go only if new ones are written.
    await run(`MERGE (u:User {id: $userId}) SET u.syncedAt = timestamp()
        WITH u OPTIONAL MATCH (u)-[old:CF_TRIED]->() DELETE old
        WITH DISTINCT u UNWIND $rows AS row
        MERGE (p:CFProblem {id: row.id})
        SET p.name = row.name, p.rating = row.rating, p.difficulty = row.difficulty
        FOREACH (name IN row.topics | MERGE (t:Topic {name: name}) MERGE (p)-[:TAGGED]->(t))
        CREATE (u)-[:CF_TRIED {firstAt: row.firstAt, solvedAt: row.solvedAt, failed: row.failed}]->(p)`,
        { userId, rows })
    return rows.filter(r => r.solvedAt).length
}

const unlinkCodeforces = (userId) => run("MATCH (:User {id: $userId})-[r:CF_TRIED]->() DELETE r", { userId })

module.exports = { HANDLE, TOPICS, difficultyOf, summarize, syncCodeforces, unlinkCodeforces }
