require("dotenv").config();
const app = require("./src/app")
const connectDB = require("./src/config/db")
const { connectGraph } = require("./src/config/neo4j")
const { loadCatalog } = require("./src/services/sync")

let dataBase = process.env.MONGODB_URI
let port = process.env.PORT || 3000

connectDB();
connectGraph()
    .then(loadCatalog)
    .catch(error => console.log("LeetCode catalog load failed", error.message));

app.listen(port, () => {
    console.log(`Server is running ${port} port`)
})
