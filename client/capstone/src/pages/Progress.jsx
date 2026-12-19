import { useEffect, useId, useState } from 'react'
import Link from '../components/Link'
import PageHeader from '../components/PageHeader'
import StatTile from '../components/StatTile'
import Alert from '../components/ui/Alert'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import EmptyState from '../components/ui/EmptyState'
import { TextField } from '../components/ui/Field'
import Panel from '../components/ui/Panel'
import { buttonClass } from '../components/ui/buttonClass'
import { fetchProgress, saveGoals } from '../lib/api'
import { useAuth } from '../lib/auth'

const pct = (x) => (x === null ? '–' : `${Math.round(x * 100)}%`)
const weekLabel = (iso) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(iso))
const STEP_TONE = { done: 'success', next: 'warning', later: 'neutral' }
const STEP_LABEL = { done: 'done', next: 'learn now', later: 'later' }

function GoalForm({ weekly, onSave, busy }) {
  const [problems, setProblems] = useState(String(weekly.goals?.weeklyProblems ?? 5))
  const [harder, setHarder] = useState(String(weekly.goals?.weeklyHarder ?? 2))
  const submit = (event) => {
    event.preventDefault()
    onSave({ weeklyProblems: Number(problems), weeklyHarder: Number(harder) })
  }
  return (
    <form onSubmit={submit} className="goal-form">
      <TextField label="Problems per week" type="number" min={1} max={100} step={1} required value={problems} onChange={(e) => setProblems(e.target.value)} />
      <TextField label="Of them medium or hard" type="number" min={0} max={Number(problems) || 0} step={1} required value={harder} onChange={(e) => setHarder(e.target.value)} />
      <div className="goal-actions">
        <Button type="submit" loading={busy} loadingLabel="Saving…">{weekly.goals ? 'Update goal' : 'Set goal'}</Button>
        {weekly.goals && <Button type="button" variant="ghost" disabled={busy} onClick={() => onSave({ weeklyProblems: null })}>Clear goal</Button>}
      </div>
    </form>
  )
}

