const jwt = require('jsonwebtoken')
const User = require("../models/user.models")

const jwtSecret = process.env.JWT_SECRET

const authMiddleware = async (req,res,next) =>{
    try {
        const authHeader = req.headers.authorization;

        if(!authHeader){
            return res.status(401).json({
                message:"Authorization failed"
            })
        }

        const token = authHeader.split(" ")[1];

         if (!token) {
            return res.status(401).json({
                message: "Invalid authorization format"
            });
        }

        const decoded = jwt.verify(token, jwtSecret);

        req.user = decoded;

        // Tokens don't expire, so a deleted account's token must stop working here.
        if (!(await User.exists({ _id: decoded.id }))) {
            return res.status(401).json({ message: "Account no longer exists" })
        }

        next();
        
    } catch (error) {
        res.status(401).json({
            message:"Invaild or expired token"
        })
    }
}

module.exports = authMiddleware