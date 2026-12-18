require("dotenv").config();
const app = require("./src/app")
const connectDB = require("./src/config/db")
const { connectGraph } = require("./src/config/neo4j")
const { loadCatalog } = require("./src/services/sync")

let dataBase = process.env.MONGODB_URI
let port = process.env.PORT || 3000

connectDB();
const refreshCatalog = () => loadCatalog().catch(error => console.log("LeetCode catalog load failed", error.message))
connectGraph().then(refreshCatalog);
setInterval(refreshCatalog, 24 * 60 * 60 * 1000); // reloads only when the catalog is over a week old

app.listen(port, () => {
    console.log(`Server is running ${port} port`)
})
