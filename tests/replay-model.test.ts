import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createMatch, publicView } from '../src/game/engine';
import type { GameState, Seat } from '../src/game/types';
import type { ReplayPosition } from '../src/game/replay-types';
import { buildReplayFrames, replayBreakLabel, replayTurnIndices } from '../src/client/replay-model';

const NOW = 1_800_000_000_000;
const tiles = (notation: string) => [...notation.matchAll(/([mpsz])(\d+)/g)]
  .flatMap(([, suit, digits]) => [...digits!].map((digit) => suit! + digit));

function snapshot(state: GameState): ReplayPosition {
  return structuredClone({ players: state.players, wall: state.wall, deadWall: state.deadWall,
    dora: state.dora, ura: state.ura, guesses: state.guesses, phase: state.phase,
    turn: state.turn, attacker: state.attacker, kanCount: state.kanCount,
    riichiPot: state.riichiPot, result: state.result });
}

function fixture(base = 'm123p123s123789z1', draw = 'z4') {
  const state = createMatch(['甲', '乙'], 30, NOW);
  state.firstCycle = false;
  state.players[0].hand = [...tiles(base), draw]; state.players[0].drawnIndex = state.players[0].hand.length - 1;
  state.players[1].hand = tiles('m123p2344s678z222'); state.players[1].drawnIndex = null;
  return state;
}

function prepare(state: GameState) {
  const round = state.replay![0]!;
  round.initial = snapshot(state);
  round.events = []; round.final = null; round.result = null; round.endedAt = null;
  // Fixtures choose hands deliberately. Keep the physical live/dead slot values
  // aligned with the chosen initial queues so identity tests remain meaningful.
  round.wallBreak!.order.slice(27, -14).forEach((id, index) => round.wallOrder[id] = state.wall[index]!);
  round.wallBreak!.order.slice(-14).forEach((id, index) => round.wallOrder[id] = state.deadWall[index]!);
  return state;
}

function assertLast(state: GameState) {
  const frames = buildReplayFrames(state.replay![0]!);
  assert.deepEqual(frames.at(-1)!.position, snapshot(state));
  assert.equal(frames.at(-1)!.precise, true, frames.at(-1)!.warnings.join('; '));
  return frames;
}

test('discard and automatic draw have distinct true hand and wall states, independent of final', () => {
  const state = prepare(fixture());
  const next = act(state, 0, { type: 'discard', index: 13 }, NOW + 1);
  const frames = assertLast(next);
  assert.deepEqual(frames.map((frame) => frame.event?.type), [undefined, 'discard', 'draw']);
  assert.equal(frames[1]!.position.players[1].hand.length, 13);
  assert.equal(frames[1]!.position.players[1].drawnIndex, null);
  assert.equal(frames[1]!.position.wall.length, 95);
  assert.equal(frames[2]!.position.players[1].hand.length, 14);
  assert.equal(frames[2]!.position.wall.length, 94);
  next.replay![0]!.final = { ...snapshot(next), wall: ['fake'] };
  assert.deepEqual(buildReplayFrames(next.replay![0]!), frames, 'intermediate frames never substitute final state');
});

test('chi and pon reconstruct actual consumed hand slots and the called river tile', () => {
  for (const [tile, type] of [['p1', 'chi'], ['p4', 'pon']] as const) {
    let state = prepare(fixture('m123p123s123789z1', tile));
    state = act(state, 0, { type: 'discard', index: 13 }, NOW + 1);
    const choice = publicView(state, 1).actions.calls.find((option) => option.type === type)!;
    assert.ok(choice);
    state = act(state, 1, { type: 'call', option: choice.id }, NOW + 2);
    const frame = assertLast(state).at(-1)!;
    assert.equal(frame.position.players[1].hand.length, 11);
    assert.equal(frame.position.players[1].drawnIndex, null);
    assert.equal(frame.position.players[1].melds[0]!.type, type);
    assert.equal(frame.position.players[0].river[0]!.called, true);
  }
});

