import type { CSSProperties } from 'react';

export type TileCode = string;
export const TILE_TYPES = ['m', 'p', 's', 'z'].flatMap((s) =>
  Array.from({ length: s === 'z' ? 7 : 9 }, (_, i) => `${s}${i + 1}`),
);
const CHINESE = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const HONORS = ['東', '南', '西', '北', '白', '發', '中'];
const NAMES = ['东', '南', '西', '北', '白', '发', '中'];

export function tileName(code: string): string {
  const suit = code[0];
  const value = Number(code[1]) || 5;
  return suit === 'z'
    ? `${NAMES[value - 1]}`
    : `${value}${({ m: '万', p: '筒', s: '索' } as Record<string, string>)[suit] ?? ''}${code[1] === '0' ? '（赤）' : ''}`;
}

function dots(n: number): [number, number][] {
  const ends: [number, number][] = [
    [20, 20],
    [50, 20],
    [20, 45],
    [50, 45],
    [20, 70],
    [50, 70],
  ];
  if (n === 1) return [[35, 45]];
  if (n === 2)
    return [
      [35, 22],
      [35, 68],
    ];
  if (n === 3)
    return [
      [20, 22],
      [35, 45],
      [50, 68],
    ];
  if (n === 4)
    return [
      [20, 22],
      [50, 22],
      [20, 68],
      [50, 68],
    ];
  if (n === 5)
    return [
      [20, 22],
      [50, 22],
      [35, 45],
      [20, 68],
      [50, 68],
    ];
  if (n === 6) return ends;
  if (n === 7)
    return [
      [19, 18],
      [35, 28],
      [51, 18],
      [20, 48],
      [50, 48],
      [20, 72],
      [50, 72],
    ];
  if (n === 8)
    return [
      [20, 15],
      [50, 15],
      [20, 35],
      [50, 35],
      [20, 55],
      [50, 55],
      [20, 75],
      [50, 75],
    ];
  return [
    [17, 18],
    [35, 18],
    [53, 18],
    [17, 45],
    [35, 45],
    [53, 45],
    [17, 72],
    [35, 72],
    [53, 72],
  ];
}
function Bamboo({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <g
      transform={`translate(${x} ${y})`}
      fill="none"
      stroke={color}
      strokeWidth="4"
      strokeLinecap="round"
    >
      <path d="M0 -8 L0 8 M-3 -4 L3 -4 M-3 4 L3 4" />
      <path d="M0 -8 L3 -10 M0 8 L-3 10" strokeWidth="2" />
    </g>
  );
}

export function TileFace({ code }: { code: TileCode }) {
  const suit = code[0],
    n = Number(code[1]) || 5,
    red = code[1] === '0';
  const ink = red ? '#b93d35' : '#1d3b4b';
  return (
    <svg viewBox="0 0 70 90" aria-hidden="true" className="tile-art">
      {suit === 'm' && (
        <>
          <text
            x="35"
            y="40"
            textAnchor="middle"
            fill={ink}
            fontSize="37"
            fontFamily="KaiTi, STKaiti, serif"
            fontWeight="700"
          >
            {CHINESE[n - 1]}
          </text>
          <text
            x="35"
            y="78"
            textAnchor="middle"
            fill="#b93d35"
            fontSize="33"
            fontFamily="KaiTi, STKaiti, serif"
            fontWeight="700"
          >
            萬
          </text>
        </>
      )}
      {suit === 'p' &&
        dots(n).map(([x, y], i) => (
          <g key={i} transform={`translate(${x} ${y})`}>
            <circle
              r={n === 1 ? 20 : 9}
              fill="none"
              stroke={
                red
                  ? '#b93d35'
                  : n === 1 || (n === 5 && i === 2) || (n === 7 && i < 3)
                    ? '#b93d35'
                    : '#244c68'
              }
              strokeWidth={n === 1 ? 4 : 3.2}
            />
            <circle
              r={n === 1 ? 13 : 4}
              fill="none"
              stroke={red ? '#b93d35' : '#244c68'}
              strokeWidth="1.7"
            />
            {n === 1 && (
              <>
                <circle r="6" fill="#b93d35" />
                <path d="M0 -17V-8 M0 8V17 M-17 0H-8 M8 0H17" stroke="#244c68" strokeWidth="2" />
              </>
            )}
          </g>
        ))}
      {suit === 's' && n === 1 && (
        <g stroke="#276552" strokeWidth="2" strokeLinecap="round">
          <path
            d="M32 52 Q10 36 24 23 Q32 16 43 27 L51 22 L47 32 Q51 52 37 60 L31 76 L25 72 L29 60 L17 64 L17 57Z"
            fill="#276552"
          />
          <path
            d="M25 31 Q36 32 40 43 L23 38 M25 43 L39 49 M30 53 L20 59 M35 56 L40 70"
            stroke="#f9f4e5"
          />
          <circle cx="38" cy="28" r="2" fill="#f8f3e6" />
          <path d="M44 29 L56 29 L48 33" fill="#b93d35" stroke="#b93d35" />
        </g>
      )}
      {suit === 's' &&
        n > 1 &&
        dots(n).map(([x, y], i) => (
          <Bamboo
            key={i}
            x={x}
            y={y}
            color={
              red ? '#b93d35' : (n === 7 && i < 3) || (n === 5 && i === 2) ? '#b93d35' : '#276552'
            }
          />
        ))}
      {suit === 'z' && n !== 5 && (
        <text
          x="35"
          y="66"
          textAnchor="middle"
          fill={n === 6 ? '#276552' : n === 7 ? '#b93d35' : '#223c4b'}
          fontSize="50"
          fontFamily="KaiTi, STKaiti, serif"
          fontWeight="700"
        >
          {HONORS[n - 1]}
        </text>
      )}
      {suit === 'z' && n === 5 && (
        <rect
          x="14"
          y="14"
          width="42"
          height="62"
          rx="3"
          fill="none"
          stroke="#56718a"
          strokeWidth="3"
        />
      )}
    </svg>
  );
}

interface TileProps {
  code?: TileCode;
  small?: boolean;
  tiny?: boolean;
  back?: boolean;
  selected?: boolean;
  disabled?: boolean;
  drawn?: boolean;
  rotated?: boolean;
  muted?: boolean;
  onClick?: () => void;
  label?: string;
  style?: CSSProperties;
  className?: string;
}
export function Tile({
  code = 'z1',
  small = false,
  tiny = false,
  back = false,
  selected = false,
  disabled = false,
  drawn = false,
  rotated = false,
  muted = false,
  onClick,
  label,
  style,
  className = '',
}: TileProps) {
  const classes = [
    'tile',
    small ? 'tile-small' : '',
    tiny ? 'tile-tiny' : '',
    back ? 'tile-back' : '',
    selected ? 'tile-selected' : '',
    drawn ? 'tile-drawn' : '',
    rotated ? 'tile-rotated' : '',
    muted ? 'tile-muted' : '',
    code[1] === '0' && !back ? 'tile-red' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  const content = back ? (
    <span className="tile-back-mark" />
  ) : (
    <>
      <TileFace code={code} />
      {code[1] === '0' && <span className="tile-red-label">赤</span>}
    </>
  );
  return onClick ? (
    <button
      type="button"
      className={classes}
      style={style}
      onClick={onClick}
      disabled={disabled}
      aria-label={label ?? tileName(code)}
      aria-pressed={selected}
    >
      {content}
    </button>
  ) : (
    <span
      className={classes}
      style={style}
      role="img"
      aria-label={back ? '背面牌' : (label ?? tileName(code))}
    >
      {content}
    </span>
  );
}
