const mongoose = require('mongoose')

const userSchema = new mongoose.Schema({
    name:{
        type:String,
        required:true
    },
    email:{
        type:String,
        required:true
    },
    password:{
        type:String,
        required:true,
        minlength: [12, "Password must contain 12 letter"]
    },
    // Stage 4: weekly goals and the chosen learning-path target. All optional.
    goals: {
        weeklyProblems: { type: Number, min: 1, max: 100 },
        weeklyHarder: { type: Number, min: 0, max: 100 },
        pathTarget: String,
    }
})

const createUser = mongoose.model("user", userSchema)
module.exports = createUser;