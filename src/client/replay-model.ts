import type { Player, Seat, Tile } from '../game/types';
import type { ReplayEvent, ReplayPatch, ReplayPosition, ReplayRound } from '../game/replay-types';

export interface ReplayWallTile {
  id: number;
  tile: Tile;
  used: boolean;
  drawn: boolean;
  transferred?: boolean;
  seat?: Seat;
}
export interface ReplayFrame {
  step: number;
  event?: ReplayEvent;
  turn: number;
  position: ReplayPosition;
  liveWall: ReplayWallTile[];
  deadWall: ReplayWallTile[];
  dealt: ReplayWallTile[];
  lastDrawId?: number;
  precise: boolean;
  warnings: string[];
}

const clone = <T,>(value: T): T => structuredClone(value);
const normalized = (tile: Tile) => tile.replace('0', '5');
const sort = (hand: Tile[]) => hand.sort((a, b) =>
  'mpsz'.indexOf(a[0]!) * 10 + Number(normalized(a)[1]) -
  ('mpsz'.indexOf(b[0]!) * 10 + Number(normalized(b)[1])) || a.localeCompare(b));

function applyPatch(position: ReplayPosition, patch: ReplayPatch) {
  for (const change of patch.players ?? []) {
    const player = position.players[change.seat];
    for (const key of ['hand', 'drawnIndex', 'melds', 'score', 'draws', 'declared', 'riichiLevel', 'sticks'] as const)
      if (change[key] !== undefined) Object.assign(player, { [key]: clone(change[key]) });
    for (const changeRiver of change.riverSet ?? []) player.river[changeRiver.index] = clone(changeRiver.discard);
    player.river.push(...clone(change.riverAppend ?? []));
  }
  if (patch.wall?.takeHead) position.wall.splice(0, patch.wall.takeHead);
  if (patch.wall?.takeTail) position.wall.splice(-patch.wall.takeTail);
  for (const change of patch.deadWallSet ?? []) position.deadWall[change.index] = change.tile;
  for (const key of ['phase', 'turn', 'attacker', 'kanCount', 'riichiPot', 'result', 'dora', 'ura'] as const)
    if (patch[key] !== undefined) Object.assign(position, { [key]: clone(patch[key]) });
  position.guesses.push(...clone(patch.guessesAppend ?? []));
}

/** Old records have action descriptions, rather than exact deltas. Reconstruct
 * only what they actually recorded and surface the missing metadata to the UI.
 */
function applyLegacy(position: ReplayPosition, event: ReplayEvent, warn: (message: string) => void, deadIndex: number) {
  const player = event.seat === null ? null : position.players[event.seat];
  if (event.type === 'discard' && player) {
    const index = event.fromIndex ?? (event.action?.type === 'discard' ? event.action.index : undefined);
    if (index === undefined || index < 0 || index >= player.hand.length) {
      warn('旧记录缺少有效出牌位置，无法精确重建这一步手牌');
      return;
    }
    const tile = player.hand[index]!;
    if (event.tile && event.tile !== tile) warn('记录的出牌与此前手牌不一致，使用实际出牌索引重建');
    const tsumogiri = index === player.drawnIndex;
    const declaration = event.action?.type === 'discard' ? event.action.declare : undefined;
    player.hand.splice(index, 1); sort(player.hand); player.drawnIndex = null;
    player.river.push({ tile: event.tile ?? tile, fromIndex: index, tsumogiri, riichi: declaration === 'riichi', called: false });
    if (declaration) {
      player.declared = declaration;
      player.riichiLevel = declaration === 'riichi' ? 1 : 0;
      if (declaration === 'riichi' && player.sticks > 0) { player.sticks--; position.riichiPot++; }
      position.attacker = event.seat; position.phase = 'guess'; position.turn = (1 - event.seat!) as Seat;
    } else if (position.attacker !== null) {
      position.phase = event.message.includes('结束') ? 'guess' : 'attack';
      position.turn = position.phase === 'guess' ? (1 - position.attacker) as Seat : position.attacker;
    } else { position.phase = 'response'; position.turn = (1 - event.seat!) as Seat; }
  } else if ((event.type === 'kan' || event.type === 'call') && player && event.meld) {
    const meld = clone(event.meld);
    const oldPon = event.type === 'kan' ? player.melds.findIndex((item) =>
      item.type === 'pon' && normalized(item.tiles[0]!) === normalized(meld.tiles[0]!)) : -1;
    const consumed = [...meld.tiles];
    if (oldPon >= 0) {
      for (const tile of player.melds[oldPon]!.tiles) consumed.splice(consumed.indexOf(tile), 1);
      player.melds[oldPon] = meld;
    } else {
      if (event.type === 'call' && meld.calledTile) {
        consumed.splice(consumed.indexOf(meld.calledTile), 1);
        const river = meld.from === null ? [] : position.players[meld.from].river;
        if (river.length) river[river.length - 1]!.called = true;
      }
      player.melds.push(meld);
    }
    for (const tile of consumed) {
      const index = player.hand.indexOf(tile);
      if (index < 0) warn('旧记录副露用牌与手牌不一致，无法完全确认这一手');
      else player.hand.splice(index, 1);
    }
    sort(player.hand); player.drawnIndex = null;
    position.turn = event.seat!;
    position.phase = position.attacker === null ? 'race' : 'attack';
  } else if (event.type === 'draw' && player && event.tile) {
    if (event.source === 'deadWall') {
      const tail = position.wall.pop();
      if (tail !== undefined) position.deadWall[deadIndex] = tail;
      position.kanCount = deadIndex + 1;
      position.dora = position.deadWall.filter((_, index) => index >= 4 && index % 2 === 0).slice(0, deadIndex + 2);
      position.ura = position.deadWall.filter((_, index) => index >= 5 && index % 2 === 1).slice(0, deadIndex + 2);
    } else {
      const tile = position.wall.shift();
      if (tile !== event.tile) warn('记录摸牌与原牌墙顺序不一致，物理位置仍按原队列显示');
      if (position.attacker === null) player.draws++;
    }
    player.hand.push(event.tile); player.drawnIndex = player.hand.length - 1;
    position.turn = event.seat!;
    position.phase = position.attacker === null ? 'race' : 'attack';
  } else if (event.type === 'guess' && event.tile) {
    const prior = position.guesses.at(-1);
    const batch = prior ? prior.batch + (position.phase === 'guess' && position.guesses.filter((guess) => guess.batch === prior.batch).length >= 2 ? 1 : 0) : 1;
    const hit = event.message.includes('猜中');
    position.guesses.push({ tile: normalized(event.tile), hit, batch });
    if (!hit && position.guesses.filter((guess) => guess.batch === batch).length >= 2 && position.attacker !== null) {
      position.phase = 'attack'; position.turn = position.attacker;
    }
  } else if (event.type === 'result' && event.result) {
    position.result = clone(event.result); position.phase = 'roundEnd';
    if (event.result.winner !== null && event.result.score) position.players[event.result.winner].score += event.result.score.points;
  }
}

