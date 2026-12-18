import { useMemo, useState } from 'react'

const COL_W = 184
const NODE_W = 150
const NODE_H = 28
const ROW_H = 38
const TOP = 30 // room for the column headings
const LEVELS = [
  ['none', 'Not started'],
  ['weak', 'Weak'],
  ['developing', 'Developing'],
  ['strong', 'Strong'],
]
const levelName = Object.fromEntries(LEVELS)

// Places nodes in columns by depth. Within a column, nodes are ordered by the average height
// of their neighbours (barycenter), a few sweeps each way, so edges cross less.
function layout(nodes, edges) {
  const columns = []
  for (const n of nodes) (columns[n.depth] ||= []).push(n.topic)
  const parents = {}, children = {}
  for (const [from, to] of edges) {
    ;(parents[to] ||= []).push(from)
    ;(children[from] ||= []).push(to)
  }
  const rows = Math.max(...columns.map((c) => c.length))
  const y = {}
  const place = () => columns.forEach((col) => col.forEach((t, i) => { y[t] = TOP + ((rows - col.length) / 2 + i) * ROW_H }))
  const avg = (list, fallback) => (list?.length ? list.reduce((s, t) => s + y[t], 0) / list.length : fallback)
  place()
  for (let sweep = 0; sweep < 4; sweep++) {
    const down = sweep % 2 === 0
    const order = down ? columns.slice(1) : columns.slice(0, -1).reverse()
    for (const col of order) {
      col.sort((a, b) => avg(down ? parents[a] : children[a], y[a]) - avg(down ? parents[b] : children[b], y[b]))
      place()
    }
  }
  const pos = {}
  columns.forEach((col, depth) => col.forEach((t) => { pos[t] = { x: depth * COL_W, y: y[t] } }))
  return { pos, parents, children, depthCount: columns.length, height: TOP + rows * ROW_H }
}

// Everything upstream and downstream of a topic, for highlighting its chain.
function chain(topic, parents, children) {
  const seen = new Set([topic])
  for (const links of [parents, children]) {
    const queue = [topic]
    while (queue.length) for (const n of links[queue.shift()] || []) if (!seen.has(n)) { seen.add(n); queue.push(n) }
  }
  return seen
}

export default function KnowledgeTree({ tree, topics, focus }) {
  const { pos, parents, children, depthCount, height } = useMemo(() => layout(tree.nodes, tree.edges), [tree])
  const [hover, setHover] = useState(null)
  const lit = hover ? chain(hover, parents, children) : null
  const next = new Set(focus.map((f) => f.topic))
  const stats = Object.fromEntries(topics.map((t) => [t.topic, t]))
  const node = Object.fromEntries(tree.nodes.map((n) => [n.topic, n]))
  const width = (depthCount - 1) * COL_W + NODE_W

  // Details sit in a fixed line above the tree, so they never cover the chain being traced.
  const detail = hover ? (() => {
    const t = stats[hover]
    return [
      <strong key="name">{hover}</strong>,
      `${levelName[node[hover].level]} · score ${node[hover].score}`,
      t ? `${t.easy} easy · ${t.medium} medium · ${t.hard} hard` : 'no problems solved yet',
      parents[hover] ? `needs ${parents[hover].join(', ')}` : 'a foundation topic',
      next.has(hover) && 'ready to learn next',
    ].filter(Boolean)
  })() : ['Hover a topic to see its level and trace what it builds on and unlocks.']

  return (
    <div className="chart">
      <ul className="chart-legend" role="list">
        {LEVELS.map(([level, label]) => (
          <li key={level}><span className={`swatch tree-swatch level-${level}`} aria-hidden="true" />{label}</li>
        ))}
        <li><span className="swatch tree-swatch is-next" aria-hidden="true" />Learn next</li>
      </ul>

      <p className="tree-detail" aria-hidden="true">
        {detail.map((part, i) => <span key={i}>{i > 0 && ' · '}{part}</span>)}
      </p>

      <div className="tree-scroll">
        <div className="tree-canvas" style={{ width, height }}>
          <svg width={width} height={height} aria-hidden="true" className="tree-svg">
            {Array.from({ length: depthCount }, (_, d) => (
              <text key={d} x={d * COL_W + NODE_W / 2} y={12} className="tree-heading">{d === 0 ? 'Foundations' : `Depth ${d}`}</text>
            ))}
            {tree.edges.map(([from, to]) => {
              const a = pos[from], b = pos[to]
              if (!a || !b) return null
              const x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2, x2 = b.x, y2 = b.y + NODE_H / 2
              const mid = (x1 + x2) / 2
              const on = lit && lit.has(from) && lit.has(to)
              return (
                <path
                  key={`${from}>${to}`}
                  d={`M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`}
                  className={`tree-edge${on ? ' is-lit' : lit ? ' is-dim' : ''}`}
                />
              )
            })}
            {tree.nodes.map((n) => {
              const { x, y } = pos[n.topic]
              return (
                <g
                  key={n.topic}
                  transform={`translate(${x},${y})`}
                  className={`tree-node level-${n.level}${next.has(n.topic) ? ' is-next' : ''}${lit && !lit.has(n.topic) ? ' is-dim' : ''}`}
                  onMouseEnter={() => setHover(n.topic)}
                  onMouseLeave={() => setHover(null)}
                >
                  <rect width={NODE_W} height={NODE_H} rx={6} />
                  <text x={10} y={NODE_H / 2}>{n.topic}</text>
                </g>
              )
            })}
          </svg>
        </div>
      </div>

      <table className="visually-hidden">
        <caption>Knowledge tree topics by depth, with your level and prerequisites</caption>
        <thead><tr><th>Topic</th><th>Depth</th><th>Level</th><th>Prerequisites</th></tr></thead>
        <tbody>
          {[...tree.nodes].sort((a, b) => a.depth - b.depth).map((n) => (
            <tr key={n.topic}>
              <th scope="row">{n.topic}</th>
              <td>{n.depth}</td>
              <td>{levelName[n.level]}{next.has(n.topic) ? ', learn next' : ''}</td>
              <td>{(parents[n.topic] || []).join(', ') || 'None'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
