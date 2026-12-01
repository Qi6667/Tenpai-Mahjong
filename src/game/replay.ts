import type { GameAction, GameState, Seat, Tile } from './types';
import type { ReplayDeal, ReplayEvent, ReplayPatch, ReplayPlayerPatch, ReplayPosition, ReplayWallBreak } from './replay-types';

function position(state: GameState): ReplayPosition {
  return structuredClone({
    players: state.players, wall: state.wall, deadWall: state.deadWall,
    dora: state.dora, ura: state.ura, guesses: state.guesses,
    phase: state.phase, turn: state.turn, attacker: state.attacker,
    riichiPot: state.riichiPot, kanCount: state.kanCount, result: state.result,
  });
}

const different = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);

function delta(before: ReplayPosition, after: ReplayPosition, source?: 'wall' | 'deadWall'): ReplayPatch {
  const patch: ReplayPatch = {};
  const players: ReplayPlayerPatch[] = [];
  for (const seat of [0, 1] as const) {
    const previous = before.players[seat], next = after.players[seat];
    const player: ReplayPlayerPatch = { seat };
    for (const key of ['hand', 'drawnIndex', 'melds', 'score', 'draws', 'declared', 'riichiLevel', 'sticks'] as const) {
      if (different(previous[key], next[key])) Object.assign(player, { [key]: structuredClone(next[key]) });
    }
    if (next.river.length > previous.river.length) player.riverAppend = structuredClone(next.river.slice(previous.river.length));
    const changed = previous.river.flatMap((discard, index) =>
      next.river[index] && different(discard, next.river[index]) ? [{ index, discard: structuredClone(next.river[index]!) }] : []);
    if (changed.length) player.riverSet = changed;
    if (Object.keys(player).length > 1) players.push(player);
  }
  if (players.length) patch.players = players;
  const taken = before.wall.length - after.wall.length;
  if (taken > 0) patch.wall = source === 'deadWall' ? { takeTail: taken } : { takeHead: taken };
  const changedDead = after.deadWall.flatMap((tile, index) => before.deadWall[index] !== tile ? [{ index, tile }] : []);
  if (changedDead.length) patch.deadWallSet = changedDead;
  for (const key of ['phase', 'turn', 'attacker', 'kanCount', 'riichiPot', 'result', 'dora', 'ura'] as const) {
    if (different(before[key], after[key])) Object.assign(patch, { [key]: structuredClone(after[key]) });
  }
  if (after.guesses.length > before.guesses.length) patch.guessesAppend = structuredClone(after.guesses.slice(before.guesses.length));
  return patch;
}

export function startRoundReplay(state: GameState, wallOrder: Tile[], dealOrder: ReplayDeal[], wallBreak?: ReplayWallBreak) {
  state.replay ??= [];
  state.replay.push({
    formatVersion: 2,
    ...(wallBreak ? { wallBreak: structuredClone(wallBreak) } : {}),
    round: state.round, dealer: state.dealer, honba: state.honba ?? 0,
    startedAt: state.roundStartedAt, endedAt: null, dice: [...state.dice],
    wallOrder: [...wallOrder], dealOrder: structuredClone(dealOrder),
    initial: position(state), events: [], final: null, result: null,
  });
}

export function recordActionReplay(before: GameState, after: GameState, seat: Seat, action: GameAction, now: number) {
  if (before.round !== after.round || action.type === 'advance' || action.type === 'next') return;
  const round = after.replay?.find((item) => item.round === after.round);
  if (!round || round.endedAt !== null) return;
  let cursor = position(before);
  const add = (event: Pick<ReplayEvent, 'type' | 'seat' | 'message'> & Partial<ReplayEvent>, next: ReplayPosition) => {
    round.events.push(structuredClone({
      sequence: round.events.length + 1, at: now, wallRemaining: next.wall.length,
      ...event, patch: delta(cursor, next, event.source),
    }));
    cursor = structuredClone(next);
  };
  const automatic: { seat: Seat; tile: Tile; source: 'wall' | 'deadWall'; deadIndex?: number }[] = [];
  for (const drawingSeat of [0, 1] as const) {
    const prior = before.players[drawingSeat], next = after.players[drawingSeat];
    const kan = after.kanCount > before.kanCount && drawingSeat === seat;
    const race = next.draws > prior.draws;
    if (action.type !== 'draw' && next.drawnIndex !== null && (kan || race)) automatic.push({
      seat: drawingSeat, tile: next.hand[next.drawnIndex]!, source: kan ? 'deadWall' : 'wall',
      ...(kan ? { deadIndex: before.kanCount } : {}),
    });
  }

  // Each automatic draw is a separate frame: the call/discard frame must not
  // already contain the tile that the following draw event will introduce.
  const primary = position(after);
  for (const draw of automatic) {
    const player = primary.players[draw.seat];
    player.hand.splice(player.drawnIndex!, 1);
    player.drawnIndex = null;
    if (draw.source === 'wall') player.draws = before.players[draw.seat].draws;
    primary.wall = [...before.wall];
    if (draw.source === 'deadWall') {
      primary.deadWall = [...before.deadWall];
      primary.dora = [...before.dora]; primary.ura = [...before.ura];
      primary.kanCount = before.kanCount;
    } else primary.phase = 'response';
  }
  if (after.result) { primary.phase = before.phase; primary.result = null; }
  const original = before.players[seat], player = after.players[seat];
  const tile = action.type === 'discard' ? original.hand[action.index]
    : action.type === 'guess' ? after.guesses.at(-1)?.tile
    : action.type === 'tsumo' && original.drawnIndex !== null ? original.hand[original.drawnIndex]
    : action.type === 'draw' && player.drawnIndex !== null && after.wall.length < before.wall.length
      ? player.hand[player.drawnIndex] : undefined;
  const meld = action.type === 'call' || action.type === 'kan'
    ? player.melds.find((item, index) => different(item, original.melds[index])) : undefined;
  add({
    type: action.type, seat, message: after.lastEvent,
    action: action.type === 'guess' && tile ? { ...action, tile } : action,
    ...(tile ? { tile } : {}),
    ...(action.type === 'discard' ? { fromIndex: action.index } : {}),
    ...(action.type === 'draw' && tile ? { source: 'wall' } : {}),
    ...(meld ? { meld } : {}),
  }, primary);
  for (const draw of automatic) {
    const next = position(after);
    if (after.result) { next.result = null; next.phase = primary.phase; }
    add({ type: 'draw', ...draw, message: draw.source === 'deadWall' ? '摸入岭上牌' : '摸入一张牌' }, next);
  }
  if (after.result && (after.phase === 'roundEnd' || after.phase === 'matchEnd')) {
    round.endedAt = now; round.result = structuredClone(after.result); round.final = position(after);
    add({ type: 'result', seat: after.result.winner, result: after.result, message: after.result.message }, position(after));
  }
}
