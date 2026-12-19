// Client for the ML service (ml-service/app.py): next-problem picks from the trained model.
// ML_URL="" turns it off; any failure returns null so the caller falls back to the rule picks.
const ML_URL = process.env.ML_URL ?? "http://127.0.0.1:8000"

// solved: slugs, oldest solve first (the model reads the order).
const modelPicks = async (solved, k = 30, url = ML_URL) => {
    if (!url || !solved.length) return null
    try {
        const res = await fetch(`${url}/recommend`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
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

// The rule picks, one list: the focus topics' problems in order, each problem once.
const rulePicks = (focus) => {
    const seen = new Set()
    return focus.flatMap(f => f.problems).filter(p => !seen.has(p.slug) && seen.add(p.slug))
}

module.exports = { modelPicks, rulePicks }
