// Client for the ML service (ml-service/app.py): next-problem picks from the trained model.
// ML_URL="" turns it off; any failure returns null so the caller falls back to the rule picks.
const ML_URL = process.env.ML_URL ?? "http://127.0.0.1:8000"
// Sent when set: a deployed ML service is on the internet and checks it.
const headers = { "Content-Type": "application/json", ...(process.env.ML_API_KEY && { "X-API-Key": process.env.ML_API_KEY }) }

// solved: slugs, oldest solve first (the model reads the order).
const modelPicks = async (solved, k = 30, url = ML_URL) => {
    if (!url || !solved.length) return null
    try {
        const res = await fetch(`${url}/recommend`, {
            method: "POST",
            headers,
            body: JSON.stringify({ solved, k }),
            signal: AbortSignal.timeout(2000), // never hold up the insights page for the model
        })
        if (!res.ok) throw new Error(`ML service answered ${res.status}`)
        const { problems } = await res.json()
        return problems.length ? problems.map(p => p.slug) : null
    } catch (error) {
        console.log("ML service unavailable, using rule picks:", error.message)
        return null
    }
}

// Stage 3 analysis (POST /skills), or null if the service is down or has no skill models.
const skillAnalysis = async (payload, url = ML_URL) => {
    if (!url) return null
    try {
        const res = await fetch(`${url}/skills`, {
            method: "POST",
            headers,
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(10_000), // a long Codeforces history takes a few seconds
        })
        if (!res.ok) throw new Error(`ML service answered ${res.status}`)
        return await res.json()
    } catch (error) {
        console.log("ML skill analysis unavailable:", error.message)
        return null
    }
}

// The rule picks, one list: the focus topics' problems in order, each problem once.
const rulePicks = (focus) => {
    const seen = new Set()
    return focus.flatMap(f => f.problems).filter(p => !seen.has(p.slug) && seen.add(p.slug))
}

module.exports = { modelPicks, rulePicks, skillAnalysis }
