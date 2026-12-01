import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createMatch, publicView } from '../src/game/engine';
import { normalizeTile } from '../src/game/engine';

const NOW = 1_800_000_000_000;
const tiles = (notation: string) =>
  [...notation.matchAll(/([mpsz])(\d+)/g)].flatMap(([, suit, digits]) =>
    [...digits!].map((digit) => suit! + digit),
  );

test('replay records the complete shuffled wall and the real packet deal with a separate first draw', () => {
  const state = createMatch(['东', '西'], 30, NOW);
  const round = state.replay![0]!;
  assert.equal(round.wallOrder.length, 136);
  assert.equal(round.dealOrder.length, 27);
  assert.deepEqual(
    round.dealOrder.map((item) => item.tile),
    round.wallBreak!.order.slice(0, 27).map((id) => round.wallOrder[id]),
  );
  assert.deepEqual(
    round.dealOrder.slice(0, 12).map((item) => item.seat),
    [0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0],
  );
  assert.deepEqual(round.dealOrder.at(-1), {
    seat: 0,
    tile: state.players[0].hand[13],
    kind: 'draw',
    slot: round.wallBreak!.order[26],
  });
  assert.equal(round.dealOrder.filter((item) => item.kind === 'deal').length, 26);
  assert.deepEqual(round.initial.players, state.players);
  assert.deepEqual(round.initial.wall, round.wallBreak!.order.slice(27, -14).map((id) => round.wallOrder[id]));
  assert.deepEqual(round.initial.deadWall, round.wallBreak!.order.slice(-14).map((id) => round.wallOrder[id]));
  assert.equal(round.honba, 0);
  assert.equal(round.final, null);
  const publicState = publicView(state, 1) as unknown as Record<string, unknown>;
  for (const secret of ['replay', 'wallOrder', 'dealOrder', 'wall', 'deadWall'])
    assert.equal(secret in publicState, false);
});

test('replay records a discard from its real slot and an automatic race draw without mutating the past', () => {
  const state = createMatch(['东', '西'], 30, NOW);
  const previous = structuredClone(state);
  const tile = state.players[0].hand[13]!;
  const next = act(state, 0, { type: 'discard', index: 13 }, NOW + 1);
  assert.deepEqual(state, previous);
  const events = next.replay![0]!.events;
  assert.equal(events[0]!.type, 'discard');
  assert.equal(events[0]!.tile, tile);
  assert.equal(events[0]!.fromIndex, 13);
  assert.equal(events[0]!.seat, 0);
  if (next.phase === 'race') {
    const draw = events.find((event) => event.type === 'draw')!;
    assert.equal(draw.seat, 1);
    assert.equal(draw.source, 'wall');
    assert.equal(draw.tile, state.wall[0]);
  }
  assert.deepEqual(
    events.map((event) => event.sequence),
    events.map((_, index) => index + 1),
  );
});

test('end of round freezes final hand order, remaining wall, dead wall and result', () => {
  const state = createMatch(['东', '西'], 30, NOW);
  state.players.forEach((player) => {
    player.draws = 18;
  });
  const next = act(state, 0, { type: 'discard', index: 13 }, NOW + 1);
  const round = next.replay![0]!;
  assert.equal(round.endedAt, NOW + 1);
  assert.equal(round.result!.reason, 'eighteen');
  assert.deepEqual(round.final!.players, next.players);
  assert.deepEqual(round.final!.wall, next.wall);
  assert.deepEqual(round.final!.deadWall, next.deadWall);
  assert.equal(round.events.at(-1)!.type, 'result');
  assert.deepEqual(round.events.at(-1)!.result, next.result);
  const nextRound = act(next, 0, { type: 'next' }, NOW + 2);
  assert.equal(nextRound.replay!.length, 2);
  assert.deepEqual(nextRound.replay![0], round);
  assert.equal(nextRound.replay![1]!.final, null);
});

