export function initials(name) {
  if (!name) return 'CI'
  return name
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

export function firstName(name) {
  return name?.trim().split(/\s+/)[0] || ''
}

// JWT "iat" is in seconds.
export function formatIssuedAt(iat) {
  if (!iat) return null
  const date = new Date(iat * 1000)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// WRONG_ANSWER -> Wrong answer
export const verdictLabel = (v) => v.charAt(0) + v.slice(1).toLowerCase().replaceAll('_', ' ')

// "1234A1" -> its Codeforces problem page
export function codeforcesUrl(id) {
  const [, contest, index] = id.match(/^(\d+)(.+)$/)
  return `https://codeforces.com/problemset/problem/${contest}/${index}`
}
