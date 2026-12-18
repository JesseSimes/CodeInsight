import { useEffect, useState } from 'react'
import PageHeader from '../components/PageHeader'
import Alert from '../components/ui/Alert'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import { TextField } from '../components/ui/Field'
import { addRepo, listRepos, removeRepo, syncRepo } from '../lib/api'
import { useAuth } from '../lib/auth'

const STATUS_TONE = { synced: 'success', failed: 'warning', pending: 'neutral' }

function syncedLabel(repo) {
  if (repo.status === 'failed') return repo.error || 'Sync failed'
  if (!repo.lastSyncedAt) return 'Never synced'
  const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(repo.lastSyncedAt))
  return `${repo.solvedCount} problems · synced ${when}`
}

export default function Accounts() {
  const { token } = useAuth()
  const [repos, setRepos] = useState(null)
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(null) // 'add' or a repo id
  const [error, setError] = useState('')

  useEffect(() => {
    listRepos(token).then((r) => setRepos(r.data)).catch((e) => setError(e.message))
  }, [token])

  const act = async (key, fn) => {
    setBusy(key)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(null)
    }
  }

  const onAdd = (event) => {
    event.preventDefault()
    act('add', async () => {
      const { data } = await addRepo(token, url)
      setRepos((list) => [...(list || []), data])
      setUrl('')
    })
  }

  const onSync = (id) => act(id, async () => {
    const { data } = await syncRepo(token, id)
    setRepos((list) => list.map((r) => (r._id === id ? data : r)))
  })

  const onRemove = (id) => act(id, async () => {
    await removeRepo(token, id)
    setRepos((list) => list.filter((r) => r._id !== id))
  })

  return (
    <div className="page-enter">
      <PageHeader
        title="Coding accounts"
        description="Link the public GitHub repositories where your LeetCode solutions are synced (for example by LeetHub). CodeInsight walks every file, matches it to its LeetCode problem and builds your knowledge graph."
      />

      <div className="stack">
        {error && <Alert tone="error" title="Something went wrong" live>{error}</Alert>}

        <form onSubmit={onAdd} className="stack" style={{ maxWidth: 520 }}>
          <TextField
            label="GitHub repository"
            hint="owner/name or https://github.com/owner/name. The first sync of a large repo can take a few minutes."
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="octocat/leetcode"
            required
          />
          <div>
            <Button type="submit" loading={busy === 'add'} loadingLabel="Linking and syncing…">Link repository</Button>
          </div>
        </form>

        <section aria-labelledby="repos-title">
          <h2 className="section-title" id="repos-title">Linked repositories</h2>
          {repos === null && !error && <p className="section-intro">Loading…</p>}
          {repos?.length === 0 && <p className="section-intro">No repositories linked yet.</p>}
          <ul className="platform-list" role="list">
            {repos?.map((repo) => (
              <li key={repo._id} className="platform-row platform-row-lg">
                <span className="platform-mono" aria-hidden="true">GH</span>
                <div>
                  <div className="platform-name">{repo.owner}/{repo.name}</div>
                  <div className="platform-meta">{syncedLabel(repo)}</div>
                </div>
                <div className="platform-side">
                  <Badge tone={STATUS_TONE[repo.status]}>{repo.status}</Badge>
                  <Button variant="secondary" size="sm" loading={busy === repo._id} disabled={busy !== null} onClick={() => onSync(repo._id)}>
                    Sync<span className="visually-hidden"> {repo.owner}/{repo.name}</span>
                  </Button>
                  <Button variant="ghost" size="sm" disabled={busy !== null} onClick={() => onRemove(repo._id)}>
                    Remove<span className="visually-hidden"> {repo.owner}/{repo.name}</span>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  )
}
