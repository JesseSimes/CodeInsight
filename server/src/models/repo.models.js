const mongoose = require('mongoose')

const repoSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true },
    owner: { type: String, required: true },
    name: { type: String, required: true },
    status: { type: String, enum: ["pending", "synced", "failed"], default: "pending" },
    error: String,
    solvedCount: { type: Number, default: 0 },
    lastSyncedAt: Date,
})

repoSchema.index({ user: 1, owner: 1, name: 1 }, { unique: true })

module.exports = mongoose.model("repo", repoSchema)
