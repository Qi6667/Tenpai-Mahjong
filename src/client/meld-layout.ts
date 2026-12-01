export type MeldSource = 'left' | 'opposite' | 'right';

/** Both game protocols retain the physical tile (including red fives). */
export interface DisplayMeld {
  type: 'chi' | 'pon' | 'kan' | 'ankan' | 'kakan';
  tiles: readonly string[];
  calledTile: string | null;
  from: number | null;
  notation: string;
}
export interface MeldColumn {
  tile: string;
  called: boolean;
  back: boolean;
  addedTile?: string;
}

/** Session IDs are not seating positions: rooms randomize physical seats. */
export function fourMeldSource(
  meld: DisplayMeld,
  owner: { seatIndex: number },
  players: readonly { seat: number; seatIndex: number }[],
): MeldSource | null {
  if (meld.type === 'ankan') return null;
  const source = players.find((player) => player.seat === meld.from);
  if (source) {
    const offset = (source.seatIndex - owner.seatIndex + 4) % 4;
    if (offset === 1) return 'right';
    if (offset === 2) return 'opposite';
    if (offset === 3) return 'left';
  }
  // Older records may lack the source player; core notation is relative to the caller.
  const marker = meld.notation.match(/[+=-]/)?.[0];
  return marker === '-' ? 'left' : marker === '=' ? 'opposite' : marker === '+' ? 'right' : null;
}

/** Reorder for display without changing stored melds or the actual claimed tile. */
export function layoutMeld(meld: DisplayMeld, source: MeldSource | null): MeldColumn[] {
  const tiles = [...meld.tiles];
  if (meld.type === 'ankan') {
    return tiles.map((tile, index) => ({
      tile, called: false, back: index === 0 || index === tiles.length - 1,
    }));
  }
  const marked = meld.notation.match(/(\d)[+=-]/);
  const calledTile = meld.calledTile ?? (marked ? meld.notation[0] + marked[1] : null);
  const markerIndex = meld.notation.search(/[+=-]/);
  const markedIndex = markerIndex < 0 ? -1 : (meld.notation.slice(1, markerIndex).match(/\d/g)?.length ?? 0) - 1;
  const calledIndex = tiles[markedIndex] === calledTile ? markedIndex : tiles.indexOf(calledTile ?? '');
  if (calledIndex < 0 || !source)
    return tiles.map((tile) => ({ tile, called: false, back: false }));

  // The duel protocol stores an added kan as type "kan"; notation distinguishes it.
  const added = tiles.length === 4 ? meld.notation.match(/[+=-](\d)$/) : null;
  let addedTile = added ? meld.notation[0] + added[1] : undefined;
  const remaining = tiles.filter((_, index) => index !== calledIndex);
  if (addedTile) {
    const addedIndex = remaining.lastIndexOf(addedTile);
    if (addedIndex >= 0) remaining.splice(addedIndex, 1);
    else addedTile = undefined;
  }
  const columns: MeldColumn[] = remaining.map((tile) => ({ tile, called: false, back: false }));
  // For a four-tile open kan the second tile denotes the opposite player.
  const at = source === 'left' ? 0 : source === 'opposite' ? 1 : columns.length;
  columns.splice(at, 0, { tile: tiles[calledIndex]!, called: true, back: false, ...(addedTile ? { addedTile } : {}) });
  return columns;
}
