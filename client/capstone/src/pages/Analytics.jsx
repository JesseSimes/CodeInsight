import { useEffect, useState } from 'react'
import { ActivityChart, DifficultyBar } from '../components/Charts'
import KnowledgeTree from '../components/KnowledgeTree'
import Link from '../components/Link'
import PageHeader from '../components/PageHeader'
import Alert from '../components/ui/Alert'
import Badge from '../components/ui/Badge'
import EmptyState from '../components/ui/EmptyState'
import Panel from '../components/ui/Panel'
import { buttonClass } from '../components/ui/buttonClass'
import { fetchInsights } from '../lib/api'
import { useAuth } from '../lib/auth'

const LEVEL_TONE = { strong: 'success', developing: 'neutral', weak: 'warning', none: 'warning' }

function TopicRow({ topic, detail, side }) {
  return (
    <li className="platform-row">
      <span className="platform-mono" aria-hidden="true">{topic.slice(0, 2).toUpperCase()}</span>
      <span>
        <span className="platform-name">{topic}</span>
        <span className="platform-meta" style={{ display: 'block' }}>{detail}</span>
      </span>
      <span className="platform-side">{side}</span>
    </li>
  )
}

const mix = (t) => `${t.easy} easy · ${t.medium} medium · ${t.hard} hard`

export default function Analytics() {
  const { token } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    fetchInsights(token).then((r) => setData(r.data)).catch((e) => setError(e.message))
  }, [token])

  const header = (
    <PageHeader
      title="Analytics"
      description="Your strengths and weaknesses, read from the knowledge graph built from every problem you have solved."
    />
  )

  if (error) return <div className="page-enter">{header}<Alert tone="error" title="Could not load analytics">{error}</Alert></div>
  if (!data) return <div className="page-enter">{header}<p className="section-intro">Loading…</p></div>

  if (data.solved === 0) {
    return (
      <div className="page-enter">
        {header}
        <EmptyState
          code="0 problems in your graph"
          title="No solved problems yet"
          actions={<Link to="/accounts" className={buttonClass()}>Link a GitHub repository</Link>}
        >
          Link and sync a repository of LeetCode solutions to build your analysis.
        </EmptyState>
      </div>
    )
  }

  const top = data.topics[0]?.score || 1

  return (
    <div className="page-enter">
      {header}

      <div className="stack">
        <div className="overview-grid">
          <Panel title="Activity" description="New problems solved, dated by your first commit of each solution.">
            <ActivityChart activity={data.activity} />
          </Panel>
          <Panel title={`${data.solved} problems solved`} description="By difficulty">
            <DifficultyBar difficulty={data.difficulty} />
          </Panel>
        </div>

        <Panel
          className="tree-panel"
          title="Knowledge tree"
          description="Topics from the Neo4j graph, laid out by prerequisite depth: each topic sits to the right of everything it builds on. Hover a topic to trace its chain."
        >
          <KnowledgeTree tree={data.tree} topics={data.topics} focus={data.focus} />
        </Panel>

        <div className="insight-grid">
          {data.next?.problems.length > 0 && (
            <Panel
              style={{ gridColumn: '1 / -1' }}
              title="Recommended problems"
              description={data.next.source === 'model'
                ? 'Picked by the CodeInsight model, trained on the solve order of 1,000 LeetCode users.'
                : 'From your Learn next topics. The ML service is not running.'}
            >
              <ol className="platform-list" role="list">
                {data.next.problems.map((p) => (
                  <li key={p.slug} className="platform-row">
                    <span className="platform-mono" aria-hidden="true">{p.difficulty[0]}</span>
                    <a className="text-link platform-name" href={`https://leetcode.com/problems/${p.slug}/`} target="_blank" rel="noreferrer">{p.title}</a>
                    <span className="platform-side"><Badge tone="neutral">{p.difficulty}</Badge></span>
                  </li>
                ))}
              </ol>
            </Panel>
          )}

          <Panel style={{ gridColumn: '1 / -1' }} title="Learn next" description="Topics you are ready for. Each one also unlocks the weak topics that depend on it.">
            {data.focus.length === 0 ? <p className="section-intro">Every topic in the knowledge tree is covered.</p> : (
              <ul className="platform-list" role="list">
                {data.focus.map((f) => (
                  <TopicRow
                    key={f.topic}
                    topic={f.topic}
                    detail={
                      <>
                        {f.unlocks.length ? `Unlocks ${f.unlocks.slice(0, 4).join(', ')}${f.unlocks.length > 4 ? ` and ${f.unlocks.length - 4} more` : ''}` : 'Ready to practice'}
                        {f.problems.length > 0 && (
                          <span className="problem-picks">
                            Try:{' '}
                            {f.problems.map((p, i) => (
                              <span key={p.slug}>
                                {i > 0 && ', '}
                                <a className="text-link" href={`https://leetcode.com/problems/${p.slug}/`} target="_blank" rel="noreferrer">{p.title}</a>
                                {' '}({p.difficulty})
                              </span>
                            ))}
                          </span>
                        )}
                      </>
                    }
                    side={<Badge tone={LEVEL_TONE[f.level]}>{f.level === 'none' ? 'not started' : f.level}</Badge>}
                  />
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Strengths">
            {data.strengths.length === 0 ? <p className="section-intro">No strong topics yet. Keep solving.</p> : (
              <ul className="platform-list" role="list">
                {data.strengths.map((t) => <TopicRow key={t.topic} topic={t.topic} detail={mix(t)} side={<Badge tone="success">strong</Badge>} />)}
              </ul>
            )}
          </Panel>

          <Panel title="Weaknesses">
            {data.weaknesses.length === 0 ? <p className="section-intro">No weak topics among the ones you have practiced.</p> : (
              <ul className="platform-list" role="list">
                {data.weaknesses.map((t) => <TopicRow key={t.topic} topic={t.topic} detail={`${t.reason} · ${mix(t)}`} side={<Badge tone="warning">{t.level}</Badge>} />)}
              </ul>
            )}
          </Panel>
        </div>

        <Panel title="All topics" description="Score weights problems by difficulty (easy 1, medium 2, hard 3), and a solve counts half as much for every year since you solved it.">
          <ul className="platform-list" role="list">
            {data.topics.map((t) => (
              <TopicRow
                key={t.topic}
                topic={t.topic}
                detail={
                  <>
                    {mix(t)}
                    <span className="meter" aria-hidden="true"><span style={{ width: `${(t.score / top) * 100}%` }} /></span>
                  </>
                }
                side={<Badge tone={LEVEL_TONE[t.level]}>{t.level} · {t.score}</Badge>}
              />
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  )
}
