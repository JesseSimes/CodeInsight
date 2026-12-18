// Builds an anonymized dataset of LeetCode solve histories from public LeetHub repos, for the
// ML work. Reuses the app's own pipeline: readRepo (blobless clone + git log) and groupSolves.
//
//   cd server && node scripts/build-dataset.js --target 1000
//
// Options: --target N users to collect (default 1000), --min-solves N problems a repo needs to
// count (default 20), --concurrency N repos read at once (default 4), --seed N (default 42),
// --out DIR (default ../ml-service/data).
//
// Stop it any time and run it again: it skips repos it has already read.
// Needs Neo4j with the LeetCode catalog loaded (start the server once), and a GitHub token from
// GITHUB_TOKEN or a signed-in `gh` CLI (the search API needs one).
require("dotenv").config()
const fs = require("fs")
const path = require("path")
const crypto = require("crypto")
const { execFileSync } = require("child_process")
const { run } = require("../src/config/neo4j")
const { readRepo } = require("../src/services/github")
const { groupSolves, languageOf } = require("../src/services/parse")
const { monthWindows, anonId, shuffle, csvRow, solveRows, SOLVE_COLUMNS } = require("./dataset-lib")

const arg = (name, fallback) => {
    const i = process.argv.indexOf(`--${name}`)
    return i > -1 ? process.argv[i + 1] : fallback
}
const TARGET = Number(arg("target", 1000))
const MIN_SOLVES = Number(arg("min-solves", 20))
const CONCURRENCY = Number(arg("concurrency", 4))
const SEED = Number(arg("seed", 42))
const OUT = path.resolve(arg("out", path.join(__dirname, "../../ml-service/data")))

// LeetHub's default repo description, so the search finds repos LeetHub created.
const QUERY = '"Collection of LeetCode questions to ace the coding interview" fork:false size:>=30'
const FIRST_MONTH = "2020-08" // LeetHub's release

const file = (name) => path.join(OUT, name)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)

const token = () => {
    if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN
    try { return execFileSync("gh", ["auth", "token"], { encoding: "utf8" }).trim() } catch {
        throw new Error("Set GITHUB_TOKEN or sign in with `gh auth login`: GitHub search needs a token")
    }
}

// The private salt for user ids. Made once and kept next to the data, never committed.
const loadSalt = () => {
    if (!fs.existsSync(file(".salt"))) fs.writeFileSync(file(".salt"), crypto.randomBytes(32).toString("hex"))
    return fs.readFileSync(file(".salt"), "utf8").trim()
}

// Every matching repo, one search per creation month. Cached in candidates.json, which holds
// repo names: it stays on this machine (the data folder is gitignored).
const discover = async () => {
    if (fs.existsSync(file("candidates.json"))) return JSON.parse(fs.readFileSync(file("candidates.json"), "utf8"))
    const auth = { Authorization: `Bearer ${token()}`, Accept: "application/vnd.github+json" }
    const seen = new Map()
    for (const window of monthWindows(FIRST_MONTH)) {
        for (let page = 1; page <= 10; page++) {
            const url = `https://api.github.com/search/repositories?per_page=100&page=${page}&q=${encodeURIComponent(`${QUERY} created:${window}`)}`
            const res = await fetch(url, { headers: auth })
            if (res.status === 403 || res.status === 429) { // rate limited: wait for the reset
                const reset = Number(res.headers.get("x-ratelimit-reset")) * 1000
                const wait = Math.max(5000, reset - Date.now() + 1000)
                log(`search rate limit, waiting ${Math.round(wait / 1000)}s`)
                await sleep(wait); page--; continue
            }
            if (!res.ok) throw new Error(`GitHub search failed: ${res.status} ${await res.text()}`)
            const { items, total_count } = await res.json()
            for (const r of items) seen.set(r.full_name.toLowerCase(), { repo: r.full_name, owner: r.owner.login })
            await sleep(2100) // the search API allows 30 requests a minute
            if (page * 100 >= Math.min(total_count, 1000)) {
                if (total_count > 1000) log(`${window}: ${total_count} results, only the first 1000 are reachable`)
                break
            }
        }
        log(`${window}: ${seen.size} repos so far`)
    }
    const list = [...seen.values()]
    fs.writeFileSync(file("candidates.json"), JSON.stringify(list))
    return list
}

