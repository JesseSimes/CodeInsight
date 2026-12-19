const { run } = require("../config/neo4j")
const { modelPicks, rulePicks, skillAnalysis } = require("./recommend")
const { consistency, attemptStats, comparePlatforms } = require("./practice")
const { progression, weeklyProgress, learningPath, defaultTarget } = require("./progress")

const WEIGHT = { Easy: 1, Medium: 2, Hard: 3 }
const YEAR_MS = 365 * 24 * 60 * 60 * 1000
const levelOf = (score) => score === 0 ? "none" : score < 4 ? "weak" : score < 10 ? "developing" : "strong"
const isLow = (t) => !t || t.level === "none" || t.level === "weak"

// Each solve is worth easy 1, medium 2, hard 3, halved for every year since it was
// solved, so skills you stopped practicing fade. A solve without a date counts in full.
const topicScore = (solves, now) => Math.round(10 * solves.reduce((sum, s) =>
    sum + WEIGHT[s.difficulty] * (s.at ? 0.5 ** (Math.max(0, now - Date.parse(s.at)) / YEAR_MS) : 1), 0)) / 10

// Pure part, kept separate so it can be tested without a database.
// stats: [{ topic, solves: [{ difficulty, at }] }], prereqs: [[from, to]]
const buildInsights = (stats, prereqs, now = Date.now()) => {
    const topics = stats
        .map(({ topic, solves }) => {
            const count = (d) => solves.filter(s => s.difficulty === d).length
            const score = topicScore(solves, now)
            return { topic, easy: count("Easy"), medium: count("Medium"), hard: count("Hard"), score, level: levelOf(score) }
        })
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
        .map(t => ({ ...t, reason: t.level !== "weak" ? "Only easy problems solved"
            // Without the yearly fade this topic would not be weak: the problems were solved long ago.
            : isLow({ level: levelOf(t.easy + 2 * t.medium + 3 * t.hard) }) ? "Few problems solved" : "Not practiced recently" }))

    // The learning frontier: low topics whose prerequisites are all in place.
    // Fixing one also lifts the weak topics that depend on it (root cause).
    const focus = core
        .filter(name => isLow(byName[name]) && (parents[name] || []).every(p => !isLow(byName[p])))
        .map(name => ({ topic: name, level: byName[name]?.level || "none", unlocks: descendants(name).filter(d => isLow(byName[d])) }))
        .sort((a, b) => b.unlocks.length - a.unlocks.length)
        .slice(0, 5)

    // Depth = longest prerequisite chain above a topic, so every topic sits after all of its
    // prerequisites. The taxonomy is acyclic; the guard only stops a bad edge from looping forever.
    const depth = {}
    const depthOf = (name, path = new Set()) => {
        if (depth[name] !== undefined) return depth[name]
        if (path.has(name)) return 0
        path.add(name)
        return (depth[name] = Math.max(0, ...(parents[name] || []).map(p => depthOf(p, path) + 1)))
    }
    const tree = {
        nodes: core.map(name => ({ topic: name, depth: depthOf(name), level: byName[name]?.level || "none", score: byName[name]?.score || 0 })),
        edges: prereqs,
    }

    return { topics: topics.filter(t => t.score > 0), strengths, weaknesses, focus, tree }
}

// Topic scores, strengths, weaknesses, learn next and the tree, from the user's LeetCode solves.
const topicLevels = async (userId) => {
    const [stats, prereqs] = await Promise.all([
        // Starts from the user's solves (not every topic), one entry per problem, dated by its
        // first solve across repos. datetime() compares instants across time zone offsets.
        // Topics without solves are left out; buildInsights treats a missing topic as "none".
        run(`MATCH (:User {id: $userId})-[r:SOLVED]->(p:Problem)
            WITH p, min(datetime(r.solvedAt)) AS at
            MATCH (p)-[:TAGGED]->(t:Topic)
            RETURN t.name AS topic, collect({difficulty: p.difficulty, at: toString(at)}) AS solves`, { userId }),
        run("MATCH (a:Topic)-[:PREREQUISITE_OF]->(b:Topic) RETURN a.name AS from, b.name AS to"),
    ])
    return buildInsights(stats, prereqs.map(p => [p.from, p.to]))
}

