type Series = { label: string; color: string; values: number[] };

/** Accessible SVG bar chart; a visually hidden table carries the same data for screen readers. */
export function BarChart({
  title,
  labels,
  series,
  formatValue,
}: {
  title: string;
  labels: string[];
  series: Series[];
  formatValue: (value: number) => string;
}) {
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const height = 160;
  const groupWidth = 100 / Math.max(1, labels.length);
  const barWidth = (groupWidth * 0.7) / series.length;

  return (
    <figure>
      <figcaption className="sr-only">{title}</figcaption>
      <svg viewBox={`0 0 100 ${height + 18}`} preserveAspectRatio="none" className="chart__svg" aria-hidden="true">
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} x1="0" x2="100" y1={height - height * f} y2={height - height * f} style={{ stroke: 'var(--chart-grid)' }} strokeWidth="0.2" />
        ))}
        {labels.map((label, i) =>
          series.map((s, j) => {
            const value = s.values[i] ?? 0;
            const h = (value / max) * (height - 4);
            const x = i * groupWidth + groupWidth * 0.15 + j * barWidth;
            return (
              <rect key={`${label}-${s.label}`} x={x} y={height - h} width={barWidth * 0.9} height={h} style={{ fill: s.color }} rx="0.6">
                <title>{`${label} · ${s.label}: ${formatValue(value)}`}</title>
              </rect>
            );
          }),
        )}
      </svg>
      <div className="chart__labels" style={{ gridTemplateColumns: `repeat(${labels.length}, minmax(0, 1fr))` }}>
        {labels.map((l) => (
          <span key={l}>{l}</span>
        ))}
      </div>
      <div className="chart__legend">
        {series.map((s) => (
          <span key={s.label} className="chart__legend-item">
            <span className="chart__swatch" style={{ background: s.color }} aria-hidden="true" />
            {s.label}
          </span>
        ))}
      </div>
      <div className="sr-only">
        <table>
          <caption>{title}</caption>
          <thead>
            <tr>
              <th scope="col">Period</th>
              {series.map((s) => (
                <th key={s.label} scope="col">
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {labels.map((label, i) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                {series.map((s) => (
                  <td key={s.label}>{formatValue(s.values[i] ?? 0)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
