const { execFile } = require("node:child_process")
const { promisify } = require("node:util")
const fs = require("node:fs/promises")
const os = require("node:os")
const path = require("node:path")

const exec = promisify(execFile)
const git = async (args) => (await exec("git", args, {
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, // fail instead of asking for a password
})).stdout

// Accepts "owner/name", "github.com/owner/name" or a full https URL.
const parseRepoUrl = (input) => {
    const m = String(input || "").trim()
        .match(/^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?([\w-]+)\/([\w.-]+?)(?:\.git)?\/?$/i)
    return m ? { owner: m[1], name: m[2] } : null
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
// Returns [{ path, dates }] for every file currently in the repo.
// shortcut: public repos only, add GitHub OAuth (token in the clone URL) for private repos.
const readRepo = async (owner, name) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "codeinsight-"))
    try {
        try {
            await git(["clone", "--bare", "--filter=blob:none", "--quiet", `https://github.com/${owner}/${name}.git`, dir])
            const files = (await git(["-C", dir, "ls-tree", "-r", "--name-only", "HEAD"])).split("\n").filter(Boolean)
            const dates = parseLog(await git(["-C", dir, "log", "--format=>%aI", "--name-only", "HEAD"]))
            return files.map(p => ({ path: p, dates: dates[p] || [] }))
        } catch (error) {
            console.log("git failed", error.message)
            throw new Error("Repository not found, private or empty")
        }
    } finally {
        await fs.rm(dir, { recursive: true, force: true })
    }
}

module.exports = { parseRepoUrl, parseLog, readRepo }
