const { execFile } = require("node:child_process")
const { promisify } = require("node:util")
const fs = require("node:fs/promises")
const os = require("node:os")
const path = require("node:path")

const exec = promisify(execFile)
const git = async (args) => (await exec("git", args, {
    maxBuffer: 256 * 1024 * 1024,
    timeout: 60_000, // a huge repo (e.g. torvalds/linux) fails instead of hanging the request
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, // fail instead of asking for a password
})).stdout

// Accepts "owner/name", "github.com/owner/name" or a full https URL.
const parseRepoUrl = (input) => {
    const m = String(input || "").trim()
        .match(/^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?([\w-]+)\/([\w.-]+?)(?:\.git)?\/?$/i)
    // Lowercase: GitHub names ignore case, so "Haoel/LeetCode" is the same repo as "haoel/leetcode".
    return m ? { owner: m[1].toLowerCase(), name: m[2].toLowerCase() } : null
}

// `git log --format=>%aI --name-only` output -> { path: [dates, newest first] }
const parseLog = (text) => {
    const dates = {}
    let date = null
    for (const line of text.split("\n")) {
        if (line.startsWith(">")) date = line.slice(1)
        else if (line) (dates[line] ||= []).push(date)
    }
    return dates
}

// Blobless clone: commits and file names only, no file contents, no API rate limit.
// Returns { files: current paths, dates: { path: [dates] } for every path in history, old names included }.
// shortcut: public repos only, add GitHub OAuth (token in the clone URL) for private repos.
const readRepo = async (owner, name) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "codeinsight-"))
    try {
        try {
            await git(["clone", "--bare", "--filter=blob:none", "--quiet", `https://github.com/${owner}/${name}.git`, dir])
            const files = (await git(["-C", dir, "ls-tree", "-r", "--name-only", "HEAD"])).split("\n").filter(Boolean)
            const dates = parseLog(await git(["-C", dir, "log", "--no-renames", "--format=>%aI", "--name-only", "HEAD"]))
            return { files, dates }
        } catch (error) {
            console.log("git failed", error.message)
            throw new Error(error.killed ? "Repository too large to read" : "Repository not found, private or empty")
        }
    } finally {
        // Retries: on Windows a just-killed git can hold the folder for a moment.
        await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 }).catch(error => console.log("temp cleanup failed", error.message))
    }
}

module.exports = { parseRepoUrl, parseLog, readRepo }
