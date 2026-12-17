// Drawings for the screens that would otherwise be empty. Colours are the design tokens.

/** Morning and night around a bowl and a ball. */
export function DayArt() {
  return (
    <svg className="art" viewBox="0 0 280 170" aria-hidden="true">
      <circle cx="140" cy="88" r="76" fill="var(--soft)" />
      <g className="art__float">
        <circle cx="72" cy="52" r="27" fill="var(--sun)" />
        <circle cx="63" cy="50" r="3" fill="var(--night)" />
        <circle cx="81" cy="50" r="3" fill="var(--night)" />
        <path d="M63 60q9 8 18 0" fill="none" stroke="var(--night)" strokeWidth="3" />
      </g>
      <g className="art__float art__float--late">
        <path d="M222 30a30 30 0 1 0 24 44a25 25 0 0 1-24-44z" fill="var(--t-sleep)" />
      </g>
      <path d="M92 104h96a48 40 0 0 1-96 0z" fill="var(--t-meal)" />
      <path
        d="M122 90c0-12 12-12 12-24M146 90c0-12 12-12 12-24"
        fill="none"
        stroke="var(--t-meal)"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <g className="art__float art__float--late">
        <circle cx="216" cy="128" r="22" fill="var(--t-activity)" />
        <path d="M194 128h44M216 106v44" stroke="var(--card)" strokeWidth="3" />
      </g>
      <g fill="var(--t-mood)">
        <circle className="art__star" cx="46" cy="116" r="5" />
        <circle className="art__star" cx="170" cy="24" r="4" />
        <circle className="art__star" cx="252" cy="96" r="3" />
      </g>
    </svg>
  );
}

/** Bars still growing. */
export function ChartArt() {
  return (
    <svg className="art" viewBox="0 0 280 170" aria-hidden="true">
      <circle cx="140" cy="88" r="76" fill="var(--soft)" />
      <g className="art__float">
        <rect x="74" y="96" width="30" height="48" rx="10" fill="var(--t-meal)" />
        <rect x="114" y="66" width="30" height="78" rx="10" fill="var(--t-sleep)" />
        <rect x="154" y="84" width="30" height="60" rx="10" fill="var(--t-activity)" />
        <rect x="194" y="44" width="30" height="100" rx="10" fill="var(--sun)" />
      </g>
      <path d="M60 150h180" stroke="var(--line)" strokeWidth="4" strokeLinecap="round" />
      <g fill="var(--t-mood)">
        <circle className="art__star" cx="64" cy="56" r="5" />
        <circle className="art__star" cx="240" cy="30" r="4" />
      </g>
    </svg>
  );
}