test('open, concealed and promoted kan preserve the meld step, replacement identity, and dead-wall transfer', () => {
  for (const kind of ['kan', 'ankan', 'kakan'] as const) {
    let state = fixture(kind === 'ankan' ? 'm111p123s123789z1' : 'p123s123789z1', 'm1');
    let seat: Seat = 0;
    if (kind === 'kan') {
      state = fixture('m123p123s123789z1', 'p4');
      state.players[1].hand = tiles('m123p4445s678z222');
      seat = 1;
    } else if (kind === 'kakan') state.players[0].melds = [{
      type: 'pon', tiles: ['m1', 'm1', 'm1'], from: 1, calledTile: 'm1', notation: 'm111=',
    }];
    prepare(state);
    if (kind === 'kan') state = act(state, 0, { type: 'discard', index: 13 }, NOW + 1);
    const before = structuredClone(state);
    const actions = publicView(state, seat).actions;
    const choice = (kind === 'kan' ? actions.calls : actions.kans).find((option) => option.type === kind)!;
    assert.ok(choice, kind);
    state = act(state, seat, { type: kind === 'kan' ? 'call' : 'kan', option: choice.id }, NOW + 2);
    const frames = assertLast(state);
    const callFrame = frames.at(-2)!, drawFrame = frames.at(-1)!;
    assert.equal(callFrame.position.players[seat].hand.length, 10, kind);
    assert.equal(callFrame.position.players[seat].drawnIndex, null);
    assert.equal(callFrame.position.wall.length, before.wall.length);
    assert.deepEqual(callFrame.position.deadWall, before.deadWall);
    assert.equal(drawFrame.position.players[seat].hand.length, 11);
    assert.equal(drawFrame.position.deadWall[0], before.wall.at(-1));
    const round = state.replay![0]!;
    const deadId = round.wallBreak!.order[122]!;
    const tailId = round.wallBreak!.order[121]!;
    assert.equal(drawFrame.lastDrawId, deadId);
    assert.equal(drawFrame.deadWall.find((tile) => tile.id === deadId)!.used, true);
    assert.equal(drawFrame.liveWall.find((tile) => tile.id === tailId)!.transferred, true);
    assert.equal(drawFrame.liveWall.find((tile) => tile.id === tailId)!.used, false, 'a tail transfer is not a draw into a hand');
    assert.equal(drawFrame.position.dora.length, 2);
    const legacy = structuredClone(round);
    legacy.wallOrder = legacy.wallBreak!.order.map((id) => legacy.wallOrder[id]!);
    delete legacy.wallBreak; delete legacy.formatVersion;
    legacy.dealOrder.forEach((deal) => delete deal.slot);
    legacy.events.forEach((event) => delete event.patch);
    const oldFrame = buildReplayFrames(legacy).at(-1)!;
    assert.equal(oldFrame.precise, false);
    assert.deepEqual(oldFrame.position.players, state.players, `legacy ${kind} hand and melds`);
    assert.deepEqual(oldFrame.position.wall, state.wall);
    assert.deepEqual(oldFrame.position.deadWall, state.deadWall);
    assert.deepEqual(oldFrame.position.dora, state.dora);
  }
});

test('successive replacement draws track original dead slots and equal-valued tail transfers separately', () => {
  let state = fixture('m111p111s123789z1', 'm1');
  state.deadWall[0] = 'p1'; state.deadWall[1] = 's9';
  state.wall[state.wall.length - 1] = 'p1';
  prepare(state);
  const original = state.replay![0]!.wallBreak!.order;
  for (let index = 0; index < 2; index++) {
    const option = publicView(state, 0).actions.kans.find((choice) => choice.type === 'ankan')!;
    assert.ok(option);
    state = act(state, 0, { type: 'kan', option: option.id }, NOW + index);
    const last = assertLast(state).at(-1)!;
    assert.equal(last.lastDrawId, original[122 + index]);
    assert.equal(last.deadWall.filter((tile) => tile.used).length, index + 1);
    assert.equal(last.liveWall.filter((tile) => tile.transferred).length, index + 1);
    assert.equal(last.liveWall.filter((tile) => tile.used).length, 0);
  }
});

