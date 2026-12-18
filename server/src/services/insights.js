const { run } = require("../config/neo4j")

// Difficulty-weighted score: easy 1, medium 2, hard 3.
const levelOf = (score) => score === 0 ? "none" : score < 4 ? "weak" : score < 10 ? "developing" : "strong"
const isLow = (t) => !t || t.level === "none" || t.level === "weak"

// Pure part, kept separate so it can be tested without a database.
// stats: [{ topic, easy, medium, hard }], prereqs: [[from, to]]
const buildInsights = (stats, prereqs) => {
    const topics = stats
        .map(s => { const score = s.easy + 2 * s.medium + 3 * s.hard; return { ...s, score, level: levelOf(score) } })
        .sort((a, b) => b.score - a.score)
    const byName = Object.fromEntries(topics.map(t => [t.topic, t]))

    const parents = {}, children = {}
    for (const [from, to] of prereqs) {
        (parents[to] ||= []).push(from);
        (children[from] ||= []).push(to)
    }
    const core = [...new Set(prereqs.flat())]

    // Every topic reachable downstream of `name` in the prerequisite tree.
    const descendants = (name) => {
        const seen = new Set(), queue = [name]
        while (queue.length) for (const c of children[queue.shift()] || []) if (!seen.has(c)) { seen.add(c); queue.push(c) }
        return [...seen]
    }

    const strengths = topics.filter(t => t.level === "strong").slice(0, 5)

    // Only tree topics: niche tags like "Dancing Links" are not real weaknesses.
    const weaknesses = topics
        .filter(t => core.includes(t.topic) && (t.level === "weak" || (t.easy >= 3 && t.medium + t.hard === 0)))
        .map(t => ({ ...t, reason: t.level === "weak" ? "Few problems solved" : "Only easy problems solved" }))

    // The learning frontier: low topics whose prerequisites are all in place.
    // Fixing one also lifts the weak topics that depend on it (root cause).
    const focus = core
        .filter(name => isLow(byName[name]) && (parents[name] || []).every(p => !isLow(byName[p])))
        .map(name => ({ topic: name, level: byName[name]?.level || "none", unlocks: descendants(name).filter(d => isLow(byName[d])) }))
        .sort((a, b) => b.unlocks.length - a.unlocks.length)
        .slice(0, 5)

    return { topics: topics.filter(t => t.score > 0), strengths, weaknesses, focus }
}

const getInsights = async (userId) => {
    const [totals, stats, prereqs, activity] = await Promise.all([
        run(`MATCH (:User {id: $userId})-[:SOLVED]->(p:Problem) WITH DISTINCT p
            RETURN p.difficulty AS difficulty, count(*) AS n`, { userId }),
        run(`MATCH (t:Topic)
            OPTIONAL MATCH (:User {id: $userId})-[:SOLVED]->(p:Problem)-[:TAGGED]->(t)
            WITH t, collect(DISTINCT p) AS ps
            RETURN t.name AS topic,
                size([p IN ps WHERE p.difficulty = 'Easy']) AS easy,
                size([p IN ps WHERE p.difficulty = 'Medium']) AS medium,
                size([p IN ps WHERE p.difficulty = 'Hard']) AS hard`, { userId }),
        run("MATCH (a:Topic)-[:PREREQUISITE_OF]->(b:Topic) RETURN a.name AS from, b.name AS to"),
        // A problem in two repos counts once, in the month it was first solved.
        run(`MATCH (:User {id: $userId})-[r:SOLVED]->(p:Problem) WHERE r.solvedAt IS NOT NULL
            WITH p, min(r.solvedAt) AS at
            RETURN substring(at, 0, 7) AS month, count(*) AS solved ORDER BY month`, { userId }),
    ])

    const difficulty = { Easy: 0, Medium: 0, Hard: 0 }
    for (const t of totals) difficulty[t.difficulty] = t.n
    const solved = difficulty.Easy + difficulty.Medium + difficulty.Hard

    const insights = buildInsights(stats, prereqs.map(p => [p.from, p.to]))

    // For each topic to learn next: 3 free problems the user hasn't solved. Easy ones for an
    // untouched topic, medium otherwise; fewest tags first (the topic is the main idea), then
    // highest acceptance.
    const picks = await run(`UNWIND $topics AS topic
        MATCH (:Topic {name: topic.name})<-[:TAGGED]-(p:Problem)
        WHERE p.acRate IS NOT NULL AND NOT p.paidOnly
            AND NOT EXISTS { (:User {id: $userId})-[:SOLVED]->(p) }
        WITH topic, p ORDER BY p.difficulty = topic.target DESC, COUNT { (p)-[:TAGGED]->() } ASC, p.acRate DESC
        RETURN topic.name AS name, collect(p {.slug, .title, .difficulty})[0..3] AS problems`,
        { userId, topics: insights.focus.map(f => ({ name: f.topic, target: f.level === "none" ? "Easy" : "Medium" })) })
    const byTopic = Object.fromEntries(picks.map(p => [p.name, p.problems]))
    insights.focus.forEach(f => { f.problems = byTopic[f.topic] || [] })

    return { solved, difficulty, activity, ...insights }
}

module.exports = { buildInsights, getInsights }
