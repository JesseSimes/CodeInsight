// Stage 4 analyses, pure so they can be tested without a database.
// solves: [{ at (ISO date), platform: "leetcode" | "codeforces", difficulty, rating }], one per problem.
const DAY_MS = 24 * 60 * 60 * 1000
const HARDER = new Set(["Medium", "Hard"])
const LOW = new Set(["none", "weak"])

// The calendar day as written, so a git date keeps the solver's own time zone (as in practice.js).
const dayNumber = (iso) => Date.parse(iso.slice(0, 10) + "T00:00:00Z") / DAY_MS
// Day 0 (1970-01-01) was a Thursday, so a week starts on the day where (day + 3) % 7 is 0: Monday.
const weekOf = (day) => day - ((day + 3) % 7)
const isoDay = (day) => new Date(day * DAY_MS).toISOString().slice(0, 10)
const mean = (xs) => xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null
const share = (part, whole) => whole ? Math.round((part / whole) * 100) / 100 : null

// Difficulty over time, per quarter, separately per platform (their active years can differ):
// the last `limit` quarters with a solve on that platform, and a trend of the last 4 of them
// against the 4 before. LeetCode: solves per difficulty and the medium-or-hard share.
// Codeforces: solves and the mean rating of the rated ones.
const quarterOf = (at) => {
    const [year, month] = at.slice(0, 7).split("-").map(Number)
    return `${year} Q${Math.ceil(month / 3)}`
}

const byQuarter = (solves, limit) => {
    const groups = new Map()
    for (const s of solves) {
        const q = quarterOf(s.at)
        if (!groups.has(q)) groups.set(q, [])
        groups.get(q).push(s)
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-limit)
}

// The last 4 rows against the 4 before them, by a summary of the solves in each window.
const trend = (rows, summarize) => rows.length < 2 ? null : {
    before: summarize(rows.slice(Math.max(0, rows.length - 8), Math.max(1, rows.length - 4)).flatMap(r => r.solves)),
    recent: summarize(rows.slice(Math.max(1, rows.length - 4)).flatMap(r => r.solves)),
}

const harderShare = (solves) => share(solves.filter(s => HARDER.has(s.difficulty)).length, solves.length)
const meanRating = (solves) => mean(solves.filter(s => s.rating).map(s => s.rating))

const progression = (solves, limit = 12) => {
    const lc = byQuarter(solves.filter(s => s.platform === "leetcode"), limit).map(([quarter, list]) => ({ quarter, solves: list }))
    const cf = byQuarter(solves.filter(s => s.platform === "codeforces"), limit).map(([quarter, list]) => ({ quarter, solves: list }))
    const count = (list, d) => list.filter(s => s.difficulty === d).length
    return {
        leetcode: {
            quarters: lc.map(({ quarter, solves: l }) => ({ quarter, Easy: count(l, "Easy"), Medium: count(l, "Medium"), Hard: count(l, "Hard"), harderShare: harderShare(l) })),
            trend: trend(lc, l => ({ harderShare: harderShare(l) })),
        },
        codeforces: {
            quarters: cf.map(({ quarter, solves: l }) => ({ quarter, solved: l.length, meanRating: meanRating(l) })),
            trend: trend(cf, l => ({ meanRating: meanRating(l) })),
        },
    }
}

// Solves per week against the user's goals: this week, the last `weeks` weeks, and the streak of
// weeks in a row that met the goals (this week counts once it is met).
const weeklyProgress = (solves, goals, now = Date.now(), weeks = 8) => {
    const counts = new Map()
    for (const s of solves) {
        const w = weekOf(dayNumber(s.at))
        const c = counts.get(w) || { problems: 0, harder: 0 }
        c.problems++
        if (HARDER.has(s.difficulty)) c.harder++
        counts.set(w, c)
    }
    const today = Math.floor(now / DAY_MS)
    const current = weekOf(today)
    const at = (w) => counts.get(w) || { problems: 0, harder: 0 }
    const met = (c) => Boolean(goals) && c.problems >= goals.weeklyProblems && c.harder >= goals.weeklyHarder
    const history = Array.from({ length: weeks }, (_, i) => {
        const w = current - 7 * (weeks - 1 - i)
        return { start: isoDay(w), ...at(w), met: goals ? met(at(w)) : null }
    })
    let streak = 0
    const first = Math.min(...counts.keys(), current)
    for (let w = current - 7; w >= first && met(at(w)); w -= 7) streak++
    if (met(at(current))) streak++
    return { goals: goals || null, thisWeek: history.at(-1), daysLeft: 7 - (today - current), history, streak }
}

// The prerequisite chain up to a target topic, in learning order. nodes: the knowledge tree's
// [{ topic, depth, level }], edges: [[from, to]]. A step is done once its level is developing or
// strong, next when all of its prerequisites are done, otherwise later.
const learningPath = (nodes, edges, target) => {
    const byName = Object.fromEntries(nodes.map(n => [n.topic, n]))
    if (!byName[target]) return null
    const parents = {}
    for (const [from, to] of edges) (parents[to] ||= []).push(from)
    const chain = new Set([target]), queue = [target]
    while (queue.length) for (const p of parents[queue.shift()] || []) if (!chain.has(p)) { chain.add(p); queue.push(p) }
    const done = (name) => !LOW.has(byName[name].level)
    const steps = [...chain].map(name => byName[name])
        .sort((a, b) => a.depth - b.depth || a.topic.localeCompare(b.topic))
        .map(n => ({
            topic: n.topic, level: n.level, depth: n.depth,
            status: done(n.topic) ? "done" : (parents[n.topic] || []).every(done) ? "next" : "later",
        }))
    return { target, steps, done: steps.filter(s => s.status === "done").length }
}

// Without a chosen target: the deepest topic still to learn, for the longest useful path.
const defaultTarget = (nodes) => nodes.filter(n => LOW.has(n.level))
    .sort((a, b) => b.depth - a.depth || a.topic.localeCompare(b.topic))[0]?.topic ?? null

module.exports = { progression, weeklyProgress, learningPath, defaultTarget }
