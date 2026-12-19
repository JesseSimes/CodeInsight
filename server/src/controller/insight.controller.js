const Repo = require("../models/repo.models")
const { parseRepoUrl } = require("../services/github")
const { syncRepo, unlinkRepo } = require("../services/sync")
const { getInsights, getPractice, getSkills, getProgress } = require("../services/insights")
const User = require("../models/user.models")
const { PREREQUISITES } = require("../graph/taxonomy")

const TREE_TOPICS = new Set(PREREQUISITES.flat())
const { HANDLE, syncCodeforces, unlinkCodeforces } = require("../services/codeforces")

const sync = async (repo, userId) => {
    try {
        repo.solvedCount = repo.platform === "codeforces"
            ? await syncCodeforces(userId, repo.owner)
            : await syncRepo(userId, repo)
        repo.status = "synced"
        repo.error = undefined
        repo.lastSyncedAt = new Date()
    } catch (error) {
        console.log("Repo sync failed", error)
        repo.status = "failed"
        repo.error = error.message
    }
    return repo.save()
}

const listReposController = async (req, res) => {
    try {
        res.status(200).json({ data: await Repo.find({ user: req.user.id }).sort({ _id: 1 }) })
    } catch (error) {
        console.log("Internal server error", error)
        res.status(500).json({ message: "Internal server error" })
    }
}

const addRepoController = async (req, res) => {
    try {
        let parsed
        if (req.body.codeforces !== undefined) {
            const handle = String(req.body.codeforces).trim()
            if (!HANDLE.test(handle)) return res.status(400).json({ message: "Enter a Codeforces handle: 3 to 24 letters, digits, _ . or -" })
            // One Codeforces account per user: its sync replaces all of the user's Codeforces data.
            if (await Repo.exists({ user: req.user.id, platform: "codeforces" })) {
                return res.status(400).json({ message: "A Codeforces account is already linked" })
            }
            parsed = { platform: "codeforces", owner: handle, name: "codeforces" }
        } else {
            parsed = parseRepoUrl(req.body.url)
            if (!parsed) return res.status(400).json({ message: "Enter a GitHub repository as owner/name or its URL" })
        }
        const repo = await Repo.create({ user: req.user.id, ...parsed })
        res.status(201).json({ data: await sync(repo, req.user.id) })
    } catch (error) {
        if (error.code === 11000) { // the unique index: this user already linked this repo
            return res.status(400).json({ message: "Repository already linked" })
        }
        console.log("Internal server error", error)
        res.status(500).json({ message: "Internal server error" })
    }
}

const syncRepoController = async (req, res) => {
    try {
        const repo = await Repo.findOne({ _id: req.params.id, user: req.user.id })
        if (!repo) return res.status(404).json({ message: "Repository not found" })
        res.status(200).json({ data: await sync(repo, req.user.id) })
    } catch (error) {
        console.log("Internal server error", error)
        res.status(500).json({ message: "Internal server error" })
    }
}

const removeRepoController = async (req, res) => {
    try {
        const repo = await Repo.findOneAndDelete({ _id: req.params.id, user: req.user.id })
        if (!repo) return res.status(404).json({ message: "Repository not found" })
        await (repo.platform === "codeforces" ? unlinkCodeforces(req.user.id) : unlinkRepo(req.user.id, repo))
        res.status(200).json({ message: "Repository removed" })
    } catch (error) {
        console.log("Internal server error", error)
        res.status(500).json({ message: "Internal server error" })
    }
}

const insightsController = async (req, res) => {
    try {
        res.status(200).json({ data: await getInsights(req.user.id) })
    } catch (error) {
        console.log("Internal server error", error)
        res.status(500).json({ message: "Internal server error" })
    }
}

const practiceController = async (req, res) => {
    try {
        res.status(200).json({ data: await getPractice(req.user.id) })
    } catch (error) {
        console.log("Internal server error", error)
        res.status(500).json({ message: "Internal server error" })
    }
}

const skillsController = async (req, res) => {
    try {
        res.status(200).json({ data: await getSkills(req.user.id) })
    } catch (error) {
        console.log("Internal server error", error)
        res.status(500).json({ message: "Internal server error" })
    }
}

const progressController = async (req, res) => {
    try {
        const user = await User.findById(req.user.id).select("goals").lean()
        res.status(200).json({ data: await getProgress(req.user.id, user?.goals) })
    } catch (error) {
        console.log("Internal server error", error)
        res.status(500).json({ message: "Internal server error" })
    }
}

// Body: { weeklyProblems, weeklyHarder, pathTarget }. weeklyProblems null clears the weekly goal,
// pathTarget "" goes back to the automatic path.
const goalsController = async (req, res) => {
    try {
        const { weeklyProblems = null, weeklyHarder = 0, pathTarget = "" } = req.body || {}
        const whole = (n, min, max) => Number.isInteger(n) && n >= min && n <= max
        if (weeklyProblems !== null && !whole(weeklyProblems, 1, 100)) {
            return res.status(400).json({ message: "Problems per week must be a whole number from 1 to 100" })
        }
        if (!whole(weeklyHarder, 0, weeklyProblems ?? 0)) {
            return res.status(400).json({ message: "Medium or hard problems per week must be a whole number, at most the weekly total" })
        }
        if (pathTarget !== "" && !TREE_TOPICS.has(pathTarget)) {
            return res.status(400).json({ message: "Pick a topic from the knowledge tree" })
        }
        const goals = { weeklyProblems: weeklyProblems ?? undefined, weeklyHarder: weeklyProblems ? weeklyHarder : undefined, pathTarget: pathTarget || undefined }
        await User.updateOne({ _id: req.user.id }, { $set: { goals } }, { runValidators: true })
        res.status(200).json({ data: await getProgress(req.user.id, goals) })
    } catch (error) {
        console.log("Internal server error", error)
        res.status(500).json({ message: "Internal server error" })
    }
}

module.exports = {
    progressController,
    goalsController,
    practiceController,
    skillsController,
    listReposController,
    addRepoController,
    syncRepoController,
    removeRepoController,
    insightsController,
}