// The LeetCode problem list from Neo4j: what files are matched against, and problems.csv.
const loadProblems = async () => {
    const rows = await run(`MATCH (p:Problem) OPTIONAL MATCH (p)-[:TAGGED]->(t:Topic)
        RETURN p.slug AS slug, p.title AS title, p.difficulty AS difficulty, p.acRate AS acRate,
            p.paidOnly AS paidOnly, collect(t.name) AS topics ORDER BY slug`)
    if (rows.length < 1000) throw new Error("The LeetCode problem list isn't in Neo4j yet: start the server once and wait for 'Loaded … LeetCode problems'")
    fs.writeFileSync(file("problems.csv"),
        csvRow(["slug", "title", "difficulty", "ac_rate", "paid_only", "topics"]) +
        rows.map((p) => csvRow([p.slug, p.title, p.difficulty, p.acRate, p.paidOnly, [...p.topics].sort().join("|")])).join(""))
    return new Set(rows.map((p) => p.slug))
}

const main = async () => {
    fs.mkdirSync(OUT, { recursive: true })
    const salt = loadSalt()
    const known = await loadProblems()
    log(`${known.size} LeetCode problems`)

    const candidates = shuffle(await discover(), SEED)
    log(`${candidates.length} candidate repos`)

    // progress.jsonl: one line per repo read (name, status). Lets a stopped run carry on.
    const done = new Map()
    if (fs.existsSync(file("progress.jsonl"))) {
        for (const line of fs.readFileSync(file("progress.jsonl"), "utf8").split("\n").filter(Boolean)) {
            const p = JSON.parse(line); done.set(p.repo.toLowerCase(), p)
        }
    }
    if (!fs.existsSync(file("solves.csv"))) fs.writeFileSync(file("solves.csv"), csvRow(SOLVE_COLUMNS))
    const owners = new Set([...done.values()].filter((p) => p.status === "kept").map((p) => p.owner.toLowerCase()))
    let kept = owners.size
    const record = (entry) => fs.appendFileSync(file("progress.jsonl"), JSON.stringify(entry) + "\n")

    // One repo per person: a second repo from the same owner would count them twice.
    const queue = candidates.filter((c) => !done.has(c.repo.toLowerCase()))
    log(`${kept} users already collected, ${queue.length} repos left to try`)

    const worker = async () => {
        while (kept < TARGET && queue.length) {
            const { repo, owner } = queue.shift()
            if (owners.has(owner.toLowerCase())) { record({ repo, owner, status: "duplicate-owner" }); continue }
            const [o, n] = repo.split("/")
            try {
                const { files, dates } = await readRepo(o, n)
                const solved = groupSolves(files, dates, (s) => known.has(s))
                const code = files.filter(languageOf).length
                if (solved.size < MIN_SOLVES) { record({ repo, owner, status: "too-few", solved: solved.size }); continue }
                if (kept >= TARGET) break // another worker reached the target meanwhile; this repo is retried next run
                if (owners.has(owner.toLowerCase())) { record({ repo, owner, status: "duplicate-owner" }); continue }
                owners.add(owner.toLowerCase())
                kept++
                fs.appendFileSync(file("solves.csv"), solveRows(anonId(salt, owner), solved).map((r) => csvRow(SOLVE_COLUMNS.map((c) => r[c]))).join(""))
                record({ repo, owner, status: "kept", solved: solved.size, codeFiles: code })
                log(`kept ${kept}/${TARGET}: ${solved.size} problems`)
            } catch (error) {
                record({ repo, owner, status: "failed", error: error.message })
            }
        }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker))

    const lines = fs.readFileSync(file("solves.csv"), "utf8").split("\n").length - 2
    fs.writeFileSync(file("manifest.json"), JSON.stringify({
        built: new Date().toISOString(),
        users: kept,
        solves: lines,
        problems: known.size,
        minSolves: MIN_SOLVES,
        seed: SEED,
        source: `GitHub repositories matching: ${QUERY}`,
        files: {
            "solves.csv": "One row per user and problem: user_id (pseudonym), problem (LeetCode slug), solved_at (first commit, UTC), attempts (commits), languages",
            "problems.csv": "LeetCode problems: slug, title, difficulty, ac_rate, paid_only, topics",
        },
    }, null, 2))
    log(`done: ${kept} users, ${lines} solves in ${OUT}`)
    process.exit(0)
}

main().catch((error) => { console.error(error.message); process.exit(1) })
