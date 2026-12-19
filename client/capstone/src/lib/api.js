/*
 * Thin wrappers around the existing CodeInsight auth API.
 * Endpoints, methods, headers and payloads are unchanged from the original
 * pages: POST /api/auth/register, POST /api/auth/login, GET /api/auth/me.
 * The base URL defaults to the address the original code used.
 */
export const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:3000').replace(/\/+$/, '')

export class ApiError extends Error {
  constructor(message, { status = 0, network = false } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.network = network
  }
}

async function request(path, { method = 'GET', body, token } = {}) {
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`

  let response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError('Could not reach the CodeInsight server. Check that it is running and try again.', { network: true })
  }

  const result = await response.json().catch(() => null)

  if (!response.ok) {
    throw new ApiError(result?.message || `Request failed (${response.status})`, { status: response.status })
  }
  return result
}

// Response: { message, data: { user: { id, name, email }, token } }
export const registerUser = ({ name, email, password }) =>
  request('/api/auth/register', { method: 'POST', body: { name, email, password } })

// Response: { message, data: { user: { id, name, email }, token } }
export const loginUser = ({ email, password }) =>
  request('/api/auth/login', { method: 'POST', body: { email, password } })

// Response: { message, user: { id, name, email, iat } }
export const fetchCurrentUser = (token) => request('/api/auth/me', { token })
// Deletes the account and all of its data; the password confirms it.
export const deleteAccount = (token, password) => request('/api/auth/me', { method: 'DELETE', body: { password }, token })

// Linked accounts: GitHub repos, and at most one Codeforces handle (platform 'codeforces', owner = handle).
// Each: { _id, platform, owner, name, status, error, solvedCount, lastSyncedAt }
export const listRepos = (token) => request('/api/repos', { token })
export const addRepo = (token, url) => request('/api/repos', { method: 'POST', body: { url }, token })
export const addCodeforces = (token, handle) => request('/api/repos', { method: 'POST', body: { codeforces: handle }, token })
export const syncRepo = (token, id) => request(`/api/repos/${id}/sync`, { method: 'POST', token })
export const removeRepo = (token, id) => request(`/api/repos/${id}`, { method: 'DELETE', token })

// Response: { data: { solved, difficulty, topics, strengths, weaknesses, focus } }
export const fetchInsights = (token) => request('/api/insights', { token })

// Response: { data: { consistency, codeforces, comparison } }; the last two are null without a Codeforces handle
export const fetchPractice = (token) => request('/api/practice', { token })

// Response: { data: { profile, patterns, prediction, hasCodeforces } }, or data null if the ML service is down
export const fetchSkills = (token) => request('/api/skills', { token })

// Response: { data: { weekly, progression, path, pathChosen, topics } }
export const fetchProgress = (token) => request('/api/progress', { token })
// goals: { weeklyProblems (null clears), weeklyHarder, pathTarget ('' = automatic) }; returns the new progress
export const saveGoals = (token, goals) => request('/api/goals', { method: 'PUT', body: goals, token })

export const accountLabel = (repo) => (repo.platform === 'codeforces' ? `Codeforces: ${repo.owner}` : `${repo.owner}/${repo.name}`)
export const accountMono = (repo) => (repo.platform === 'codeforces' ? 'CF' : 'GH')
