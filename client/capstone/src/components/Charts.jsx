import { useState } from 'react'
import { byYear, lastYear } from '../lib/activity'

const DIFFICULTIES = ['Easy', 'Medium', 'Hard']
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// Rounds the axis top up to 1, 2 or 5 x 10^n so gridline labels are clean numbers.
function niceMax(value) {
  if (value <= 0) return 1
  const step = 10 ** Math.floor(Math.log10(value))
  return [1, 2, 5, 10].map((m) => m * step).find((n) => n >= value)
}

// Hover and keyboard focus both show the tooltip; the hit target is the whole column or row.
// Marks inside an aria-hidden plot pass focusable=false: their numbers are in a table instead.
function useHover() {
  const [hover, setHover] = useState(null)
  const bind = (key, focusable = true) => ({
    ...(focusable && { tabIndex: 0 }),
    onMouseEnter: () => setHover(key),
    onMouseLeave: () => setHover(null),
    onFocus: () => setHover(key),
    onBlur: () => setHover(null),
  })
  return [hover, bind]
}

export function Legend() {
  return (
    <ul className="chart-legend" role="list">
      {DIFFICULTIES.map((d) => (
        <li key={d}><span className={`swatch diff-${d.toLowerCase()}`} aria-hidden="true" />{d}</li>
      ))}
    </ul>
  )
}

export function ActivityChart({ activity }) {
  const months = lastYear(activity)
  const recent = months.some((m) => m.solved > 0)
  const [range, setRange] = useState(recent ? 'year' : 'all')
  const [hover, bind] = useHover()

  const bars = range === 'year' ? months : byYear(activity)
  const top = niceMax(Math.max(...bars.map((b) => b.solved)))
  const every = Math.ceil(bars.length / 12) // label at most ~12 columns so they never collide
  const hovered = bars.find((b) => b.key === hover)

  return (
    <div className="chart">
      <div className="chart-toolbar">
        <div className="range-toggle" role="group" aria-label="Time range">
          {[['year', 'Last 12 months'], ['all', 'All time']].map(([value, label]) => (
            <button key={value} type="button" aria-pressed={range === value} onClick={() => setRange(value)}>{label}</button>
          ))}
        </div>
        {range === 'year' && !recent && <span className="chart-note">Nothing solved in the last 12 months.</span>}
      </div>

      <div className="column-chart" aria-hidden="true">
        <div className="chart-grid">
          {[top, top / 2, 0].map((t) => <span key={t}><em>{t}</em></span>)}
        </div>
        <div className="chart-columns">
          {bars.map((b) => (
            <div key={b.key} className={`chart-col${hover === b.key ? ' is-active' : ''}`} {...bind(b.key, false)}>
              <span className="chart-bar" style={{ height: `${(b.solved / top) * 100}%` }} />
            </div>
          ))}
          {hovered && (
            <div
              className="chart-tip"
              style={{ left: `${((bars.indexOf(hovered) + 0.5) / bars.length) * 100}%`, bottom: `${(hovered.solved / top) * 100}%` }}
            >
              <strong>{plural(hovered.solved, 'problem')}</strong>
              <span>{hovered.label}</span>
            </div>
          )}
        </div>
        <div className="chart-labels">
          {bars.map((b, i) => <span key={b.key}>{i % every === 0 ? (range === 'year' ? b.short : b.label) : ''}</span>)}
        </div>
      </div>

      <table className="visually-hidden">
        <caption>New problems solved per {range === 'year' ? 'month' : 'year'}</caption>
        <tbody>{bars.map((b) => <tr key={b.key}><th scope="row">{b.label}</th><td>{b.solved}</td></tr>)}</tbody>
      </table>
    </div>
  )
}

// One 100% bar split by difficulty, with counts and shares in the legend rows.
export function DifficultyBar({ difficulty }) {
  const total = DIFFICULTIES.reduce((n, d) => n + (difficulty[d] || 0), 0) || 1
  const [hover, bind] = useHover()
  return (
    <div className="chart">
      <div className="seg-bar">
        {DIFFICULTIES.filter((d) => difficulty[d]).map((d) => (
          <span
            key={d}
            className={`diff-${d.toLowerCase()}${hover && hover !== d ? ' is-dim' : ''}`}
            style={{ flexGrow: difficulty[d] }}
            role="img"
            aria-label={`${d}: ${difficulty[d]}`}
            {...bind(d)}
          />
        ))}
      </div>
      <ul className="diff-rows" role="list">
        {DIFFICULTIES.map((d) => (
          <li key={d} className={hover === d ? 'is-active' : undefined}>
            <span className={`swatch diff-${d.toLowerCase()}`} aria-hidden="true" />
            <span className="diff-name">{d}</span>
            <span className="diff-count">{difficulty[d] || 0}</span>
            <span className="diff-share">{Math.round(((difficulty[d] || 0) / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// Most-practiced topics as horizontal bars, each split by difficulty.
export function TopicBars({ topics, limit = 8 }) {
  const [hover, bind] = useHover()
  const rows = topics
    .map((t) => ({ ...t, total: t.easy + t.medium + t.hard }))
    .sort((a, b) => b.total - a.total)
    .slice(0, limit)
  const top = rows[0]?.total || 1

  return (
    <div className="chart">
      <Legend />
      <ul className="topic-bars" role="list">
        {rows.map((t) => (
          <li
            key={t.topic}
            className={hover === t.topic ? 'is-active' : undefined}
            aria-label={`${t.topic}: ${t.total} problems, ${t.easy} easy, ${t.medium} medium, ${t.hard} hard, ${t.level}`}
            {...bind(t.topic)}
          >
            <span className="topic-name">{t.topic}</span>
            <span className="topic-track" aria-hidden="true">
              <span className="topic-fill" style={{ width: `${(t.total / top) * 100}%` }}>
                {DIFFICULTIES.map((d) => t[d.toLowerCase()] > 0 && (
                  <span key={d} className={`diff-${d.toLowerCase()}`} style={{ flexGrow: t[d.toLowerCase()] }} />
                ))}
              </span>
            </span>
            <span className="topic-total" aria-hidden="true">{t.total}</span>
            {hover === t.topic && (
              <span className="chart-tip topic-tip" aria-hidden="true">
                <strong>{plural(t.total, 'problem')}</strong>
                <span>{t.easy} easy · {t.medium} medium · {t.hard} hard</span>
                <span>Level: {t.level === 'none' ? 'not started' : t.level}</span>
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
