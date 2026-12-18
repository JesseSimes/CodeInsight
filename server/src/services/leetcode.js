const QUERY = "query q($s:String!){question(titleSlug:$s){title difficulty topicTags{name}}}"

// Returns { slug, title, difficulty, topics } or null when the slug is not a LeetCode problem.
const fetchProblem = async (slug) => {
    const res = await fetch("https://leetcode.com/graphql", {
        method: "POST",
        headers: { "Content-Type": "application/json", Referer: "https://leetcode.com" },
        body: JSON.stringify({ query: QUERY, variables: { s: slug } }),
    })
    if (!res.ok) throw new Error(`LeetCode error ${res.status}`)
    const q = (await res.json()).data?.question
    return q ? { slug, title: q.title, difficulty: q.difficulty, topics: q.topicTags.map(t => t.name) } : null
}

module.exports = { fetchProblem }
