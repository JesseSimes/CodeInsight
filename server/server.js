require("dotenv").config();
const app = require("./src/app")
const connectDB = require("./src/config/db")
const { connectGraph } = require("./src/config/neo4j")

let dataBase = process.env.MONGODB_URI
let port = process.env.PORT || 3000

connectDB();
connectGraph();

app.listen(port, () => {
    console.log(`Server is running ${port} port`)
})
