import { useEffect, useState } from 'react'
import { ActivityChart, DifficultyBar, TopicBars } from '../components/Charts'
import Link from '../components/Link'
import PageHeader from '../components/PageHeader'
import Badge from '../components/ui/Badge'
import EmptyState from '../components/ui/EmptyState'
import Panel from '../components/ui/Panel'
import { buttonClass } from '../components/ui/buttonClass'
import { lastActive, lastYear } from '../lib/activity'
import { fetchInsights, listRepos } from '../lib/api'
import { useAuth } from '../lib/auth'
import { firstName, formatIssuedAt } from '../lib/format'

function StatTile({ label, value, detail }) {
  return (
    <div className="stat-tile">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {detail && <span className="stat-detail">{detail}</span>}
    </div>
  )
}

function RepoList({ repos }) {
  return (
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
  )
}

const manageLink = <Link to="/accounts" className="text-link" style={{ fontSize: 'var(--fs-sm)' }}>Manage</Link>

// Shown once a synced repo has problems: headline numbers, then the charts.
function Overview({ data, repos }) {
  const counted = data.topics.filter((t) => t.level === 'strong' || t.level === 'developing').length
  const strong = data.topics.filter((t) => t.level === 'strong').length
  const recent = lastYear(data.activity).reduce((n, m) => n + m.solved, 0)
  const synced = repos.filter((r) => r.status === 'synced').length

  return (
    <div className="stack">
      <div className="stat-grid">
        <StatTile label="Problems solved" value={data.solved} detail={`from ${synced} ${synced === 1 ? 'repository' : 'repositories'}`} />
        <StatTile label="Topics practiced" value={data.topics.length} detail={`${counted} developing or strong`} />
        <StatTile label="Strong topics" value={strong} detail={strong ? 'scored 10 or more' : 'none at 10 points yet'} />
        <StatTile label="Last 12 months" value={recent} detail={`new problems · last solve ${lastActive(data.activity) || 'never'}`} />
      </div>

      <div className="overview-grid">
        <div className="stack">
          <Panel title="Activity" description="New problems solved, dated by the first commit of each solution.">
            <ActivityChart activity={data.activity} />
          </Panel>
          <Panel
            title="Most practiced topics"
            description="Problems solved per topic. A problem counts once for every topic it is tagged with."
            action={<Link to="/analytics" className="text-link" style={{ fontSize: 'var(--fs-sm)' }}>All topics</Link>}
          >
            <TopicBars topics={data.topics} />
          </Panel>
        </div>

        <div className="stack">
          <Panel title="Difficulty" description={`${data.solved} problems`}>
            <DifficultyBar difficulty={data.difficulty} />
          </Panel>

          {data.next?.problems.length > 0 && (
            <Panel
              title="Recommended problems"
              description={data.next.source === 'model' ? 'Picked by the CodeInsight model.' : 'From your Learn next topics.'}
              action={<Link to="/analytics" className="text-link" style={{ fontSize: 'var(--fs-sm)' }}>All</Link>}
            >
              <ol className="platform-list" role="list">
                {data.next.problems.slice(0, 5).map((p) => (
                  <li key={p.slug} className="platform-row">
                    <span className="platform-mono" aria-hidden="true">{p.difficulty[0]}</span>
                    <a className="text-link platform-name" href={`https://leetcode.com/problems/${p.slug}/`} target="_blank" rel="noreferrer">{p.title}</a>
                    <span className="platform-side"><Badge tone="neutral">{p.difficulty}</Badge></span>
                  </li>
                ))}
              </ol>
            </Panel>
          )}

          <Panel
            title="Learn next"
            description="Topics you are ready for."
            action={<Link to="/analytics" className="text-link" style={{ fontSize: 'var(--fs-sm)' }}>Details</Link>}
          >
            {data.focus.length === 0 ? <p className="section-intro">Every topic in the knowledge tree is covered.</p> : (
              <ul className="platform-list" role="list">
                {data.focus.slice(0, 3).map((f) => (
                  <li key={f.topic} className="platform-row">
                    <span className="platform-mono" aria-hidden="true">{f.topic.slice(0, 2).toUpperCase()}</span>
                    <span>
                      <span className="platform-name">{f.topic}</span>
                      {f.problems[0] && (
                        <span className="platform-meta" style={{ display: 'block' }}>
                          Try{' '}
                          <a className="text-link" href={`https://leetcode.com/problems/${f.problems[0].slug}/`} target="_blank" rel="noreferrer">
                            {f.problems[0].title}
                          </a>
                        </span>
                      )}
                    </span>
                    <span className="platform-side">
                      {f.unlocks.length > 0 && <Badge tone="neutral">unlocks {f.unlocks.length}</Badge>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Coding accounts" description={`${repos.length} linked`} action={manageLink}>
            <RepoList repos={repos} />
          </Panel>
        </div>
      </div>
    </div>
  )
}

export default function Dashboard() {
  const { user, token } = useAuth()
  const name = firstName(user?.name)
  const [repos, setRepos] = useState([])
  const [insights, setInsights] = useState(null)
  useEffect(() => {
    listRepos(token).then((r) => setRepos(r.data)).catch(() => {})
    fetchInsights(token).then((r) => setInsights(r.data)).catch(() => {})
  }, [token])
  const synced = repos.filter((r) => r.status === 'synced')
  const solvedCount = synced.reduce((n, r) => n + r.solvedCount, 0)
  const sessionStarted = formatIssuedAt(user?.iat)
  const title = name ? `Welcome back, ${name}.` : 'Welcome back.'

  if (insights?.solved > 0) {
    return (
      <div className="page-enter">
        <PageHeader title={title} description="Your practice at a glance, read from your knowledge graph." />
        <Overview data={insights} repos={repos} />
      </div>
    )
  }

  const steps = [
    { done: true, title: 'Create your CodeInsight account', detail: user?.email ? `Signed in as ${user.email}` : 'You are signed in' },
    { done: repos.length > 0, title: 'Link a GitHub repository', detail: 'The repo where your LeetCode solutions are synced.' },
    { done: synced.length > 0, title: 'Sync your solved problems', detail: 'CodeInsight walks the repo and builds your knowledge graph.' },
    { done: solvedCount > 0, title: 'Review your analysis', detail: 'Strengths, weaknesses and what to learn next.' },
  ]

  return (
    <div className="page-enter">
      <PageHeader
        title={title}
        description="Your workspace is ready. Connect a coding account to start building your analysis."
      />

      <div className="overview-grid">
        <div className="stack">
          <section className="hero-panel" aria-labelledby="analysis-empty-title">
            <EmptyState
              code={`${solvedCount} problems synced`}
              title={<span id="analysis-empty-title">No coding activity to analyze yet</span>}
              actions={
                <>
                  <Link to="/accounts" className={buttonClass()}>Set up coding accounts</Link>
                  <Link to="/analytics" className={buttonClass({ variant: 'secondary' })}>Open analytics</Link>
                </>
              }
            >
              Link a GitHub repository of LeetCode solutions to build your analysis. CodeInsight never fills this space with estimates or sample numbers.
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
                </li>
              ))}
            </ol>
          </Panel>
        </div>

        <div className="stack">
          <Panel title="Coding accounts" description={`${repos.length} linked`} action={manageLink}>
            <RepoList repos={repos} />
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
