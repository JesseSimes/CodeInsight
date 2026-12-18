// Turns repo file paths into candidate LeetCode slugs. Works for LeetHub-style
// folders ("0001-two-sum/two-sum.py") and flat ones ("solutions/TwoSum.java").
const LANGS = {
    py: "Python", java: "Java", cpp: "C++", cc: "C++", c: "C", js: "JavaScript", ts: "TypeScript",
    go: "Go", rs: "Rust", kt: "Kotlin", swift: "Swift", cs: "C#", rb: "Ruby", scala: "Scala",
    php: "PHP", sql: "SQL", dart: "Dart",
}

const languageOf = (path) => LANGS[path.split(".").pop().toLowerCase()] || null

const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")

// Possible slugs for one folder or file name; the problem catalog decides which is real.
// "0001-two-sum" -> two-sum, "3SumClosest" -> 3sum-closest, "LRUCache" -> lru-cache,
// "KthSmallestElementInABst" -> kth-smallest-element-in-a-bst, "With2Eggs" -> with-2-eggs.
const slugsOf = (name) => {
    const words = name
        .replace(/\.[^.]+$/, "")                  // extension
        .replace(/([a-z])([A-Z])/g, "$1-$2")      // TwoSum -> Two-Sum
        .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2") // LRUCache -> LRU-Cache, InABst -> In-A-Bst
    const digits = words.replace(/([a-zA-Z])(\d)/g, "$1-$2").replace(/(\d)([a-zA-Z])/g, "$1-$2")
    // Numbered prefix ("0001-", "1. ") stripped first, but "3Sum" or "01-matrix" kept as a fallback.
    return [words, digits].flatMap(w => [w.replace(/^\d+[\s._-]+/, ""), w]).map(slugify)
}

// Candidates from the file name and its folder name.
const candidatesFor = (path) => {
    const parts = path.split("/")
    const file = slugsOf(parts.pop())
    const folder = parts.length ? slugsOf(parts.pop()) : []
    return [...new Set([...folder, ...file])].filter(s => s.length > 1)
}

// The longest candidate that is a real problem: the most specific name wins, so
// "bestTimeToBuyAndSellStock/bestTimeToBuyAndSellStock.III.cpp" is part III, not the
// folder's problem, and "01-matrix" beats "matrix".
const bestSlug = (path, isProblem) =>
    candidatesFor(path).filter(isProblem).sort((a, b) => b.length - a.length)[0]

// files: current paths. dates: { path: [commit dates] } from git log, old paths included.
// Returns Map slug -> { languages, dates } for problems still in the repo. Dates under an
// old path (a renamed folder like "two-sum/" -> "0001-two-sum/") still count for the problem.
const groupSolves = (files, dates, isProblem) => {
    const solved = new Map()
    for (const path of files) {
        const slug = languageOf(path) && bestSlug(path, isProblem)
        if (!slug) continue
        const s = solved.get(slug) || { languages: new Set(), dates: new Set() }
        s.languages.add(languageOf(path))
        solved.set(slug, s)
    }
    for (const [path, list] of Object.entries(dates)) {
        const s = languageOf(path) && solved.get(bestSlug(path, c => solved.has(c)))
        if (s) list.forEach(d => s.dates.add(d)) // keeps the author's offset, so months are their local months
    }
    return solved
}

module.exports = { languageOf, candidatesFor, bestSlug, groupSolves }
