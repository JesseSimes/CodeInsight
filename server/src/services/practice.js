// Stage 2 analyses, pure so they can be tested without a database.
const DAY_MS = 24 * 60 * 60 * 1000
const WINDOW_DAYS = 364 // the last 52 weeks
const DIFFICULTIES = ["Easy", "Medium", "Hard"]

const dayNumber = (iso) => Date.parse(iso.slice(0, 10) + "T00:00:00Z") / DAY_MS
const round1 = (n) => Math.round(n * 10) / 10
const countBy = (items) => items.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map())

// Consistency from solve dates (ISO strings, one per solve). The calendar day is taken as
// written, so a git date keeps the solver's own time zone.
const consistency = (dates, now = Date.now()) => {
    const days = [...new Set(dates.map(dayNumber))].sort((a, b) => a - b)
    const today = Math.floor(now / DAY_MS)
    let longest = 0, streak = 0, prev = null
    for (const d of days) {
        streak = d === prev + 1 ? streak + 1 : 1
        longest = Math.max(longest, streak)
        prev = d
    }
    const recent = days.filter(d => d > today - WINDOW_DAYS)
    const weekdays = Array(7).fill(0) // Monday first
    for (const date of dates) weekdays[(new Date(dayNumber(date) * DAY_MS).getUTCDay() + 6) % 7]++
    return {
        activeDays: recent.length,
        activeWeeks: new Set(recent.map(d => Math.floor((today - d) / 7))).size,
        // A streak still counts today if the last solve was yesterday.
        currentStreak: prev !== null && prev >= today - 1 ? streak : 0,
        longestStreak: longest,
        weekdays,
    }
}

// Attempts and success from Codeforces rows (see codeforces.summarize).
const solveStats = (rows) => {
    const solved = rows.filter(r => r.solvedAt)
    return {
        tried: rows.length,
        solved: solved.length,
        firstTry: solved.filter(r => r.failed.length === 0).length,
        // Submissions it took to get accepted, on average.
        attempts: solved.length ? round1(solved.reduce((n, r) => n + r.failed.length + 1, 0) / solved.length) : null,
    }
}

const attemptStats = (rows) => {
    const topics = [...new Set(rows.flatMap(r => r.topics))].map(topic => ({ topic, ...solveStats(rows.filter(r => r.topics.includes(topic))) }))
    return {
        ...solveStats(rows),
        submissions: rows.reduce((n, r) => n + r.failed.length + (r.solvedAt ? 1 : 0), 0),
        verdicts: [...countBy(rows.flatMap(r => r.failed))].map(([verdict, count]) => ({ verdict, count })).sort((a, b) => b.count - a.count),
        byDifficulty: DIFFICULTIES.map(difficulty => ({ difficulty, ...solveStats(rows.filter(r => r.difficulty === difficulty)) })),
        // Lowest solve rate first, among topics tried often enough to say something.
        hardestTopics: topics.filter(t => t.tried >= 3)
            .sort((a, b) => a.solved / a.tried - b.solved / b.tried || b.tried - a.tried).slice(0, 5),
        unsolved: rows.filter(r => !r.solvedAt)
            .sort((a, b) => b.failed.length - a.failed.length || b.firstAt.localeCompare(a.firstAt)).slice(0, 5)
            .map(r => ({ id: r.id, name: r.name, rating: r.rating, attempts: r.failed.length })),
    }
}

// LeetCode (topics and difficulty from the insights) next to Codeforces (solved rows).
const comparePlatforms = (lcTopics, lcDifficulty, cfRows) => {
    const cfSolved = cfRows.filter(r => r.solvedAt)
    const lc = new Map(lcTopics.map(t => [t.topic, t.easy + t.medium + t.hard]))
    const cf = countBy(cfSolved.flatMap(r => r.topics))
    const cfDifficulty = Object.fromEntries(DIFFICULTIES.map(d => [d, cfSolved.filter(r => r.difficulty === d).length]))
    return {
        solved: { leetcode: lcDifficulty.Easy + lcDifficulty.Medium + lcDifficulty.Hard, codeforces: cfSolved.length },
        difficulty: { leetcode: lcDifficulty, codeforces: cfDifficulty },
        topics: [...new Set([...lc.keys(), ...cf.keys()])]
            .map(topic => ({ topic, leetcode: lc.get(topic) || 0, codeforces: cf.get(topic) || 0 }))
            .sort((a, b) => b.leetcode + b.codeforces - a.leetcode - a.codeforces)
            .slice(0, 12),
    }
}

module.exports = { consistency, attemptStats, comparePlatforms }
