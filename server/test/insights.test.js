const test = require("node:test")
const assert = require("node:assert")
const { bestSlug, languageOf, groupSolves } = require("../src/services/parse")
const { parseRepoUrl, parseLog } = require("../src/services/github")
const { buildInsights } = require("../src/services/insights")

test("repo paths become LeetCode slugs", () => {
    const first = (path, real) => bestSlug(path, c => real.includes(c))
    assert.strictEqual(first("0001-two-sum/0001-two-sum.py", ["two-sum"]), "two-sum")
    assert.strictEqual(first("solutions/TwoSum.java", ["two-sum"]), "two-sum")
    assert.strictEqual(first("1. Two Sum.cpp", ["two-sum"]), "two-sum")
    assert.strictEqual(first("0542-01-matrix/0542-01-matrix.py", ["01-matrix"]), "01-matrix")
    assert.strictEqual(first("C++/01-matrix.cpp", ["01-matrix", "matrix"]), "01-matrix")
    // A folder holding related problems: the file's own, longer name wins.
    assert.strictEqual(first("cpp/bestTimeToBuyAndSellStock/bestTimeToBuyAndSellStock.III.cpp",
        ["best-time-to-buy-and-sell-stock", "best-time-to-buy-and-sell-stock-iii"]), "best-time-to-buy-and-sell-stock-iii")
    assert.strictEqual(first("cpp/3SumClosest/3SumClosest.cpp", ["3sum-closest"]), "3sum-closest")
    assert.strictEqual(first("cpp/LRUCache/LRUCache.cpp", ["lru-cache"]), "lru-cache")
    assert.strictEqual(first("x/KthSmallestElementInABst.cpp", ["kth-smallest-element-in-a-bst"]), "kth-smallest-element-in-a-bst")
    assert.strictEqual(first("x/EggDropWith2EggsAndNFloors.cpp", ["egg-drop-with-2-eggs-and-n-floors"]), "egg-drop-with-2-eggs-and-n-floors")
    assert.strictEqual(first("x/UTF8Validation.cpp", ["utf-8-validation"]), "utf-8-validation")
    assert.strictEqual(languageOf("a/b.rs"), "Rust")
    assert.strictEqual(languageOf("README.md"), null)
})

test("repo urls parse", () => {
    assert.deepStrictEqual(parseRepoUrl("https://github.com/Jo/Leet.Code.git"), { owner: "jo", name: "leet.code" })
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
    assert.deepStrictEqual([...s.dates].sort(), ["2025-01-10T10:00:00+05:30", "2025-02-10T10:00:00Z", "2026-06-01T10:00:00Z"])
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

    // Ten problems from four years ago: weak now, but because they're old, not because there are few.
    const rusty = buildInsights([{ topic: "Array", solves: solves(5, 4, 1, at(4)) }], prereqs, now)
    assert.deepStrictEqual(rusty.weaknesses.map(t => [t.topic, t.reason]), [["Array", "Not practiced recently"]])
    const few = buildInsights([{ topic: "Array", solves: solves(2, 0, 0, at(0)) }], prereqs, now)
    assert.deepStrictEqual(few.weaknesses.map(t => [t.topic, t.reason]), [["Array", "Few problems solved"]])
})

test("the knowledge tree puts every topic after all of its prerequisites", () => {
    // Array -> Hash Table -> Sliding Window, and Array -> Two Pointers -> Sliding Window, plus a shortcut.
    const edges = [["Array", "Hash Table"], ["Hash Table", "Sliding Window"], ["Array", "Two Pointers"],
        ["Two Pointers", "Sliding Window"], ["Array", "Sliding Window"]]
    const { tree } = buildInsights([{ topic: "Array", solves: solves(20, 0, 0, Date.now()) }], edges)
    const depth = Object.fromEntries(tree.nodes.map(n => [n.topic, n.depth]))
    assert.deepStrictEqual(depth, { "Array": 0, "Hash Table": 1, "Two Pointers": 1, "Sliding Window": 2 })
    assert.strictEqual(tree.nodes.find(n => n.topic === "Array").level, "strong")
    assert.strictEqual(tree.nodes.find(n => n.topic === "Sliding Window").level, "none")
    assert.strictEqual(tree.edges.length, 5)
})

test("model picks come from the ML service, and null when it is down", async () => {
    const { modelPicks, rulePicks } = require("../src/services/recommend")
    const http = require("node:http")
    let sent
    const server = http.createServer((req, res) => {
        let body = ""
        req.on("data", c => body += c).on("end", () => {
            sent = JSON.parse(body)
            res.end(JSON.stringify({ problems: [{ slug: "3sum" }, { slug: "group-anagrams" }] }))
        })
    })
    await new Promise(r => server.listen(0, "127.0.0.1", r))
    const url = `http://127.0.0.1:${server.address().port}`
    try {
        assert.deepStrictEqual(await modelPicks(["two-sum", "valid-anagram"], 30, url), ["3sum", "group-anagrams"])
        assert.deepStrictEqual(sent, { solved: ["two-sum", "valid-anagram"], k: 30 })
        assert.strictEqual(await modelPicks([], 30, url), null) // nothing to go on: no call
    } finally {
        server.close()
    }
    assert.strictEqual(await modelPicks(["two-sum"], 30, url), null) // service down
    assert.strictEqual(await modelPicks(["two-sum"], 30, ""), null) // turned off

    const p = (slug) => ({ slug, title: slug, difficulty: "Easy" })
    assert.deepStrictEqual(rulePicks([{ problems: [p("a"), p("b")] }, { problems: [p("b"), p("c")] }]).map(x => x.slug), ["a", "b", "c"])
})
