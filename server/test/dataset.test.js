const test = require("node:test")
const assert = require("node:assert")
const { monthWindows, anonId, shuffle, csvRow, solveRows } = require("../scripts/dataset-lib")

test("search windows cover every month, with the right last day", () => {
    const w = monthWindows("2023-11", new Date("2024-03-15"))
    assert.deepStrictEqual(w, ["2023-11-01..2023-11-30", "2023-12-01..2023-12-31", "2024-01-01..2024-01-31",
        "2024-02-01..2024-02-29", "2024-03-01..2024-03-31"])
})

test("user ids are stable, case-blind, and depend on the salt", () => {
    assert.strictEqual(anonId("s", "Alice"), anonId("s", "alice"))
    assert.notStrictEqual(anonId("s", "alice"), anonId("t", "alice"))
    assert.match(anonId("s", "alice"), /^[0-9a-f]{12}$/)
})

test("the same seed gives the same sample", () => {
    const items = Array.from({ length: 50 }, (_, i) => i)
    assert.deepStrictEqual(shuffle(items, 42), shuffle(items, 42))
    assert.notDeepStrictEqual(shuffle(items, 42), shuffle(items, 7))
    assert.deepStrictEqual([...shuffle(items, 42)].sort((a, b) => a - b), items)
})

test("csv cells with commas or quotes are quoted", () => {
    assert.strictEqual(csvRow(["a", "Pow(x, n)", 'say "hi"', null]), 'a,"Pow(x, n)","say ""hi""",\n')
})

test("solve rows: first commit in UTC, commits as attempts, oldest first", () => {
    const solved = new Map([
        ["two-sum", { languages: new Set(["Python", "C++"]), dates: new Set(["2024-02-01T10:00:00+05:30", "2024-01-31T23:00:00-08:00"]) }],
        ["no-dates", { languages: new Set(["Java"]), dates: new Set() }],
        ["3sum", { languages: new Set(["Python"]), dates: new Set(["2023-05-05T00:00:00Z"]) }],
    ])
    assert.deepStrictEqual(solveRows("u1", solved), [
        { user_id: "u1", problem: "3sum", solved_at: "2023-05-05T00:00:00.000Z", attempts: 1, languages: "Python" },
        // 2024-02-01 10:00 +05:30 is 04:30 UTC, earlier than 2024-01-31 23:00 -08:00 (07:00 UTC Feb 1)
        { user_id: "u1", problem: "two-sum", solved_at: "2024-02-01T04:30:00.000Z", attempts: 2, languages: "C++|Python" },
        { user_id: "u1", problem: "no-dates", solved_at: "", attempts: 0, languages: "Java" },
    ])
})
