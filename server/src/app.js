const express = require('express')
const userRoute = require("./routes/user.router")
const insightRoute = require("./routes/insight.router")
const cors = require('cors')
const app = express()

app.use(cors({
    origin: process.env.CLIENT_URL || "http://localhost:5173"
}))


app.use(express.json())


app.get("/", (req,res) => {
    res.status(200).json({
        message:"Welcome to Authentication API"
    })
})

app.use("/api", userRoute)
app.use("/api", insightRoute)

module.exports = app