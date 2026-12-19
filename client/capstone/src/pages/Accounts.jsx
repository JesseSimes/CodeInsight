import { useEffect, useState } from 'react'
import PageHeader from '../components/PageHeader'
import Alert from '../components/ui/Alert'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import { TextField } from '../components/ui/Field'
import { accountLabel, accountMono, addCodeforces, addRepo, listRepos, removeRepo, syncRepo } from '../lib/api'
import { useAuth } from '../lib/auth'

const STATUS_TONE = { synced: 'success', failed: 'warning', pending: 'neutral' }

function syncedLabel(repo) {
  if (repo.status === 'failed') return repo.error || 'Sync failed'
  if (!repo.lastSyncedAt) return 'Never synced'
  const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(repo.lastSyncedAt))
  return `${repo.solvedCount} problems${repo.platform === 'codeforces' ? ' solved' : ''} · synced ${when}`
}

export default function Accounts() {
  const { token } = useAuth()
  const [repos, setRepos] = useState(null)
  const [url, setUrl] = useState('')
  const [handle, setHandle] = useState('')
  const [busy, setBusy] = useState(null) // 'add', 'add-cf' or a repo id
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

  const onAddCodeforces = (event) => {
    event.preventDefault()
    act('add-cf', async () => {
      const { data } = await addCodeforces(token, handle.trim())
      setRepos((list) => [...(list || []), data])
      setHandle('')
    })
  }
  const hasCodeforces = repos?.some((r) => r.platform === 'codeforces')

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
        description="Link the public GitHub repositories where your LeetCode solutions are synced (for example by LeetHub), and your Codeforces handle. CodeInsight matches every solution to its problem and builds your knowledge graph."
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
            <Button type="submit" loading={busy === 'add'} disabled={busy !== null && busy !== 'add'} loadingLabel="Linking and syncing…">Link repository</Button>
          </div>
        </form>

        {!hasCodeforces && (
          <form onSubmit={onAddCodeforces} className="stack" style={{ maxWidth: 520 }}>
            <TextField
              label="Codeforces handle"
              hint="Your public submissions, failed ones included, power the attempt and success analysis on the Practice page."
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              placeholder="tourist"
              required
            />
            <div>
              <Button type="submit" variant="secondary" loading={busy === 'add-cf'} disabled={busy !== null && busy !== 'add-cf'} loadingLabel="Linking and syncing…">Link Codeforces</Button>
            </div>
          </form>
        )}

        <section aria-labelledby="repos-title">
          <h2 className="section-title" id="repos-title">Linked accounts</h2>
          {repos === null && !error && <p className="section-intro">Loading…</p>}
          {repos?.length === 0 && <p className="section-intro">No accounts linked yet.</p>}
          <ul className="platform-list" role="list">
            {repos?.map((repo) => (
              <li key={repo._id} className="platform-row platform-row-lg">
                <span className="platform-mono" aria-hidden="true">{accountMono(repo)}</span>
                <div>
                  <div className="platform-name">{accountLabel(repo)}</div>
                  <div className="platform-meta">{syncedLabel(repo)}</div>
                </div>
                <div className="platform-side">
                  <Badge tone={STATUS_TONE[repo.status]}>{repo.status}</Badge>
                  <Button variant="secondary" size="sm" loading={busy === repo._id} disabled={busy !== null} onClick={() => onSync(repo._id)}>
                    Sync<span className="visually-hidden"> {accountLabel(repo)}</span>
                  </Button>
                  <Button variant="ghost" size="sm" disabled={busy !== null} onClick={() => onRemove(repo._id)}>
                    Remove<span className="visually-hidden"> {accountLabel(repo)}</span>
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
