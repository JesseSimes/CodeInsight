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

test("codeforces submissions become one row per problem, counting failures before the first accept", () => {
    const { summarize, difficultyOf } = require("../src/services/codeforces")
    const sub = (t, index, verdict, extra = {}) => ({ creationTimeSeconds: t, verdict, problem: { contestId: 1, index, name: index, rating: 1500, tags: ["dp", "constructive algorithms"], ...extra } })
    const rows = summarize([
        sub(30, "A", "OK"), sub(10, "A", "WRONG_ANSWER"), sub(20, "A", "TIME_LIMIT_EXCEEDED"),
        sub(40, "A", "WRONG_ANSWER"), // after the accept: ignored
        sub(50, "B", "WRONG_ANSWER"), sub(60, "B", "SKIPPED"), sub(70, "B", "TESTING"), sub(75, "B", "PARTIAL"),
        sub(76, "C", "PARTIAL"), // a marathon problem: never a row
        { creationTimeSeconds: 80, verdict: "OK", problem: { index: "A", name: "no contest" } },
    ])
    assert.deepStrictEqual(rows.map(r => [r.id, r.failed, Boolean(r.solvedAt)]),
        [["1A", ["WRONG_ANSWER", "TIME_LIMIT_EXCEEDED"], true], ["1B", ["WRONG_ANSWER"], false]])
    assert.deepStrictEqual(rows[0].topics, ["Dynamic Programming"]) // unmapped tags dropped
    assert.strictEqual(rows[0].firstAt, "1970-01-01T00:00:10.000Z")
    assert.deepStrictEqual([undefined, 800, 1199, 1200, 1899, 1900].map(difficultyOf), [null, "Easy", "Easy", "Medium", "Medium", "Hard"])
})

test("consistency counts active days, weeks and streaks", () => {
    const { consistency } = require("../src/services/practice")
    const now = Date.parse("2026-12-19T12:00:00Z")
    const c = consistency(["2026-12-18T23:30:00+05:30", "2026-12-17T08:00:00Z", "2026-12-17T09:00:00Z",
        "2026-12-10T10:00:00Z", "2026-12-09T10:00:00Z", "2026-12-08T10:00:00Z", "2026-12-07T10:00:00Z", "2020-01-01T10:00:00Z"], now)
    assert.deepStrictEqual(c, { activeDays: 6, activeWeeks: 2, currentStreak: 2, longestStreak: 4,
        weekdays: [1, 1, 2, 3, 1, 0, 0] }) // 7th Mon, 8th Tue, 9th + 1 Jan 2020 Wed, 10th + 17th x2 Thu, 18th Fri
    assert.strictEqual(consistency(["2026-12-16T10:00:00Z"], now).currentStreak, 0) // last solve 3 days ago
    assert.deepStrictEqual(consistency([], now), { activeDays: 0, activeWeeks: 0, currentStreak: 0, longestStreak: 0, weekdays: [0, 0, 0, 0, 0, 0, 0] })
})

test("attempt stats and platform comparison", () => {
    const { attemptStats, comparePlatforms } = require("../src/services/practice")
    const row = (id, difficulty, topics, failed, solved) => ({ id, name: id, rating: 1000, difficulty, topics, failed, firstAt: "2026-01-01", solvedAt: solved ? "2026-01-02" : null })
    const rows = [
        row("1A", "Easy", ["Math"], [], true),
        row("1B", "Easy", ["Math"], ["WRONG_ANSWER", "WRONG_ANSWER"], true),
        row("1C", "Hard", ["Math", "Greedy"], ["TIME_LIMIT_EXCEEDED"], false),
        row("1D", "Medium", ["Greedy"], ["WRONG_ANSWER", "WRONG_ANSWER", "WRONG_ANSWER"], false),
    ]
    const a = attemptStats(rows)
    assert.deepStrictEqual([a.tried, a.solved, a.firstTry, a.attempts, a.submissions], [4, 2, 1, 2, 8])
    assert.deepStrictEqual(a.verdicts, [{ verdict: "WRONG_ANSWER", count: 5 }, { verdict: "TIME_LIMIT_EXCEEDED", count: 1 }])
    assert.deepStrictEqual(a.byDifficulty[0], { difficulty: "Easy", tried: 2, solved: 2, firstTry: 1, attempts: 2 })
    assert.deepStrictEqual(a.byDifficulty[2], { difficulty: "Hard", tried: 1, solved: 0, firstTry: 0, attempts: null })
    assert.deepStrictEqual(a.hardestTopics.map(t => t.topic), ["Math"]) // Greedy has only 2 tries
    assert.deepStrictEqual(a.unsolved.map(u => [u.id, u.attempts]), [["1D", 3], ["1C", 1]])

    const c = comparePlatforms([{ topic: "Math", easy: 3, medium: 1, hard: 0 }, { topic: "Array", easy: 5, medium: 0, hard: 0 }],
        { Easy: 6, Medium: 1, Hard: 0 }, rows)
    assert.deepStrictEqual(c.solved, { leetcode: 7, codeforces: 2 })
    assert.deepStrictEqual(c.difficulty.codeforces, { Easy: 2, Medium: 0, Hard: 0 })
    assert.deepStrictEqual(c.topics, [{ topic: "Math", leetcode: 4, codeforces: 2 }, { topic: "Array", leetcode: 5, codeforces: 0 }].sort((x, y) => (y.leetcode + y.codeforces) - (x.leetcode + x.codeforces)))
})

