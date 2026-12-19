const neo4j = require("neo4j-driver")
const { PREREQUISITES } = require("../graph/taxonomy")

const driver = neo4j.driver(
    process.env.NEO4J_URI || "bolt://localhost:7687",
    neo4j.auth.basic(process.env.NEO4J_USER || "neo4j", process.env.NEO4J_PASSWORD || "password"),
    { disableLosslessIntegers: true }
)

const run = async (cypher, params = {}) =>
    (await driver.executeQuery(cypher, params)).records.map(r => r.toObject())

// Constraints plus the hand-written topic tree. Safe to run on every start.
const connectGraph = async () => {
    try {
        await run("CREATE CONSTRAINT IF NOT EXISTS FOR (p:Problem) REQUIRE p.slug IS UNIQUE")
        await run("CREATE CONSTRAINT IF NOT EXISTS FOR (t:Topic) REQUIRE t.name IS UNIQUE")
        await run("CREATE CONSTRAINT IF NOT EXISTS FOR (u:User) REQUIRE u.id IS UNIQUE")
        await run("CREATE CONSTRAINT IF NOT EXISTS FOR (p:CFProblem) REQUIRE p.id IS UNIQUE")
        await run(`UNWIND $pairs AS pair
            MERGE (a:Topic {name: pair[0]}) MERGE (b:Topic {name: pair[1]})
            MERGE (a)-[:PREREQUISITE_OF]->(b)`, { pairs: PREREQUISITES })
        console.log("Neo4j connected")
    } catch (error) {
        console.log("Neo4j connection error", error.message)
    }
}

module.exports = { run, connectGraph }
