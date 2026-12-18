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

module.exports = { languageOf, candidatesFor, toSlug }
