import type { CSSProperties } from 'react';
import './tile-skin.css';

export type TileCode = string;
export const TILE_TYPES = ['m', 'p', 's', 'z'].flatMap((s) =>
  Array.from({ length: s === 'z' ? 7 : 9 }, (_, i) => `${s}${i + 1}`),
);
const NAMES = ['东', '南', '西', '北', '白', '发', '中'];
const HONOR_ASSETS = ['Ton', 'Nan', 'Shaa', 'Pei', 'Haku', 'Hatsu', 'Chun'];
const SUIT_ASSETS: Record<string, string> = { m: 'Man', p: 'Pin', s: 'Sou' };

export function tileName(code: string): string {
  const suit = code[0];
  const value = Number(code[1]) || 5;
  return suit === 'z'
    ? `${NAMES[value - 1]}`
    : `${value}${({ m: '万', p: '筒', s: '索' } as Record<string, string>)[suit] ?? ''}${code[1] === '0' ? '（赤）' : ''}`;
}

/** Original Regular SVGs from the user-supplied riichi-mahjong-tiles archive. */
export function tileAsset(code: TileCode): string {
  const suit = code[0];
  const value = Number(code[1]) || 5;
  const name =
    suit === 'z'
      ? HONOR_ASSETS[value - 1]
      : `${SUIT_ASSETS[suit]}${value}${code[1] === '0' ? '-Dora' : ''}`;
  return `/tiles/${name}.svg`;
}

export function TileFace({ code }: { code: TileCode }) {
  return (
    <img
      src={tileAsset(code)}
      alt=""
      aria-hidden="true"
      className="tile-art"
      draggable={false}
      width="300"
      height="400"
    />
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
  onDoubleClick?: () => void;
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
  onDoubleClick,
  label,
  style,
  className = '',
}: TileProps) {
  const classes = [
    'tile',
    'tile-classic',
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
  const content = back ? null : <TileFace code={code} />;
  return onClick || onDoubleClick ? (
    <button
      type="button"
      className={classes}
      style={style}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      disabled={disabled}
      aria-label={label ?? (back ? '背面牌' : tileName(code))}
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