test("difficulty progression by quarter, per platform, with a trend", () => {
    const { progression } = require("../src/services/progress")
    const lc = (at, difficulty) => ({ at, platform: "leetcode", difficulty })
    const cf = (at, rating) => ({ at, platform: "codeforces", rating, difficulty: "Medium" })
    const p = progression([lc("2015-01-05T10:00:00Z", "Easy"), lc("2015-02-01T10:00:00Z", "Medium"),
        lc("2015-07-01T10:00:00Z", "Hard"), cf("2025-03-30T23:00:00-05:00", 1200), cf("2025-08-01", 1600),
        cf("2025-08-02", 1400), cf("2025-08-03", null)])
    assert.deepStrictEqual(p.leetcode.quarters.map(q => [q.quarter, q.Easy, q.Medium, q.Hard, q.harderShare]),
        [["2015 Q1", 1, 1, 0, 0.5], ["2015 Q3", 0, 0, 1, 1]])
    assert.deepStrictEqual(p.codeforces.quarters.map(q => [q.quarter, q.solved, q.meanRating]),
        [["2025 Q1", 1, 1200], ["2025 Q3", 3, 1500]]) // the date as written: 30 March stays in Q1; unrated left out of the mean
    assert.deepStrictEqual(p.leetcode.trend, { before: { harderShare: 0.5 }, recent: { harderShare: 1 } })
    assert.deepStrictEqual(p.codeforces.trend, { before: { meanRating: 1200 }, recent: { meanRating: 1500 } })
    assert.deepStrictEqual(progression([]), { leetcode: { quarters: [], trend: null }, codeforces: { quarters: [], trend: null } })
})

test("weekly progress against goals, Monday to Sunday", () => {
    const { weeklyProgress } = require("../src/services/progress")
    const now = Date.parse("2026-12-19T12:00:00Z") // a Saturday; the week started Monday 14 December
    const s = (at, difficulty) => ({ at, difficulty })
    const solves = [s("2026-12-14T08:00:00Z", "Medium"), s("2026-12-19T08:00:00Z", "Easy"), // this week: 2, 1 harder
        s("2026-12-07T08:00:00Z", "Hard"), s("2026-12-13T23:00:00Z", "Easy"),               // last week (Sunday 13th counts)
        s("2026-11-30T08:00:00Z", "Easy"), s("2026-12-01T08:00:00Z", "Easy")]               // two weeks ago: no harder
    const w = weeklyProgress(solves, { weeklyProblems: 2, weeklyHarder: 1 }, now)
    assert.deepStrictEqual(w.thisWeek, { start: "2026-12-14", problems: 2, harder: 1, met: true })
    assert.strictEqual(w.daysLeft, 2)
    assert.deepStrictEqual(w.history.slice(-3).map(h => h.met), [false, true, true])
    assert.strictEqual(w.streak, 2) // last week and this week
    assert.strictEqual(w.history.length, 8)
    const none = weeklyProgress(solves, null, now)
    assert.strictEqual(none.thisWeek.met, null)
    assert.strictEqual(none.streak, 0)
})

test("learning path follows prerequisites and marks progress", () => {
    const { learningPath, defaultTarget } = require("../src/services/progress")
    const nodes = [{ topic: "Array", depth: 0, level: "strong" }, { topic: "Recursion", depth: 0, level: "weak" },
        { topic: "Memoization", depth: 1, level: "none" }, { topic: "Dynamic Programming", depth: 2, level: "none" },
        { topic: "Sorting", depth: 1, level: "developing" }]
    const edges = [["Recursion", "Memoization"], ["Memoization", "Dynamic Programming"], ["Array", "Dynamic Programming"], ["Array", "Sorting"]]
    const path = learningPath(nodes, edges, "Dynamic Programming")
    assert.deepStrictEqual(path.steps.map(s => [s.topic, s.status]),
        [["Array", "done"], ["Recursion", "next"], ["Memoization", "later"], ["Dynamic Programming", "later"]])
    assert.strictEqual(path.done, 1)
    assert.strictEqual(learningPath(nodes, edges, "Nope"), null)
    assert.strictEqual(defaultTarget(nodes), "Dynamic Programming")
    assert.strictEqual(defaultTarget(nodes.map(n => ({ ...n, level: "strong" }))), null)
})

test("git failures get the right message, not always 'not found'", () => {
    const { gitErrorMessage } = require("../src/services/github")
    const fail = (stderr, extra = {}) => gitErrorMessage({ code: 128, killed: false, stderr, ...extra })
    // stderr as real git 2.x prints it (captured on this machine)
    assert.strictEqual(fail("remote: Repository not found.\nfatal: repository 'https://github.com/haoel/x.git/' not found"), "Repository not found or private")
    assert.strictEqual(fail("fatal: could not read Username for 'https://github.com': terminal prompts disabled"), "Repository not found or private")
    assert.strictEqual(fail("fatal: unable to access 'https://github.com/haoel/leetcode.git/': Failed to connect to github.com:443 over proxy 127.0.0.1 after 0 ms: Could not connect to server"),
        "Could not reach GitHub, try again in a minute")
    assert.strictEqual(fail("fatal: unable to access 'https://github.com/a/b.git/': Could not resolve host: github.com"), "Could not reach GitHub, try again in a minute")
    assert.strictEqual(fail("fatal: Not a valid object name HEAD"), "Repository is empty")
    assert.strictEqual(gitErrorMessage({ code: "ENOENT", stderr: "" }), "Git is not installed on the server")
    assert.strictEqual(gitErrorMessage({ killed: true, signal: "SIGTERM" }), "Repository too large to read")
    assert.strictEqual(fail("fatal: something new"), "Could not read the repository")
})
