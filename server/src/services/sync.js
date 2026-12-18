const { run } = require("../config/neo4j")
const { readRepo } = require("./github")
const { fetchProblem } = require("./leetcode")
const { languageOf, candidatesFor } = require("./parse")

const notProblems = new Set() // slugs LeetCode said don't exist, e.g. "src", "readme"

// Runs fn over items with at most `limit` requests in flight.
const mapLimit = async (items, limit, fn) => {
    const out = []
    let i = 0
    const worker = async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]) } }
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
    return out
}

const repoKey = (repo) => `${repo.owner}/${repo.name}`.toLowerCase()

// Traverse the repo, resolve each solution file to a LeetCode problem, and
// replace this repo's SOLVED edges in the graph. Returns the problem count.
const syncRepo = async (userId, repo) => {
    const files = (await readRepo(repo.owner, repo.name))
        .filter(f => languageOf(f.path))
        .map(f => ({ ...f, language: languageOf(f.path), candidates: candidatesFor(f.path) }))

    const slugs = [...new Set(files.flatMap(f => f.candidates))].filter(s => !notProblems.has(s))
    const known = new Set((await run("MATCH (p:Problem) WHERE p.slug IN $slugs RETURN p.slug AS slug", { slugs })).map(r => r.slug))

    // shortcut: runs inside the request; move to a job queue if repos get past ~1000 new problems.
    const fetched = await mapLimit(slugs.filter(s => !known.has(s)), 4, async slug => {
        const problem = await fetchProblem(slug)
        if (!problem) notProblems.add(slug)
        return problem
    })
    const problems = fetched.filter(Boolean)
    await run(`UNWIND $problems AS p
        MERGE (x:Problem {slug: p.slug}) SET x.title = p.title, x.difficulty = p.difficulty
        WITH x, p UNWIND p.topics AS name
        MERGE (t:Topic {name: name}) MERGE (x)-[:TAGGED]->(t)`, { problems })
    problems.forEach(p => known.add(p.slug))

    const solved = new Map() // slug -> { languages, dates }
    for (const f of files) {
        const slug = f.candidates.find(c => known.has(c))
        if (!slug) continue
        const s = solved.get(slug) || { languages: new Set(), dates: new Set() }
        s.languages.add(f.language)
        f.dates.forEach(d => s.dates.add(new Date(d).toISOString())) // UTC, so strings sort and group by month
        solved.set(slug, s)
    }

    // LeetHub commits once per accepted submission, so commits = attempts and the first one = solve date.
    const rows = [...solved].map(([slug, s]) => ({
        slug,
        languages: [...s.languages],
        solvedAt: [...s.dates].sort()[0] || null,
        attempts: s.dates.size,
    }))

    const key = repoKey(repo)
    await run("MERGE (u:User {id: $userId}) WITH u OPTIONAL MATCH (u)-[r:SOLVED {repo: $key}]->() DELETE r", { userId, key })
    await run(`MATCH (u:User {id: $userId}) UNWIND $rows AS row
        MATCH (p:Problem {slug: row.slug})
        CREATE (u)-[:SOLVED {repo: $key, languages: row.languages, solvedAt: row.solvedAt, attempts: toInteger(row.attempts)}]->(p)`,
        { userId, key, rows })

    return solved.size
}

const unlinkRepo = (userId, repo) =>
    run("MATCH (:User {id: $userId})-[r:SOLVED {repo: $key}]->() DELETE r", { userId, key: repoKey(repo) })

module.exports = { syncRepo, unlinkRepo }
