const express = require('express')
const router = express.Router();
const {
    listReposController,
    addRepoController,
    syncRepoController,
    removeRepoController,
    insightsController,
    practiceController,
    skillsController,
    progressController,
    goalsController,
} = require('../controller/insight.controller')
const authMiddleware = require("../middleware/user.middleware")

router.use(authMiddleware)

router.get("/repos", listReposController)
router.post("/repos", addRepoController)
router.post("/repos/:id/sync", syncRepoController)
router.delete("/repos/:id", removeRepoController)
router.get("/insights", insightsController)
router.get("/practice", practiceController)
router.get("/skills", skillsController)
router.get("/progress", progressController)
router.put("/goals", goalsController)

module.exports = router
