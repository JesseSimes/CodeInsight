// Accepts "owner/name", "github.com/owner/name" or a full https URL.
const parseRepoUrl = (input) => {
    const m = String(input || "").trim()
        .match(/^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?([\w-]+)\/([\w.-]+?)(?:\.git)?\/?$/i)
    return m ? { owner: m[1], name: m[2] } : null
}

// One API call returns the whole tree; we keep the blob (file) paths.
// shortcut: public repos only via an optional server GITHUB_TOKEN, add GitHub OAuth for private repos.
const listFiles = async (owner, name) => {
    const headers = { Accept: "application/vnd.github+json", "User-Agent": "CodeInsight" }
    if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`

    const res = await fetch(`https://api.github.com/repos/${owner}/${name}/git/trees/HEAD?recursive=1`, { headers })
    if (res.status === 404 || res.status === 409) throw new Error("Repository not found, private or empty")
    if (res.status === 403 || res.status === 429) throw new Error("GitHub rate limit reached, try again later")
    if (!res.ok) throw new Error(`GitHub error ${res.status}`)

    // shortcut: GitHub truncates trees over ~100k entries; fine for solution repos.
    const { tree } = await res.json()
    return tree.filter(item => item.type === "blob").map(item => item.path)
}

module.exports = { parseRepoUrl, listFiles }
