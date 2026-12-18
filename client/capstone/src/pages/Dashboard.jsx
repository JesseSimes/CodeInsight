import { useEffect, useState } from 'react'
import Link from '../components/Link'
import PageHeader from '../components/PageHeader'
import Badge from '../components/ui/Badge'
import EmptyState from '../components/ui/EmptyState'
import Panel from '../components/ui/Panel'
import { buttonClass } from '../components/ui/buttonClass'
import { listRepos } from '../lib/api'
import { useAuth } from '../lib/auth'
import { firstName, formatIssuedAt } from '../lib/format'

export default function Dashboard() {
  const { user, token } = useAuth()
  const name = firstName(user?.name)
  const [repos, setRepos] = useState([])
  useEffect(() => {
    listRepos(token).then((r) => setRepos(r.data)).catch(() => {})
  }, [token])
  const synced = repos.filter((r) => r.status === 'synced')
  const solvedCount = synced.reduce((n, r) => n + r.solvedCount, 0)
  const sessionStarted = formatIssuedAt(user?.iat)

  const steps = [
    { done: true, title: 'Create your CodeInsight account', detail: user?.email ? `Signed in as ${user.email}` : 'You are signed in' },
    { done: repos.length > 0, title: 'Link a GitHub repository', detail: 'The repo where your LeetCode solutions are synced.' },
    { done: synced.length > 0, title: 'Sync your solved problems', detail: 'CodeInsight walks the repo and builds your knowledge graph.' },
    { done: solvedCount > 0, title: 'Review your analysis', detail: 'Strengths, weaknesses and what to learn next.' },
  ]

  return (
    <div className="page-enter">
      <PageHeader
        title={name ? `Welcome back, ${name}.` : 'Welcome back.'}
        description="Your workspace is ready. Connect a coding account to start building your analysis."
      />

      <div className="overview-grid">
        <div className="stack">
          <section className="hero-panel" aria-labelledby="analysis-empty-title">
            <EmptyState
              code={`${solvedCount} problems synced`}
              title={<span id="analysis-empty-title">{solvedCount ? 'Your knowledge graph is ready' : 'No coding activity to analyze yet'}</span>}
              actions={
                <>
                  <Link to="/accounts" className={buttonClass()}>Set up coding accounts</Link>
                  <Link to="/analytics" className={buttonClass({ variant: 'secondary' })}>Open analytics</Link>
                </>
              }
            >
              {solvedCount
                ? 'See your strongest topics, your weak spots and the topic to learn next on the Analytics page.'
                : 'Link a GitHub repository of LeetCode solutions to build your analysis. CodeInsight never fills this space with estimates or sample numbers.'}
            </EmptyState>
          </section>

          <Panel title="Getting started" description={`${steps.filter((s) => s.done).length} of ${steps.length} complete`}>
            <ol className="checklist">
              {steps.map((step, index) => (
                <li key={step.title} className={step.done ? 'is-done' : undefined}>
                  <span className="check-mark" aria-hidden="true">{step.done ? '' : index + 1}</span>
                  <span className="check-text">
                    <strong>
                      {step.title}
                      <span className="visually-hidden">{step.done ? ' (complete)' : ' (not started)'}</span>
                    </strong>
                    <span>{step.detail}</span>
                  </span>
                  {step.badge && <Badge tone="warning">{step.badge}</Badge>}
                </li>
              ))}
            </ol>
          </Panel>
        </div>

        <div className="stack">
          <Panel
            title="Coding accounts"
            description={`${repos.length} linked`}
            action={<Link to="/accounts" className="text-link" style={{ fontSize: 'var(--fs-sm)' }}>Manage</Link>}
          >
            <ul className="platform-list" role="list">
              {repos.length === 0 && <li className="platform-meta">No repositories linked yet.</li>}
              {repos.map((repo) => (
                <li key={repo._id} className="platform-row">
                  <span className="platform-mono" aria-hidden="true">GH</span>
                  <span>
                    <span className="platform-name">{repo.owner}/{repo.name}</span>
                    <span className="platform-meta" style={{ display: 'block' }}>{repo.solvedCount} problems</span>
                  </span>
                  <span className="platform-side"><Badge tone={repo.status === 'synced' ? 'success' : 'warning'}>{repo.status}</Badge></span>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel title="Your account">
            <dl className="kv kv-compact">
              <div className="kv-row"><dt>Name</dt><dd>{user?.name || 'Not available'}</dd></div>
              <div className="kv-row"><dt>Email</dt><dd>{user?.email || 'Not available'}</dd></div>
              {sessionStarted && <div className="kv-row"><dt>Signed in</dt><dd className="mono">{sessionStarted}</dd></div>}
            </dl>
          </Panel>
        </div>
      </div>
    </div>
  )
}
