import { useEffect, useState } from 'react'
import Link from '../components/Link'
import MeterList from '../components/MeterList'
import PageHeader from '../components/PageHeader'
import StatTile from '../components/StatTile'
import Alert from '../components/ui/Alert'
import EmptyState from '../components/ui/EmptyState'
import Panel from '../components/ui/Panel'
import { buttonClass } from '../components/ui/buttonClass'
import { fetchSkills } from '../lib/api'
import { useAuth } from '../lib/auth'
import { codeforcesUrl, verdictLabel } from '../lib/format'

// Small shares keep a decimal, so 0.4% vs 0.2% is not shown as 0% vs 0%.
const pct = (x) => (x < 0.1 ? `${(x * 100).toFixed(1)}%` : `${Math.round(x * 100)}%`)
const DIFFICULTIES = ['Easy', 'Medium', 'Hard']

const linkCodeforces = (what) => (
  <>
    <p className="section-intro">{what} needs your Codeforces submissions, failed ones included.</p>
    <Link to="/accounts" className={buttonClass({ variant: 'secondary' })}>Link Codeforces</Link>
  </>
)

function Profile({ p }) {
  if (!p) return <Panel title="Skill profile"><p className="section-intro">Solve at least 10 problems to get a profile.</p></Panel>
  return (
    <section className="stack" aria-labelledby="profile-title">
      <h2 className="section-title" id="profile-title">Skill profile</h2>
      <div className="stat-grid">
        <StatTile label="Your group" value={p.group} detail={`1 of ${p.groups} groups found among ${p.population.toLocaleString()} Codeforces users; ${pct(p.group_share)} of them are in it`} />
      </div>
      <div className="insight-grid">
        <Panel title="More than most users" description="Topics that make up a bigger share of your solves than of a typical user's.">
          {p.above.length === 0 ? <p className="section-intro">No topic stands out.</p> : (
            <MeterList rows={p.above.map((t) => ({ label: t.topic, value: t.share, detail: `${pct(t.share)} of your solves, typical ${pct(t.typical)}` }))} />
          )}
        </Panel>
        <Panel title="Less than most users" description="Topics most users practice a lot that are a small share of your solves.">
          {p.below.length === 0 ? <p className="section-intro">No gaps among the common topics.</p> : (
            <MeterList rows={p.below.map((t) => ({ label: t.topic, value: t.share, detail: `${pct(t.share)} of your solves, typical ${pct(t.typical)}` }))} />
          )}
        </Panel>
        <Panel title="Difficulty mix" description="Your solves by difficulty, next to a typical user's.">
          <table className="data-table">
            <thead><tr><th scope="col">Difficulty</th><th scope="col">You</th><th scope="col">Typical</th></tr></thead>
            <tbody>
              {DIFFICULTIES.map((d) => (
                <tr key={d}><th scope="row">{d}</th><td>{pct(p.difficulty[d])}</td><td>{pct(p.typical_difficulty[d])}</td></tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>
    </section>
  )
}

function Patterns({ patterns }) {
  return (
    <Panel
      title="Weakness patterns"
      description="Verdicts you get on a topic far more often than other users do on problems at the same distance from their level."
    >
      {patterns === null ? linkCodeforces('Weakness pattern detection') : patterns.length === 0 ? (
        <p className="section-intro">No unusual failure patterns: your failed verdicts are in line with other users at your level.</p>
      ) : (
        <ul className="platform-list" role="list">
          {patterns.map((p) => (
            <li key={`${p.topic}-${p.verdict}`} className="platform-row">
              <span className="platform-mono" aria-hidden="true">{p.ratio.toFixed(1)}×</span>
              <span>
                <span className="platform-name">{verdictLabel(p.verdict)}{p.topic === 'All' ? ', on every topic' : ` on ${p.topic}`}</span>
                <span className="platform-meta" style={{ display: 'block' }}>
                  {p.fails} times in {p.submissions} submissions; about {p.expected} would be typical
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

function Prediction({ pred }) {
  if (!pred) return <Panel title="Difficulty prediction">{linkCodeforces('Difficulty prediction')}</Panel>
  const shown = pred.curve.filter((c) => c.rating % 200 === 0)
  return (
    <section className="stack" aria-labelledby="prediction-title">
      <h2 className="section-title" id="prediction-title">Difficulty prediction</h2>
      <p className="section-intro">The model's chance that you solve a Codeforces problem you try, eventually (later tries included), from your record so far.</p>
      <div className="stat-grid">
        <StatTile label="Stretch rating" value={pred.stretch_rating ?? 'below 800'} detail="the highest rating where your chance is still 50% or more" />
      </div>
      <div className="insight-grid">
        <Panel title="Chance by rating" description="Averaged over the topics of your recent problems.">
          <MeterList rows={shown.map((c) => ({ label: String(c.rating), value: c.chance, detail: pct(c.chance) }))} />
        </Panel>
        <Panel title="Your unsolved problems" description="Problems you tried and haven't solved yet, with your chance now. Your earlier tries on the same problem aren't counted.">
          {pred.unsolved.length === 0 ? <p className="section-intro">You solved everything you tried.</p> : (
            <ul className="platform-list" role="list">
              {pred.unsolved.slice().sort((a, b) => b.chance - a.chance).map((u) => (
                <li key={u.id} className="platform-row">
                  <span className="platform-mono" aria-hidden="true">CF</span>
                  <span>
                    <a className="text-link platform-name" href={codeforcesUrl(u.id)} target="_blank" rel="noreferrer">{u.name || u.id}</a>
                    <span className="platform-meta" style={{ display: 'block' }}>{u.id}{u.rating ? ` · rated ${u.rating}` : ''}</span>
                  </span>
                  <span className="platform-side platform-meta">{pct(u.chance)} chance</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </section>
  )
}

export default function Skills() {
  const { token } = useAuth()
  const [data, setData] = useState(undefined)
  const [error, setError] = useState('')

  useEffect(() => {
    fetchSkills(token).then((r) => setData(r.data)).catch((e) => setError(e.message))
  }, [token])

  const header = (
    <PageHeader
      title="Skills"
      description="Machine-learning analysis trained on 6.9 million Codeforces attempts: what your practice is made of, where you fail more than others, and how hard you can go."
    />
  )

  if (error) return <div className="page-enter">{header}<Alert tone="error" title="Could not load skills">{error}</Alert></div>
  if (data === undefined) return <div className="page-enter">{header}<p className="section-intro">Loading…</p></div>
  if (data === null) {
    return (
      <div className="page-enter">
        {header}
        <Alert tone="info" title="The ML service is not running">Start it to see your skill analysis (see ml-service/README.md).</Alert>
      </div>
    )
  }
  if (!data.profile && !data.hasCodeforces) {
    return (
      <div className="page-enter">
        {header}
        <EmptyState code="0 problems analyzed" title="Nothing to analyze yet" actions={<Link to="/accounts" className={buttonClass()}>Set up coding accounts</Link>}>
          Link a GitHub repository of LeetCode solutions or your Codeforces handle.
        </EmptyState>
      </div>
    )
  }

  return (
    <div className="page-enter">
      {header}
      <div className="stack">
        <Profile p={data.profile} />
        <Patterns patterns={data.patterns} />
        <Prediction pred={data.prediction} />
      </div>
    </div>
  )
}
