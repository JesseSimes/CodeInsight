import { useEffect, useState } from 'react'
import { DifficultyBar } from '../components/Charts'
import Link from '../components/Link'
import PageHeader from '../components/PageHeader'
import StatTile from '../components/StatTile'
import Alert from '../components/ui/Alert'
import EmptyState from '../components/ui/EmptyState'
import Panel from '../components/ui/Panel'
import { buttonClass } from '../components/ui/buttonClass'
import { fetchPractice } from '../lib/api'
import { useAuth } from '../lib/auth'

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const pct = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : '–')
const days = (n) => `${n} ${n === 1 ? 'day' : 'days'}`
// WRONG_ANSWER -> Wrong answer
const verdictLabel = (v) => v.charAt(0) + v.slice(1).toLowerCase().replaceAll('_', ' ')
// "1234A1" -> its problem page
const problemUrl = (id) => {
  const [, contest, index] = id.match(/^(\d+)(.+)$/)
  return `https://codeforces.com/problemset/problem/${contest}/${index}`
}

// Rows with a bar for their share of the largest value; the numbers are in the text.
function MeterList({ rows }) {
  const top = Math.max(1, ...rows.map((r) => r.value))
  return (
    <ul className="platform-list" role="list">
      {rows.map((r) => (
        <li key={r.label} className="platform-row meter-row">
          <span className="platform-name">{r.label}</span>
          <span className="meter" aria-hidden="true"><span style={{ width: `${(r.value / top) * 100}%` }} /></span>
          <span className="platform-side platform-meta">{r.detail ?? r.value}</span>
        </li>
      ))}
    </ul>
  )
}

function Consistency({ c }) {
  return (
    <section className="stack" aria-labelledby="consistency-title">
      <h2 className="section-title" id="consistency-title">Consistency</h2>
      <div className="stat-grid">
        <StatTile label="Current streak" value={days(c.currentStreak)} detail="in a row, up to today or yesterday" />
        <StatTile label="Longest streak" value={days(c.longestStreak)} detail="ever, both platforms" />
        <StatTile label="Active days" value={c.activeDays} detail="in the last 52 weeks" />
        <StatTile label="Active weeks" value={`${c.activeWeeks} of 52`} detail="with at least one solve" />
      </div>
      <Panel title="Solves by weekday" description="Every solve on both platforms, on the day you solved it.">
        <MeterList rows={WEEKDAYS.map((label, i) => ({ label, value: c.weekdays[i] }))} />
      </Panel>
    </section>
  )
}

