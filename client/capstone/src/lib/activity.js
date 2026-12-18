// activity from the API: [{ month: 'YYYY-MM', solved }], only months with solves.

const monthLabel = (date, month = 'short') =>
  new Intl.DateTimeFormat(undefined, { month, year: 'numeric', timeZone: 'UTC' }).format(date)

// The last 12 months, including months with nothing solved.
export function lastYear(activity) {
  const counts = Object.fromEntries(activity.map((a) => [a.month, a.solved]))
  const now = new Date()
  return Array.from({ length: 12 }, (_, i) => {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i, 1))
    const month = date.toISOString().slice(0, 7)
    return {
      key: month,
      label: monthLabel(date),
      short: new Intl.DateTimeFormat(undefined, { month: 'narrow', timeZone: 'UTC' }).format(date),
      solved: counts[month] || 0,
    }
  })
}

// One entry per year from the first solve to this year, including empty years.
export function byYear(activity) {
  if (!activity.length) return []
  const counts = {}
  for (const a of activity) counts[a.month.slice(0, 4)] = (counts[a.month.slice(0, 4)] || 0) + a.solved
  const first = Number(activity[0].month.slice(0, 4))
  const last = new Date().getUTCFullYear()
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const year = String(first + i)
    return { key: year, label: year, short: `'${year.slice(2)}`, solved: counts[year] || 0 }
  })
}

// "Jan 2022" for the most recent month with a solve.
export function lastActive(activity) {
  const month = activity.at(-1)?.month
  return month ? monthLabel(new Date(`${month}-01T00:00:00Z`), 'short') : null
}
