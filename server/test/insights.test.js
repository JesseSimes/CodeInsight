const test = require("node:test")
const assert = require("node:assert")
const { candidatesFor, languageOf, groupSolves } = require("../src/services/parse")
const { parseRepoUrl, parseLog } = require("../src/services/github")
const { buildInsights } = require("../src/services/insights")

test("repo paths become LeetCode slugs", () => {
    assert.deepStrictEqual(candidatesFor("0001-two-sum/two-sum.py"), ["two-sum"])
    assert.deepStrictEqual(candidatesFor("solutions/TwoSum.java"), ["solutions", "two-sum"])
    assert.deepStrictEqual(candidatesFor("1. Two Sum.cpp"), ["two-sum"])
    assert.strictEqual(languageOf("a/b.rs"), "Rust")
    assert.strictEqual(languageOf("README.md"), null)
})

test("repo urls parse", () => {
    assert.deepStrictEqual(parseRepoUrl("https://github.com/jo/leet.code.git"), { owner: "jo", name: "leet.code" })
    assert.deepStrictEqual(parseRepoUrl("jo/leet"), { owner: "jo", name: "leet" })
    assert.strictEqual(parseRepoUrl("https://evil.com/jo/leet"), null)
    assert.strictEqual(parseRepoUrl(""), null)
})

test("git log becomes per-file commit dates", () => {
    const log = ">2026-03-02T10:00:00+05:30\n\na/x.py\nREADME.md\n>2026-01-05T09:00:00+00:00\n\na/x.py\n"
    assert.deepStrictEqual(parseLog(log), {
        "a/x.py": ["2026-03-02T10:00:00+05:30", "2026-01-05T09:00:00+00:00"],
        "README.md": ["2026-03-02T10:00:00+05:30"],
    })
})

test("a renamed folder keeps its old commit dates", () => {
    const files = ["0001-two-sum/0001-two-sum.py", "0001-two-sum/README.md", "notes/todo.py"]
    const dates = {
        "0001-two-sum/0001-two-sum.py": ["2026-06-01T10:00:00Z"],     // the rename commit
        "two-sum/two-sum.py": ["2025-02-10T10:00:00Z", "2025-01-10T10:00:00+05:30"],
        "0001-two-sum/README.md": ["2026-06-01T10:00:00Z"],
        "notes/todo.py": ["2026-01-01T00:00:00Z"],                   // not a problem
    }
    const solved = groupSolves(files, dates, s => s === "two-sum")
    assert.deepStrictEqual([...solved.keys()], ["two-sum"])
    const s = solved.get("two-sum")
    assert.deepStrictEqual([...s.languages], ["Python"])
    assert.deepStrictEqual([...s.dates].sort(), ["2025-01-10T04:30:00.000Z", "2025-02-10T10:00:00.000Z", "2026-06-01T10:00:00.000Z"])
})

// n easy, medium and hard solves of one topic, all solved at `at` (undated when omitted).
const solves = (easy, medium, hard, at) => [
    ...Array(easy).fill({ difficulty: "Easy", at }),
    ...Array(medium).fill({ difficulty: "Medium", at }),
    ...Array(hard).fill({ difficulty: "Hard", at }),
]

test("insights find strengths, weaknesses and the learning frontier", () => {
    const stats = [
        { topic: "Array", solves: solves(5, 4, 1) },      // 16 strong
        { topic: "Recursion", solves: solves(1, 0, 0) },  // 1 weak
        { topic: "Memoization", solves: solves(0, 0, 0) },
        { topic: "Dynamic Programming", solves: solves(0, 1, 0) }, // 2 weak
        { topic: "Hash Table", solves: solves(3, 0, 0) },  // easy-only
        { topic: "Dancing Links", solves: solves(0, 0, 1) }, // weak but not in the tree
    ]
    const prereqs = [["Array", "Dynamic Programming"], ["Array", "Hash Table"], ["Recursion", "Memoization"], ["Memoization", "Dynamic Programming"]]
    const r = buildInsights(stats, prereqs)

    assert.deepStrictEqual(r.strengths.map(t => t.topic), ["Array"])
    assert.deepStrictEqual(r.weaknesses.map(t => t.topic).sort(), ["Dynamic Programming", "Hash Table", "Recursion"])
    // DP is weak, but the root cause is Recursion, which unlocks Memoization and DP.
    assert.deepStrictEqual(r.focus, [
        { topic: "Recursion", level: "weak", unlocks: ["Memoization", "Dynamic Programming"] },
        { topic: "Hash Table", level: "weak", unlocks: [] },
    ])
    assert.ok(!r.topics.some(t => t.topic === "Memoization"))
})

test("old solves fade: the score halves every year", () => {
    const now = Date.parse("2026-12-01T00:00:00Z")
    const prereqs = [["Array", "Hash Table"]]
    const at = (yearsAgo) => new Date(now - yearsAgo * 365 * 24 * 60 * 60 * 1000).toISOString()

    const fresh = buildInsights([{ topic: "Array", solves: solves(5, 4, 1, at(0)) }], prereqs, now)
    assert.strictEqual(fresh.topics[0].score, 16)
    assert.deepStrictEqual(fresh.strengths.map(t => t.topic), ["Array"])

    // The same 16 points solved two years ago are worth 4: no longer a strength.
    const old = buildInsights([{ topic: "Array", solves: solves(5, 4, 1, at(2)) }], prereqs, now)
    assert.strictEqual(old.topics[0].score, 4)
    assert.strictEqual(old.topics[0].level, "developing")
    assert.deepStrictEqual(old.strengths, [])
    assert.deepStrictEqual([old.topics[0].easy, old.topics[0].medium, old.topics[0].hard], [5, 4, 1])
})
