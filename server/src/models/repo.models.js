const mongoose = require('mongoose')

const repoSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true },
    // A Codeforces account is stored here too: owner is the handle, name is "codeforces".
    platform: { type: String, enum: ["github", "codeforces"], default: "github" },
    owner: { type: String, required: true },
    name: { type: String, required: true },
    status: { type: String, enum: ["pending", "synced", "failed"], default: "pending" },
    error: String,
    solvedCount: { type: Number, default: 0 },
    lastSyncedAt: Date,
})

repoSchema.index({ user: 1, owner: 1, name: 1 }, { unique: true })
// At most one Codeforces account per user, even if two requests race past the controller's check.
repoSchema.index({ user: 1, platform: 1 }, { unique: true, partialFilterExpression: { platform: "codeforces" } })

module.exports = mongoose.model("repo", repoSchema)