// For each topic: 3 free problems the user hasn't solved. Easy ones for an untouched topic,
// medium otherwise; fewest tags first (the topic is the main idea), then highest acceptance.
// topics: [{ topic, level }]. Returns { topic: [problems] }.
const topicPicks = async (userId, topics) => {
    const picks = await run(`UNWIND $topics AS topic
        MATCH (:Topic {name: topic.name})<-[:TAGGED]-(p:Problem)
        WHERE p.acRate IS NOT NULL AND NOT p.paidOnly
            AND NOT EXISTS { (:User {id: $userId})-[:SOLVED]->(p) }
        WITH topic, p ORDER BY p.difficulty = topic.target DESC, COUNT { (p)-[:TAGGED]->() } ASC, p.acRate DESC
        RETURN topic.name AS name, collect(p {.slug, .title, .difficulty})[0..3] AS problems`,
        { userId, topics: topics.map(t => ({ name: t.topic, target: t.level === "none" ? "Easy" : "Medium" })) })
    return Object.fromEntries(picks.map(p => [p.name, p.problems]))
}

const getInsights = async (userId) => {
    const [totals, insights, activity] = await Promise.all([
        run(`MATCH (:User {id: $userId})-[:SOLVED]->(p:Problem) WITH DISTINCT p
            RETURN p.difficulty AS difficulty, count(*) AS n`, { userId }),
        topicLevels(userId),
        // A problem in two repos counts once, in the month it was first solved, in the solver's own time zone.
        run(`MATCH (:User {id: $userId})-[r:SOLVED]->(p:Problem) WHERE r.solvedAt IS NOT NULL
            WITH p, min(datetime(r.solvedAt)) AS at
            RETURN substring(toString(at), 0, 7) AS month, count(*) AS solved ORDER BY month`, { userId }),
    ])

    const difficulty = { Easy: 0, Medium: 0, Hard: 0 }
    for (const t of totals) difficulty[t.difficulty] = t.n
    const solved = difficulty.Easy + difficulty.Medium + difficulty.Hard

    const byTopic = await topicPicks(userId, insights.focus)
    insights.focus.forEach(f => { f.problems = byTopic[f.topic] || [] })

    return { solved, difficulty, activity, ...insights, next: await nextProblems(userId, insights.focus) }
}

// Stage 2: consistency across both platforms, attempts and success from Codeforces verdicts,
// and LeetCode next to Codeforces. codeforces and comparison are null until a handle is linked.
const getPractice = async (userId) => {
    const [lcDates, cfRows, { topics, difficulty }] = await Promise.all([
        run(`MATCH (:User {id: $userId})-[r:SOLVED]->(p:Problem) WHERE r.solvedAt IS NOT NULL
            WITH p, min(datetime(r.solvedAt)) AS at RETURN toString(at) AS at`, { userId }),
        codeforcesRows(userId),
        topicTotals(userId),
    ])
    const dates = [...lcDates.map(d => d.at), ...cfRows.filter(r => r.solvedAt).map(r => r.solvedAt)]
    return {
        consistency: consistency(dates),
        codeforces: cfRows.length ? attemptStats(cfRows) : null,
        comparison: cfRows.length ? comparePlatforms(topics, difficulty, cfRows) : null,
    }
}

const codeforcesRows = (userId) => run(`MATCH (:User {id: $userId})-[r:CF_TRIED]->(p:CFProblem)
    OPTIONAL MATCH (p)-[:TAGGED]->(t:Topic)
    RETURN p.id AS id, p.name AS name, p.rating AS rating, p.difficulty AS difficulty,
        r.firstAt AS firstAt, r.solvedAt AS solvedAt, r.failed AS failed, collect(t.name) AS topics`, { userId })

// Stage 3, from the ML service: skill profile (both platforms), weakness patterns and difficulty
// prediction (Codeforces). null when the service is down or has no skill models.
const getSkills = async (userId) => {
    const [cfRows, { topics, difficulty }] = await Promise.all([codeforcesRows(userId), topicTotals(userId)])
    const solved = cfRows.filter(r => r.solvedAt)
    const topicCounts = Object.fromEntries(topics.map(t => [t.topic, t.easy + t.medium + t.hard]))
    for (const name of solved.flatMap(r => r.topics)) topicCounts[name] = (topicCounts[name] || 0) + 1
    const difficultyCounts = { ...difficulty }
    for (const r of solved) if (r.difficulty) difficultyCounts[r.difficulty] += 1
    const result = await skillAnalysis({ codeforces: cfRows, topics: topicCounts, difficulty: difficultyCounts })
    if (!result) return null
    // Names for the unsolved problems the model scored.
    const names = Object.fromEntries(cfRows.map(r => [r.id, r.name]))
    result.prediction?.unsolved.forEach(u => { u.name = names[u.id] })
    return { ...result, hasCodeforces: cfRows.length > 0 }
}