function Weekly({ weekly, onSave, busy }) {
  const g = weekly.goals
  const w = weekly.thisWeek
  return (
    <section className="stack" aria-labelledby="weekly-title">
      <h2 className="section-title" id="weekly-title">Weekly goals</h2>
      <p className="section-intro">Weeks run Monday to Sunday and count first solves on both platforms, as of your last sync.</p>
      {g && (
        <div className="stat-grid">
          <StatTile label="This week" value={`${w.problems} of ${g.weeklyProblems}`} detail={w.met ? 'goal met' : `${weekly.daysLeft} ${weekly.daysLeft === 1 ? 'day' : 'days'} left`} />
          <StatTile label="Medium or hard" value={`${w.harder} of ${g.weeklyHarder}`} detail="this week" />
          <StatTile label="Streak" value={`${weekly.streak} ${weekly.streak === 1 ? 'week' : 'weeks'}`} detail="in a row with the goal met" />
        </div>
      )}
      <div className="insight-grid">
        <Panel title={g ? 'Your goal' : 'Set a weekly goal'} description="How many problems a week, and how many of them medium or hard.">
          <GoalForm key={JSON.stringify(g)} weekly={weekly} onSave={onSave} busy={busy} />
        </Panel>
        <Panel title="Last 8 weeks">
          <table className="data-table">
            <thead>
              <tr><th scope="col">Week of</th><th scope="col">Problems</th><th scope="col">Medium or hard</th>{g && <th scope="col">Goal</th>}</tr>
            </thead>
            <tbody>
              {weekly.history.slice().reverse().map((h, i) => (
                <tr key={h.start}>
                  <th scope="row">{weekLabel(h.start)}{i === 0 ? ' (this week)' : ''}</th>
                  <td>{h.problems}</td>
                  <td>{h.harder}</td>
                  {g && <td>{h.met ? <Badge tone="success">met</Badge> : i === 0 ? <Badge tone="neutral">in progress</Badge> : <Badge tone="warning">missed</Badge>}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>
    </section>
  )
}

const change = (t, key, format) => {
  if (!t || t.recent[key] === null) return '–'
  return t.before[key] === null ? format(t.recent[key]) : `${format(t.before[key])} → ${format(t.recent[key])}`
}

function Progression({ progression }) {
  const { leetcode: lc, codeforces: cf } = progression
  if (lc.quarters.length === 0 && cf.quarters.length === 0) return null
  return (
    <section className="stack" aria-labelledby="progression-title">
      <h2 className="section-title" id="progression-title">Difficulty progression</h2>
      <p className="section-intro">Per platform, the last 12 quarters with a solve there. The trend compares the last 4 of them with the 4 before.</p>
      <div className="stat-grid">
        {lc.quarters.length > 0 && <StatTile label="LeetCode medium or hard" value={change(lc.trend, 'harderShare', pct)} detail="share of solves, earlier → recent" />}
        {cf.quarters.length > 0 && <StatTile label="Codeforces mean rating" value={change(cf.trend, 'meanRating', String)} detail="of solved rated problems, earlier → recent" />}
      </div>
      <div className="insight-grid">
        {lc.quarters.length > 0 && (
          <Panel title="LeetCode by quarter">
            <table className="data-table">
              <thead><tr><th scope="col">Quarter</th><th scope="col">Easy</th><th scope="col">Medium</th><th scope="col">Hard</th><th scope="col">Medium or hard</th></tr></thead>
              <tbody>
                {lc.quarters.slice().reverse().map((q) => (
                  <tr key={q.quarter}><th scope="row">{q.quarter}</th><td>{q.Easy}</td><td>{q.Medium}</td><td>{q.Hard}</td><td>{pct(q.harderShare)}</td></tr>
                ))}
              </tbody>
            </table>
          </Panel>
        )}
        {cf.quarters.length > 0 && (
          <Panel title="Codeforces by quarter">
            <table className="data-table">
              <thead><tr><th scope="col">Quarter</th><th scope="col">Solved</th><th scope="col">Mean rating</th></tr></thead>
              <tbody>
                {cf.quarters.slice().reverse().map((q) => (
                  <tr key={q.quarter}><th scope="row">{q.quarter}</th><td>{q.solved}</td><td>{q.meanRating ?? '–'}</td></tr>
                ))}
              </tbody>
            </table>
          </Panel>
        )}
      </div>
    </section>
  )
}

function LearningPath({ path, pathChosen, topics, onSave, busy }) {
  const selectId = useId()
  return (
    <section className="stack" aria-labelledby="path-title">
      <h2 className="section-title" id="path-title">Learning path</h2>
      <p className="section-intro">Every prerequisite on the way to a topic, in the order to learn them. A step is done once that topic is developing or strong.</p>
      <div className="field" style={{ maxWidth: 360 }}>
        <label className="field-label" htmlFor={selectId}>Path to</label>
        <div className="field-control">
          <select id={selectId} className="input" disabled={busy} value={pathChosen ? path.target : ''} onChange={(e) => onSave({ pathTarget: e.target.value })}>
            <option value="">Automatic: {pathChosen || !path ? 'the deepest topic left to learn' : path.target}</option>
            {topics.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
      </div>
      {!path ? <p className="section-intro">Every topic in the knowledge tree is developing or strong.</p> : (
        <Panel title={`To ${path.target}`} description={`${path.done} of ${path.steps.length} steps done`}>
          <ol className="platform-list" role="list">
            {path.steps.map((s, i) => (
              <li key={s.topic} className="platform-row">
                <span className="platform-mono" aria-hidden="true">{i + 1}</span>
                <span>
                  <span className="platform-name">{s.topic}</span>
                  <span className="platform-meta" style={{ display: 'block' }}>
                    {s.level === 'none' ? 'not started' : s.level}
                    {s.status === 'next' && s.problems?.length > 0 && (
                      <span className="problem-picks">
                        Try:{' '}
                        {s.problems.map((p, j) => (
                          <span key={p.slug}>
                            {j > 0 && ', '}
                            <a className="text-link" href={`https://leetcode.com/problems/${p.slug}/`} target="_blank" rel="noreferrer">{p.title}</a> ({p.difficulty})
                          </span>
                        ))}
                      </span>
                    )}
                  </span>
                </span>
                <span className="platform-side"><Badge tone={STEP_TONE[s.status]}>{STEP_LABEL[s.status]}</Badge></span>
              </li>
            ))}
          </ol>
        </Panel>
      )}
    </section>
  )
}

export default function Progress() {
  const { token } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    fetchProgress(token).then((r) => setData(r.data)).catch((e) => setError(e.message))
  }, [token])

  // Saves one part (weekly goal or path target) and keeps the other as it is.
  const onSave = async (change) => {
    setBusy(true)
    setSaveError('')
    const current = {
      weeklyProblems: data.weekly.goals?.weeklyProblems ?? null,
      weeklyHarder: data.weekly.goals?.weeklyHarder ?? 0,
      pathTarget: data.pathChosen ? data.path.target : '',
    }
    try {
      const next = { ...current, ...change }
      if (next.weeklyProblems === null) next.weeklyHarder = 0
      setData((await saveGoals(token, next)).data)
    } catch (e) {
      setSaveError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const header = (
    <PageHeader title="Progress" description="Weekly goals, how the difficulty of your solves has changed, and a learning path through the knowledge tree." />
  )

  if (error) return <div className="page-enter">{header}<Alert tone="error" title="Could not load progress">{error}</Alert></div>
  if (!data) return <div className="page-enter">{header}<p className="section-intro">Loading…</p></div>
  if (data.progression.leetcode.quarters.length === 0 && data.progression.codeforces.quarters.length === 0 && !data.weekly.goals) {
    return (
      <div className="page-enter">
        {header}
        <EmptyState code="0 dated solves" title="Nothing to track yet" actions={<Link to="/accounts" className={buttonClass()}>Set up coding accounts</Link>}>
          Link a GitHub repository of LeetCode solutions or your Codeforces handle.
        </EmptyState>
      </div>
    )
  }

  return (
    <div className="page-enter">
      {header}
      <div className="stack">
        {saveError && <Alert tone="error" title="Could not save" live>{saveError}</Alert>}
        <Weekly weekly={data.weekly} onSave={onSave} busy={busy} />
        <LearningPath path={data.path} pathChosen={data.pathChosen} topics={data.topics} onSave={onSave} busy={busy} />
        <Progression progression={data.progression} />
      </div>
    </div>
  )
}
