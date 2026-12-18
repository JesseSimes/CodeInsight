// Turns repo file paths into candidate LeetCode slugs. Works for LeetHub-style
// folders ("0001-two-sum/two-sum.py") and flat ones ("solutions/TwoSum.java").
const LANGS = {
    py: "Python", java: "Java", cpp: "C++", cc: "C++", c: "C", js: "JavaScript", ts: "TypeScript",
    go: "Go", rs: "Rust", kt: "Kotlin", swift: "Swift", cs: "C#", rb: "Ruby", scala: "Scala",
    php: "PHP", sql: "SQL", dart: "Dart",
}

const languageOf = (path) => LANGS[path.split(".").pop().toLowerCase()] || null

const toSlug = (name) => name
    .replace(/\.[^.]+$/, "")                 // extension
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")  // TwoSum -> Two-Sum
    .toLowerCase()
    .replace(/^\d+[\s._-]*/, "")             // "0001-", "1. "
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")

// Folder name first: in LeetHub repos the folder is the reliable one.
const candidatesFor = (path) => {
    const parts = path.split("/")
    const file = toSlug(parts.pop())
    const folder = parts.length ? toSlug(parts.pop()) : ""
    return [...new Set([folder, file])].filter(s => s.length > 1)
}

// files: current paths. dates: { path: [commit dates] } from git log, old paths included.
// Returns Map slug -> { languages, dates } for problems still in the repo. Dates under an
// old path (a renamed folder like "two-sum/" -> "0001-two-sum/") still count for the problem.
const groupSolves = (files, dates, isProblem) => {
    const solved = new Map()
    for (const path of files) {
        const slug = languageOf(path) && candidatesFor(path).find(isProblem)
        if (!slug) continue
        const s = solved.get(slug) || { languages: new Set(), dates: new Set() }
        s.languages.add(languageOf(path))
        solved.set(slug, s)
    }
    for (const [path, list] of Object.entries(dates)) {
        const s = languageOf(path) && solved.get(candidatesFor(path).find(c => solved.has(c)))
        if (s) list.forEach(d => s.dates.add(d)) // keeps the author's offset, so months are their local months
    }
    return solved
}

module.exports = { languageOf, candidatesFor, toSlug, groupSolves }
