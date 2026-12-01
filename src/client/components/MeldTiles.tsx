import { Tile, tileName } from '../tiles';
import { layoutMeld, type DisplayMeld, type MeldSource } from '../meld-layout';
import './meld-tiles.css';

const NAMES = { chi: '吃', pon: '碰', kan: '明杠', ankan: '暗杠', kakan: '加杠' };
const SOURCES = { left: '上家', opposite: '对家', right: '下家' };

export function MeldTiles({
  meld, source, tiny = false, revealConcealed = false, className = '',
}: {
  meld: DisplayMeld;
  source: MeldSource | null;
  tiny?: boolean;
  revealConcealed?: boolean;
  className?: string;
}) {
  const columns = layoutMeld(meld, source);
  const added = columns.some((column) => column.addedTile);
  const name = added ? '加杠' : NAMES[meld.type];
  const origin = source && meld.type !== 'ankan' ? `来自${SOURCES[source]}` : '';
  return (
    <div
      className={`meld-tiles ${tiny ? 'meld-tiles-tiny' : ''} ${className}`}
      role="group"
      aria-label={[name, origin].filter(Boolean).join('，')}
      title={[name, origin].filter(Boolean).join(' · ')}
      data-meld-type={added ? 'kakan' : meld.type}
      data-call-source={meld.type === 'ankan' ? undefined : source ?? undefined}
      data-call-from={meld.from ?? undefined}
    >
      {columns.map((column, index) => (
        <span
          key={index}
          className={`meld-tile-slot${column.called ? ' meld-called-slot' : ''}${column.addedTile ? ' meld-stacked-slot' : ''}`}
          data-called={column.called ? 'true' : undefined}
        >
          <Tile
            code={column.tile}
            small={!tiny}
            tiny={tiny}
            back={column.back && !revealConcealed}
            rotated={column.called}
            label={column.called ? `${tileName(column.tile)}，鸣来的牌，${origin}` : undefined}
          />
          {column.addedTile && (
            <Tile
              code={column.addedTile}
              small={!tiny}
              tiny={tiny}
              rotated
              className="meld-added-tile"
              label={`${tileName(column.addedTile)}，加杠补入的牌`}
            />
          )}
        </span>
      ))}
    </div>
  );
}
