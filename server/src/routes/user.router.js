const express = require('express')
const router = express.Router();
const {
    createUserController,
    loginUserController,
    deleteAccountController
} = require ('../controller/user.contoller')

const authMiddleware = require("../middleware/user.middleware")

//create user
router.post("/auth/register", createUserController);

//read user
router.post("/auth/login", loginUserController)

//authentication
router.get("/auth/me", authMiddleware, (req, res) => {
    res.status(200).json({
        message: "Authenticated user",
        user: req.user
    });
});

// delete account (body: { password })
router.delete("/auth/me", authMiddleware, deleteAccountController)

module.exports = router