// Stage 4: difficulty over time, weekly goals and the learning path. goals: the user's saved
// { weeklyProblems, weeklyHarder, pathTarget } or null.
const getProgress = async (userId, goals) => {
    const [lcSolves, cfRows, levels] = await Promise.all([
        run(`MATCH (:User {id: $userId})-[r:SOLVED]->(p:Problem) WHERE r.solvedAt IS NOT NULL
            WITH p, min(datetime(r.solvedAt)) AS at RETURN toString(at) AS at, p.difficulty AS difficulty`, { userId }),
        codeforcesRows(userId),
        topicLevels(userId),
    ])
    const solves = [
        ...lcSolves.map(s => ({ ...s, platform: "leetcode" })),
        ...cfRows.filter(r => r.solvedAt).map(r => ({ at: r.solvedAt, platform: "codeforces", difficulty: r.difficulty, rating: r.rating })),
    ]
    const { nodes, edges } = levels.tree
    const target = nodes.some(n => n.topic === goals?.pathTarget) ? goals.pathTarget : defaultTarget(nodes)
    const path = target && learningPath(nodes, edges, target)
    if (path) {
        const picks = await topicPicks(userId, path.steps.filter(s => s.status !== "done"))
        path.steps.forEach(s => { s.problems = picks[s.topic] || [] })
    }
    const weekly = goals?.weeklyProblems ? { weeklyProblems: goals.weeklyProblems, weeklyHarder: goals.weeklyHarder || 0 } : null
    return {
        weekly: weeklyProgress(solves, weekly),
        progression: progression(solves),
        path: path || null,
        pathChosen: Boolean(goals?.pathTarget && path),
        topics: nodes.map(n => n.topic).sort(),
    }
}

// LeetCode solves per topic and per difficulty, each problem once.
const topicTotals = async (userId) => {
    const [stats, totals] = await Promise.all([
        run(`MATCH (:User {id: $userId})-[:SOLVED]->(p:Problem) WITH DISTINCT p
            MATCH (p)-[:TAGGED]->(t:Topic)
            RETURN t.name AS topic, sum(CASE p.difficulty WHEN "Easy" THEN 1 ELSE 0 END) AS easy,
                sum(CASE p.difficulty WHEN "Medium" THEN 1 ELSE 0 END) AS medium,
                sum(CASE p.difficulty WHEN "Hard" THEN 1 ELSE 0 END) AS hard`, { userId }),
        run(`MATCH (:User {id: $userId})-[:SOLVED]->(p:Problem) WITH DISTINCT p
            RETURN p.difficulty AS difficulty, count(*) AS n`, { userId }),
    ])
    const difficulty = { Easy: 0, Medium: 0, Hard: 0 }
    for (const t of totals) difficulty[t.difficulty] = t.n
    return { topics: stats, difficulty }
}

// Up to 10 problems to solve next: the model's picks when the ML service is up, else the rule picks.
const nextProblems = async (userId, focus) => {
    // Oldest first; undated solves go first, since they are most likely old.
    const history = await run(`MATCH (:User {id: $userId})-[r:SOLVED]->(p:Problem)
        WITH p, min(datetime(r.solvedAt)) AS at
        RETURN p.slug AS slug ORDER BY at IS NOT NULL, at`, { userId })
    const slugs = await modelPicks(history.map(h => h.slug))
    // Keep the model's order; drop paid problems and ones the graph does not know.
    const found = slugs ? await run(`UNWIND range(0, size($slugs) - 1) AS i
        MATCH (p:Problem {slug: $slugs[i]}) WHERE NOT p.paidOnly
        RETURN p {.slug, .title, .difficulty} AS problem ORDER BY i LIMIT 10`, { slugs }) : []
    return found.length ? { source: "model", problems: found.map(f => f.problem) }
        : { source: "rules", problems: rulePicks(focus).slice(0, 10) }
}

module.exports = { buildInsights, getInsights, getPractice, getSkills, getProgress }
