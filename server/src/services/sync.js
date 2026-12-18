const { run } = require("../config/neo4j")
const { readRepo } = require("./github")
const { fetchProblem, fetchCatalog } = require("./leetcode")
const { languageOf, candidatesFor, groupSolves } = require("./parse")

const notProblems = new Set() // slugs LeetCode said don't exist, e.g. "src", "readme"

// Runs fn over items with at most `limit` requests in flight.
const mapLimit = async (items, limit, fn) => {
    const out = []
    let i = 0
    const worker = async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]) } }
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
    return out
}

const saveProblems = (problems) => run(`UNWIND $problems AS p
    MERGE (x:Problem {slug: p.slug})
    SET x.title = p.title, x.difficulty = p.difficulty, x.acRate = p.acRate, x.paidOnly = p.paidOnly
    WITH x, p UNWIND p.topics AS name
    MERGE (t:Topic {name: name}) MERGE (x)-[:TAGGED]->(t)`, { problems })

// The whole LeetCode problem set in the graph: syncs skip per-problem lookups and
// recommendations can pick problems nobody has solved yet. Reloaded when over a week old,
// for new problems and fresh acceptance rates.
const WEEK_MS = 7 * 24 * 60 * 60 * 1000
const loadCatalog = async () => {
    const [catalog] = await run("MATCH (c:Catalog) RETURN c.loadedAt AS loadedAt")
    if (catalog && Date.now() - catalog.loadedAt < WEEK_MS) return
    const problems = await fetchCatalog()
    await saveProblems(problems)
    await run("MERGE (c:Catalog) SET c.loadedAt = timestamp()")
    console.log(`Loaded ${problems.length} LeetCode problems`)
}

const repoKey = (repo) => `${repo.owner}/${repo.name}`.toLowerCase()

// Traverse the repo, resolve each solution file to a LeetCode problem, and
// replace this repo's SOLVED edges in the graph. Returns the problem count.
const syncRepo = async (userId, repo) => {
    const { files, dates } = await readRepo(repo.owner, repo.name)

    const slugs = [...new Set(files.filter(languageOf).flatMap(candidatesFor))].filter(s => !notProblems.has(s))
    const known = new Set((await run("MATCH (p:Problem) WHERE p.slug IN $slugs RETURN p.slug AS slug", { slugs })).map(r => r.slug))

    // shortcut: runs inside the request; move to a job queue if repos get past ~1000 new problems.
    const fetched = await mapLimit(slugs.filter(s => !known.has(s)), 4, async slug => {
        const problem = await fetchProblem(slug)
        if (!problem) notProblems.add(slug)
        return problem
    })
    const problems = fetched.filter(Boolean)
    await saveProblems(problems)
    problems.forEach(p => known.add(p.slug))

    const solved = groupSolves(files, dates, s => known.has(s))

    // LeetHub commits once per accepted submission, so commits = attempts and the first one = solve date.
    const rows = [...solved].map(([slug, s]) => ({
        slug,
        languages: [...s.languages],
        solvedAt: [...s.dates].sort((a, b) => Date.parse(a) - Date.parse(b))[0] || null,
        attempts: s.dates.size,
    }))

    const key = repoKey(repo)
    // One statement = one transaction: the old edges are only gone if the new ones are written.
    // SET locks the user node first, so a second sync of the same user waits instead of
    // interleaving and leaving duplicate edges.
    await run(`MERGE (u:User {id: $userId}) SET u.syncedAt = timestamp()
        WITH u OPTIONAL MATCH (u)-[old:SOLVED {repo: $key}]->() DELETE old
        WITH DISTINCT u UNWIND $rows AS row
        MATCH (p:Problem {slug: row.slug})
        CREATE (u)-[:SOLVED {repo: $key, languages: row.languages, solvedAt: row.solvedAt, attempts: toInteger(row.attempts)}]->(p)`,
        { userId, key, rows })

    return solved.size
}

const unlinkRepo = (userId, repo) =>
    run("MATCH (:User {id: $userId})-[r:SOLVED {repo: $key}]->() DELETE r", { userId, key: repoKey(repo) })

module.exports = { syncRepo, unlinkRepo, loadCatalog }