test('identical consecutive wall tiles retain distinct physical identities through advance and turn navigation', () => {
  let state = fixture();
  state.players[0].hand.pop(); state.players[0].drawnIndex = null;
  state.players[0].declared = 'riichi'; state.players[0].riichiLevel = 1;
  state.phase = 'attack'; state.attacker = 0; state.turn = 0; state.attackDrawsLeft = 5; state.frozenWaits = ['z1'];
  state.wall[0] = 'm9'; state.wall[1] = 'm9'; state.wall[2] = 'm9';
  prepare(state);
  state = act(state, 0, { type: 'draw' }, NOW + 1);
  state = act(state, 0, { type: 'advance' }, NOW + 2);
  const frames = assertLast(state);
  const ids = state.replay![0]!.wallBreak!.order.slice(27, 30);
  const last = frames.at(-1)!;
  assert.equal(last.liveWall.find((tile) => tile.id === ids[0])!.used, true);
  assert.equal(last.liveWall.find((tile) => tile.id === ids[1])!.used, true);
  assert.equal(last.liveWall.find((tile) => tile.id === ids[2])!.used, false);
  assert.equal(last.lastDrawId, ids[1]);
  assert.deepEqual(frames.map((frame) => frame.event?.type), [undefined, 'draw', 'discard', 'draw']);
  assert.deepEqual(replayTurnIndices(frames), [0, 1, 3]);
});

test('guess hit and result are separate frames and scores apply once on a win', () => {
  let state = fixture();
  state.players[0].hand.pop(); state.players[0].drawnIndex = null;
  state.phase = 'guess'; state.attacker = 0; state.turn = 1; state.frozenWaits = ['z1'];
  prepare(state);
  state = act(state, 1, { type: 'guess', tile: 'm9' }, NOW + 1);
  state = act(state, 1, { type: 'guess', tile: 'z1' }, NOW + 2);
  let frames = assertLast(state);
  assert.equal(frames.at(-2)!.position.guesses.at(-1)!.hit, true);
  assert.equal(frames.at(-2)!.position.phase, 'guess');
  assert.equal(frames.at(-1)!.position.phase, 'roundEnd');
  state = prepare(fixture('m123p12355s45667', 's8'));
  state = act(state, 0, { type: 'tsumo' }, NOW + 3);
  frames = assertLast(state);
  assert.equal(frames.at(-2)!.position.players[0].score, state.result!.score!.points);
  assert.equal(frames.at(-1)!.position.players[0].score, state.result!.score!.points);
});

test('legacy replay infers recorded actions without inventing dice cuts or borrowing final hands', () => {
  let state = prepare(fixture());
  state = act(state, 0, { type: 'discard', index: 13 }, NOW + 1);
  const round = structuredClone(state.replay![0]!);
  round.wallOrder = round.wallBreak!.order.map((id) => round.wallOrder[id]!);
  delete round.wallBreak; delete round.formatVersion;
  round.dealOrder.forEach((deal) => delete deal.slot);
  round.events.forEach((event) => delete event.patch);
  round.final = { ...snapshot(state), wall: ['fake'], players: structuredClone(state.players) };
  round.final.players[1].hand = ['fake'];
  const last = buildReplayFrames(round).at(-1)!;
  assert.equal(last.precise, false);
  assert.match(last.warnings.join(' '), /旧版|旧记录/);
  assert.deepEqual(last.position.players[1].hand, state.players[1].hand);
  assert.deepEqual(last.position.wall, state.wall);
  assert.match(replayBreakLabel(round), /未记录切牌位置/);
  assert.match(replayBreakLabel(state.replay![0]!), /右起数.+墩后开门/);
});