test('legacy games never invent missing original walls or historical actions', () => {
  const state = createMatch(['东', '西'], 30, NOW);
  delete state.replay;
  state.players.forEach((player) => {
    player.draws = 18;
  });
  const ended = act(state, 0, { type: 'discard', index: 13 }, NOW + 1);
  assert.equal(ended.replay, undefined);
  const next = act(ended, 0, { type: 'next' }, NOW + 2);
  assert.equal(next.replay!.length, 1);
  assert.equal(next.replay![0]!.round, 2);
  assert.equal(next.replay![0]!.wallOrder.length, 136);
  for (const tile of new Set(next.replay![0]!.wallOrder.map(normalizeTile)))
    assert.equal(
      next.replay![0]!.wallOrder.filter((item) => normalizeTile(item) === tile).length,
      4,
    );
});

test('declarations, sequential guesses and safe automatic discards are recorded as concrete actions', () => {
  let state = createMatch(['东', '西'], 30, NOW);
  state.firstCycle = false;
  state.players[0].hand = [...tiles('m123p123s123789z1'), 'z2'];
  state.players[0].drawnIndex = 13;
  state = act(state, 0, { type: 'discard', index: 13, declare: 'riichi' }, NOW + 1);
  assert.equal(state.replay![0]!.events[0]!.action!.type, 'discard');
  assert.deepEqual(state.replay![0]!.events[0]!.action, {
    type: 'discard',
    index: 13,
    declare: 'riichi',
  });
  state = act(state, 1, { type: 'guess', tile: 'p0' }, NOW + 2);
  state = act(state, 1, { type: 'guess', tile: 'p9' }, NOW + 3);
  const guesses = state.replay![0]!.events.filter((event) => event.type === 'guess');
  assert.deepEqual(
    guesses.map((event) => [event.tile, event.seat]),
    [
      ['p5', 1],
      ['p9', 1],
    ],
  );
  assert.deepEqual(guesses[0]!.action, { type: 'guess', tile: 'p5' });
  state.wall = ['m9', 'p9', 's9'];
  state = act(state, 0, { type: 'draw' }, NOW + 4);
  state = act(state, 0, { type: 'advance' }, NOW + 5);
  assert.deepEqual(
    state.replay![0]!.events.slice(-2).map((event) => [event.type, event.tile]),
    [
      ['discard', 'm9'],
      ['draw', 'p9'],
    ],
  );
  assert.equal(
    state.replay![0]!.events.some((event) => event.type === 'advance'),
    false,
  );
});

test('kan and chi replay events contain the actual meld and replacement tile source', () => {
  let state = createMatch(['东', '西'], 30, NOW);
  state.firstCycle = false;
  state.players[0].hand = [...tiles('m111p123s123789z1'), 'm1'];
  state.players[0].drawnIndex = 13;
  const replacement = state.deadWall[0];
  const kan = publicView(state, 0).actions.kans.find((option) => option.type === 'ankan')!;
  state = act(state, 0, { type: 'kan', option: kan.id }, NOW + 1);
  const events = state.replay![0]!.events;
  assert.equal(events[0]!.meld!.type, 'ankan');
  assert.deepEqual(events[0]!.meld!.tiles, ['m1', 'm1', 'm1', 'm1']);
  assert.equal(events[1]!.source, 'deadWall');
  assert.equal(events[1]!.tile, replacement);

  state = createMatch(['东', '西'], 30, NOW);
  state.players[0].hand = [...tiles('m123p123s123789z1'), 'p1'];
  state.players[0].drawnIndex = 13;
  state.players[1].hand = tiles('m123p2344s678z222');
  state.players[1].drawnIndex = null;
  state = act(state, 0, { type: 'discard', index: 13 }, NOW + 1);
  const chi = publicView(state, 1).actions.calls.find(
    (option) => option.type === 'chi' && option.notation === 'p1-23',
  )!;
  state = act(state, 1, { type: 'call', option: chi.id }, NOW + 2);
  const call = state.replay![0]!.events.at(-1)!;
  assert.equal(call.type, 'call');
  assert.equal(call.seat, 1);
  assert.deepEqual(call.meld, state.players[1].melds[0]);
  assert.equal(call.meld!.calledTile, 'p1');
});
