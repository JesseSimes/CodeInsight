// Pure helpers for build-dataset.js, kept apart so they can be tested without git or Neo4j.
const crypto = require("crypto")

// GitHub search returns at most 1000 results per query, so the search runs one creation month
// at a time. "2020-09" to Dec 2020 -> ["2020-09-01..2020-09-30", ..., "2020-12-01..2020-12-31"].
const monthWindows = (from, until = new Date()) => {
    const windows = []
    let [y, m] = from.split("-").map(Number)
    while (y < until.getUTCFullYear() || (y === until.getUTCFullYear() && m <= until.getUTCMonth() + 1)) {
        const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
        const mm = String(m).padStart(2, "0")
        windows.push(`${y}-${mm}-01..${y}-${mm}-${last}`)
        if (++m > 12) { m = 1; y++ }
    }
    return windows
}

// A stable pseudonym: the same owner always gets the same id, but the id can't be turned back
// into a GitHub name without the private salt.
const anonId = (salt, owner) => crypto.createHmac("sha256", salt).update(owner.toLowerCase()).digest("hex").slice(0, 12)

// Seeded shuffle (mulberry32 + Fisher-Yates), so the same seed samples the same repos.
const shuffle = (items, seed) => {
    let a = seed >>> 0
    const random = () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    const out = [...items]
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]]
    }
    return out
}

const csvCell = (v) => {
    const s = v === null || v === undefined ? "" : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const csvRow = (values) => values.map(csvCell).join(",") + "\n"

// solved: Map slug -> { languages: Set, dates: Set } from groupSolves.
// One row per problem, oldest first. solved_at is the first commit in UTC; attempts = commits.
const solveRows = (userId, solved) => [...solved]
    .map(([slug, s]) => {
        const times = [...s.dates].map(Date.parse).filter(Number.isFinite).sort((a, b) => a - b)
        return {
            user_id: userId,
            problem: slug,
            solved_at: times.length ? new Date(times[0]).toISOString() : "",
            attempts: s.dates.size,
            languages: [...s.languages].sort().join("|"),
        }
    })
    // Undated rows last; ISO strings sort by time with a plain comparison.
    .sort((a, b) => (!a.solved_at - !b.solved_at) || (a.solved_at < b.solved_at ? -1 : a.solved_at > b.solved_at ? 1 : 0)
        || (a.problem < b.problem ? -1 : 1))

const SOLVE_COLUMNS = ["user_id", "problem", "solved_at", "attempts", "languages"]

module.exports = { monthWindows, anonId, shuffle, csvRow, solveRows, SOLVE_COLUMNS }
