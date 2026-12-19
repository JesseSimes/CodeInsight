const User = require("../models/user.models")
const jwt = require("jsonwebtoken")
const bcrypt = require("bcrypt");
const Repo = require("../models/repo.models")
const { run } = require("../config/neo4j")
let jwtSecret = process.env.JWT_SECRET

const createUserController = async (req,res) => {
    try {
        const{name, email, password} = req.body

        console.log({
            hasName: Boolean(name),
            hasEmail: Boolean(email),
            hasPassword: Boolean(password)
        });

        if (!name || !email || !password) {
            return res.status(400).json({
            message: "Name, email, and password are required"
            });
        }

        const hashPassword = await bcrypt.hash(password,10);

        const duplicateUser = await User.findOne({email})

        if(duplicateUser)
        {
            return res.status(400).json({
                message:"User exists"
            })
        }

        const user = await User.create({
            name,
            email,
            password: hashPassword
        })

    const token=jwt.sign(
        {
        id: user._id,
        name: user.name,
        email: user.email
    },
        jwtSecret
    )

    res.status(201).json({
        message: "User created successfully",
        data: {
            user: {
                id: user._id,
                name: user.name,
                email: user.email
            },
            token
        }
    })
    } catch (error) {
        console.log("Internal server error", error)

        res.status(500).json({
            message:"Internal server error"
        })
    }
}

const loginUserController = async (req,res) => {
    try {
        const {email, password} = req.body

        const user = await User.findOne({email})

        if(!user){
            return res.status(401).json({
                message:"User not found"
            })
        }

        const passwordCheck = await bcrypt.compare(
            password,
            user.password
        )

        if(!passwordCheck){
            return res.status(401).json({
                message:"Incorrect password"
            })
        }

        const token  =jwt.sign(
            {
                id: user._id,
                name: user.name,
                email: user.email
            },
            jwtSecret
        )

        res.status(200).json({
            message:"Successful login",
            data:{
                user:{
                    id: user._id,
                    name: user.name,
                    email: user.email
                },
                token
            }
        })


    } catch (error) {
        console.log("User not found", error)

        res.status(500).json({
            message:"Internal server error"
        })
    }
}


// Deletes the account and everything linked to it, once the password is confirmed: the user's
// node in the graph with all of its solves and Codeforces attempts, the linked repos and
// accounts, then the user (with its goals). The graph goes first, so if anything fails the
// account still exists and deleting again finishes the job.
const deleteAccountController = async (req, res) => {
    try {
        const { password } = req.body || {}
        if (!password) {
            return res.status(400).json({ message: "Enter your password to delete your account" })
        }
        const user = await User.findById(req.user.id)
        if (!user) return res.status(404).json({ message: "Account not found" })
        // 400, not 401: a wrong password here must not look like an expired session.
        if (!(await bcrypt.compare(password, user.password))) {
            return res.status(400).json({ message: "Incorrect password" })
        }
        await run("MATCH (u:User {id: $userId}) DETACH DELETE u", { userId: String(user._id) })
        await Repo.deleteMany({ user: user._id })
        await User.deleteOne({ _id: user._id })
        res.status(200).json({ message: "Account deleted" })
    } catch (error) {
        console.log("Account deletion failed", error)
        res.status(500).json({ message: "Internal server error" })
    }
}

module.exports = {
    createUserController,
    loginUserController,
    deleteAccountController
}