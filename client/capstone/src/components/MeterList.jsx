// Rows with a bar for their share of the largest value (or of 1 for shares); the numbers are in the text.
export default function MeterList({ rows }) {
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
