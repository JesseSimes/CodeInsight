const Repo = require("../models/repo.models")
const { parseRepoUrl } = require("../services/github")
const { syncRepo, unlinkRepo } = require("../services/sync")
const { getInsights, getPractice, getSkills } = require("../services/insights")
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

module.exports = {
    practiceController,
    skillsController,
    listReposController,
    addRepoController,
    syncRepoController,
    removeRepoController,
    insightsController,
}
