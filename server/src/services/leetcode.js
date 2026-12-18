const FIELDS = "title titleSlug difficulty acRate isPaidOnly topicTags{name}"

const graphql = async (query, variables) => {
    const res = await fetch("https://leetcode.com/graphql", {
        method: "POST",
        headers: { "Content-Type": "application/json", Referer: "https://leetcode.com" },
        body: JSON.stringify({ query, variables }),
    })
    if (!res.ok) throw new Error(`LeetCode error ${res.status}`)
    return (await res.json()).data
}

const toProblem = (q) => ({
    slug: q.titleSlug, title: q.title, difficulty: q.difficulty,
    acRate: q.acRate, paidOnly: q.isPaidOnly, topics: q.topicTags.map(t => t.name),
})

// Returns the problem, or null when the slug is not a LeetCode problem.
const fetchProblem = async (slug) => {
    const q = (await graphql(`query q($s:String!){question(titleSlug:$s){${FIELDS}}}`, { s: slug })).question
    return q && toProblem(q)
}

// The whole problem set, 100 per request (LeetCode's page limit).
const fetchCatalog = async () => {
    const problems = []
    for (let skip = 0, total = 1; skip < total; skip += 100) {
        const page = (await graphql(`query q($skip:Int){questionList(categorySlug:"", limit:100, skip:$skip, filters:{}){totalNum data{${FIELDS}}}}`, { skip })).questionList
        total = page.totalNum
        problems.push(...page.data.map(toProblem))
    }
    return problems
}

module.exports = { fetchProblem, fetchCatalog }
