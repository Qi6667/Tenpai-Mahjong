import './table-indicators.css';

export function HundredPointStick() {
  return (
    <svg className="point-stick hundred-point-stick" viewBox="0 0 64 14" aria-hidden="true" data-points="100">
      <rect x="1" y="1" width="62" height="12" rx="2" fill="#f5f2e9" stroke="#aaa89e" />
      {[23, 29, 35, 41].flatMap((x) => [4.5, 9.5].map((y) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="1.5" fill="#25342e" />
      )))}
    </svg>
  );
}

export function ThousandPointStick() {
  return (
    <svg className="point-stick thousand-point-stick" viewBox="0 0 64 14" aria-hidden="true" data-points="1000">
      <rect x="1" y="1" width="62" height="12" rx="2" fill="#f5f2e9" stroke="#aaa89e" />
      <circle cx="32" cy="7" r="2.3" fill="#bb3436" />
    </svg>
  );
}

export function PointCounters({ honba, riichiPot }: { honba: number; riichiPot?: number }) {
  return (
    <div className="point-counters">
      <span className="point-counter" role="img" aria-label={`百点本场棒，${honba}根`}>
        <HundredPointStick /><span aria-hidden="true">× {honba}</span>
      </span>
      {riichiPot !== undefined && (
        <span className="point-counter" role="img" aria-label={`千点立直供托棒，${riichiPot}根`}>
          <ThousandPointStick /><span aria-hidden="true">× {riichiPot}</span>
        </span>
      )}
    </div>
  );
}