export function buildReplayFrames(round: ReplayRound): ReplayFrame[] {
  const position = clone(round.initial);
  position.kanCount ??= Math.max(0, position.dora.length - 1);
  position.result ??= null;
  const order = round.wallBreak?.order ?? Array.from({ length: round.wallOrder.length }, (_, index) => index);
  const dealtIds = round.dealOrder.map((deal, index) => deal.slot ?? order[index]!);
  const initialLive = order.slice(round.dealOrder.length, order.length - 14);
  const initialDead = order.slice(-14);
  const liveQueue = [...initialLive], currentDead = [...initialDead];
  const consumed = new Set<number>(), transferred = new Set<number>();
  let lastDrawId = round.dealOrder.map((deal) => deal.kind).lastIndexOf('draw');
  lastDrawId = lastDrawId < 0 ? -1 : dealtIds[lastDrawId]!;
  let deadDraws = position.kanCount, precise = round.formatVersion === 2;
  let turn = Math.max(1, ...position.players.map((player) => player.draws));
  const warnings: string[] = [];
  const warn = (message: string) => { precise = false; if (!warnings.includes(message)) warnings.push(message); };
  if (!round.wallBreak) warnings.push('旧记录未记录骰子切牌位置，按当时实际顺序展示');
  if (round.formatVersion !== 2) warn('旧版牌谱按动作重建；扣牌标记、瞬间阶段和部分计分状态可能不完整');
  if (order.length !== 136 || new Set(order).size !== 136) warn('记录缺少完整的136张物理牌位映射');
  const wallTile = (id: number, seat?: Seat): ReplayWallTile => ({
    id, tile: round.wallOrder[id] ?? 'back', used: consumed.has(id),
    drawn: id === lastDrawId, ...(transferred.has(id) ? { transferred: true } : {}),
    ...(seat !== undefined ? { seat } : {}),
  });
  const frames: ReplayFrame[] = [];
  const push = (event?: ReplayEvent) => frames.push({
    step: frames.length, ...(event ? { event } : {}), turn, position: clone(position),
    liveWall: initialLive.map((id) => wallTile(id)), deadWall: initialDead.map((id) => wallTile(id)),
    dealt: dealtIds.map((id, index) => ({ ...wallTile(id, round.dealOrder[index]!.seat), used: true })),
    ...(lastDrawId >= 0 ? { lastDrawId } : {}), precise, warnings: [...warnings],
  });
  push();
  for (const event of round.events) {
    const previousDraws = Math.max(...position.players.map((player) => player.draws));
    const index = event.deadIndex ?? deadDraws;
    if (event.type === 'draw' && event.tile) {
      if (event.source === 'deadWall') {
        const id = currentDead[index];
        if (id !== undefined) { consumed.add(id); lastDrawId = id; }
        const tail = liveQueue.pop();
        if (tail !== undefined) { transferred.add(tail); currentDead[index] = tail; }
        deadDraws = index + 1;
      } else {
        const id = liveQueue.shift();
        if (id !== undefined) { consumed.add(id); lastDrawId = id; }
      }
      if (lastDrawId >= 0 && round.wallOrder[lastDrawId] !== event.tile) warn('记录摸牌与物理牌位不一致，未按重复牌的牌值猜测位置');
    }
    if (event.patch) applyPatch(position, event.patch);
    else { warn('此步没有精确状态增量，按旧版动作重建'); applyLegacy(position, event, warn, index); }
    const draws = Math.max(...position.players.map((player) => player.draws));
    if (event.type === 'draw' && event.source !== 'deadWall' && draws === previousDraws && position.attacker !== null) turn++;
    else turn = Math.max(turn, draws);
    push(event);
  }
  return frames;
}

export function replayTurnIndices(frames: ReplayFrame[]) {
  return frames.flatMap((frame, index) => index === 0 || frame.turn !== frames[index - 1]!.turn ? [index] : []);
}

export function replayBreakLabel(round: ReplayRound) {
  const dice = `${round.dice[0]}＋${round.dice[1]}＝${round.dice[0] + round.dice[1]}`;
  const cut = round.wallBreak;
  return cut ? `骰子 ${dice} · 从庄家逆时针数至${['东', '南', '西', '北'][cut.side]}侧牌墙，右起数${cut.stacksFromRight}墩后开门，从第${cut.startStack}墩上层取牌（原牌位 ${cut.startSlot + 1}）`
    : `骰子 ${dice} · 旧记录未记录切牌位置，按原实际顺序回放`;
}