function Attempts({ cf }) {
  return (
    <section className="stack" aria-labelledby="attempts-title">
      <h2 className="section-title" id="attempts-title">Attempts and success</h2>
      <p className="section-intro">
        From your Codeforces submissions, failed ones included. GitHub repos only hold accepted solutions, so LeetCode is not part of this.
      </p>
      <div className="stat-grid">
        <StatTile label="Solve rate" value={pct(cf.solved, cf.tried)} detail={`${cf.solved} of ${cf.tried} problems tried`} />
        <StatTile label="First try" value={pct(cf.firstTry, cf.solved)} detail={`${cf.firstTry} solved with no failed submission`} />
        <StatTile label="Submissions to solve" value={cf.attempts ?? '–'} detail="on average, the accepted one included" />
        <StatTile label="Accepted submissions" value={pct(cf.solved, cf.submissions)} detail={`${cf.solved} of ${cf.submissions} submissions, up to each first accept`} />
      </div>

      <div className="insight-grid">
        <Panel style={{ gridColumn: '1 / -1' }} title="By difficulty" description="Codeforces ratings in bands: Easy below 1200, Medium 1200 to 1899, Hard 1900 and up.">
          <table className="data-table">
            <thead>
              <tr><th scope="col">Difficulty</th><th scope="col">Tried</th><th scope="col">Solved</th><th scope="col">First try</th><th scope="col">Submissions</th></tr>
            </thead>
            <tbody>
              {cf.byDifficulty.map((d) => (
                <tr key={d.difficulty}>
                  <th scope="row">{d.difficulty}</th>
                  <td>{d.tried}</td>
                  <td>{d.solved} <span className="platform-meta">({pct(d.solved, d.tried)})</span></td>
                  <td>{pct(d.firstTry, d.solved)}</td>
                  <td>{d.attempts ?? '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        <Panel title="Why submissions failed" description="Failed verdicts before each first accept.">
          {cf.verdicts.length === 0
            ? <p className="section-intro">No failed submissions.</p>
            : <MeterList rows={cf.verdicts.slice(0, 6).map((v) => ({ label: verdictLabel(v.verdict), value: v.count }))} />}
        </Panel>

        <Panel title="Hardest topics" description="Lowest solve rate among topics you tried at least 3 times.">
          {cf.hardestTopics.length === 0
            ? <p className="section-intro">Not enough tries per topic yet.</p>
            : <MeterList rows={cf.hardestTopics.map((t) => ({ label: t.topic, value: t.solved / t.tried, detail: `${t.solved} of ${t.tried} solved` }))} />}
        </Panel>

        <Panel title="Still unsolved" description="Tried and never accepted, most attempts first.">
          {cf.unsolved.length === 0 ? <p className="section-intro">You solved everything you tried.</p> : (
            <ul className="platform-list" role="list">
              {cf.unsolved.map((p) => (
                <li key={p.id} className="platform-row">
                  <span className="platform-mono" aria-hidden="true">CF</span>
                  <span>
                    <a className="text-link platform-name" href={problemUrl(p.id)} target="_blank" rel="noreferrer">{p.name}</a>
                    <span className="platform-meta" style={{ display: 'block' }}>{p.id}{p.rating ? ` · rated ${p.rating}` : ''}</span>
                  </span>
                  <span className="platform-side platform-meta">{p.attempts} failed</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </section>
  )
}

function Comparison({ cmp }) {
  return (
    <section className="stack" aria-labelledby="compare-title">
      <h2 className="section-title" id="compare-title">LeetCode and Codeforces</h2>
      <div className="insight-grid">
        <Panel title={`LeetCode · ${cmp.solved.leetcode} solved`} description="By LeetCode's own difficulty">
          <DifficultyBar difficulty={cmp.difficulty.leetcode} />
        </Panel>
        <Panel title={`Codeforces · ${cmp.solved.codeforces} solved`} description="By rating band; unrated problems are left out">
          <DifficultyBar difficulty={cmp.difficulty.codeforces} />
        </Panel>
      </div>
      <Panel title="Topics on each platform" description="Solved problems per topic, and that topic's share of each platform's solves. A problem counts once for every topic it is tagged with.">
        <table className="data-table">
          <thead>
            <tr><th scope="col">Topic</th><th scope="col">LeetCode</th><th scope="col">Codeforces</th></tr>
          </thead>
          <tbody>
            {cmp.topics.map((t) => (
              <tr key={t.topic}>
                <th scope="row">{t.topic}</th>
                <td>{t.leetcode} <span className="platform-meta">({pct(t.leetcode, cmp.solved.leetcode)})</span></td>
                <td>{t.codeforces} <span className="platform-meta">({pct(t.codeforces, cmp.solved.codeforces)})</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </section>
  )
}

export default function Practice() {
  const { token } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    fetchPractice(token).then((r) => setData(r.data)).catch((e) => setError(e.message))
  }, [token])

  const header = (
    <PageHeader
      title="Practice"
      description="How consistently you practice, how many tries your problems take, and how your two platforms compare."
    />
  )

  if (error) return <div className="page-enter">{header}<Alert tone="error" title="Could not load practice">{error}</Alert></div>
  if (!data) return <div className="page-enter">{header}<p className="section-intro">Loading…</p></div>

  const linkCodeforces = (
    <Panel title="Link Codeforces for attempts and comparison">
      <p className="section-intro">
        Attempt and success analysis needs failed submissions, which GitHub repos don't keep. Link your Codeforces handle to see them, and to compare it with LeetCode.
      </p>
      <Link to="/accounts" className={buttonClass({ variant: 'secondary' })}>Link Codeforces</Link>
    </Panel>
  )

  if (data.consistency.longestStreak === 0 && !data.codeforces) {
    return (
      <div className="page-enter">
        {header}
        <EmptyState
          code="0 dated solves"
          title="Nothing to analyze yet"
          actions={<Link to="/accounts" className={buttonClass()}>Set up coding accounts</Link>}
        >
          Link a GitHub repository of LeetCode solutions or your Codeforces handle.
        </EmptyState>
      </div>
    )
  }

  return (
    <div className="page-enter">
      {header}
      <div className="stack">
        <Consistency c={data.consistency} />
        {data.codeforces ? <Attempts cf={data.codeforces} /> : linkCodeforces}
        {data.comparison && <Comparison cmp={data.comparison} />}
      </div>
    </div>
  )
}
