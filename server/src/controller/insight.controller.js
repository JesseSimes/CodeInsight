const Repo = require("../models/repo.models")
const { parseRepoUrl } = require("../services/github")
const { syncRepo, unlinkRepo } = require("../services/sync")
const { getInsights } = require("../services/insights")

const sync = async (repo, userId) => {
    try {
        repo.solvedCount = await syncRepo(userId, repo)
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
        const parsed = parseRepoUrl(req.body.url)
        if (!parsed) {
            return res.status(400).json({ message: "Enter a GitHub repository as owner/name or its URL" })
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
        await unlinkRepo(req.user.id, repo)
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

module.exports = {
    listReposController,
    addRepoController,
    syncRepoController,
    removeRepoController,
    insightsController,
}
