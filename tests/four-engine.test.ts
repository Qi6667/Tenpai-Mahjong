import assert from 'node:assert/strict';
import test from 'node:test';
import Majiang from '@kobalab/majiang-core';
import {
  actFour,
  advanceFourTimeout,
  createFourMatch,
  fourView,
  GameError,
} from '../src/game/four/engine';
import {
  CHALLENGE_GOALS,
  type ChallengeGoal,
  type FourMode,
  type FourSeat,
  type FourState,
} from '../src/game/four/types';

const NOW = 1_800_000_000_000;
const SEATS: FourSeat[] = [0, 1, 2, 3];
const names: [string, string, string, string] = ['甲', '乙', '丙', '丁'];
const restored = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const core = (state: FourState): any => state.core;
const stable = (state: FourState, wind: number): FourSeat =>
  state.seatOrder[core(state)._model.player_id[wind]];
const tiles = (notation: string): string[] =>
  [...notation.split(',')[0]!.matchAll(/([mpsz])(\d+)/g)].flatMap(([, suit, digits]) =>
    [...digits!].map((n) => suit! + n),
  );
const QUIET = 'm147p258s369z1234';
const TANYAO = 'm234567p345s23455';
const CHANTA = 'm123p123s123789z11';

function putHand(state: FourState, wind: number, notation: string) {
  const hand = Majiang.Shoupai.fromString(notation);
  core(state)._model.shoupai[wind] = restored(hand);
  const seat = stable(state, wind);
  state.hands[seat] = tiles(hand.toString());
  state.drawnIndices[seat] = hand._zimo?.length === 2 ? state.hands[seat].length - 1 : null;
}

/** Seed a private rule position, then exercise only the exported player actions. */
function fixture(
  mode: FourMode = 'standard',
  hand = TANYAO,
  actorWind: FourSeat = 0,
  source?: FourState,
) {
  const state = source ?? createFourMatch(mode, names, { roundLength: 'south' }, NOW);
  state.seatOrder = [0, 1, 2, 3];
  state.teams = mode === 'standard' ? [null, null, null, null] : [0, 0, 1, 1];
  const game = core(state),
    model = game._model;
  game._status = 'zimo';
  game._reply = [{}, {}, {}, {}];
  game._diyizimo = false;
  game._fengpai = false;
  game._neng_rong = [true, true, true, true];
  game._lizhi = [0, 0, 0, 0];
  game._yifa = [0, 0, 0, 0];
  game._n_gang = [0, 0, 0, 0];
  game._gang = null;
  game._dapai = null;
  game._hule = [];
  game._hule_option = null;
  game._fenpei = null;
  game._lianzhuang = false;
  game._no_game = false;
  model.lunban = actorWind;
  model.shan._baopai = ['z7'];
  model.shan._fubaopai = ['z7'];
  state.result = null;
  state.matchResult = null;
  state.nextRound = false;
  state.phase = 'discard';
  state.deadline = NOW + 60_000;
  state.rivers = [[], [], [], []];
  state.draws = [0, 0, 0, 0];
  state.replies = {};
  model.he = SEATS.map(() => ({ _pai: [], _find: {} }));
  for (const wind of SEATS) putHand(state, wind, wind === actorWind ? hand : QUIET);
  const actor = stable(state, actorWind);
  state.pending = [actor];
  state.draws[actor] = 1;
  const round = state.replay[state.replay.length - 1]!;
  round.dealer = stable(state, 0);
  round.wind = ['東', '南', '西', '北'][model.zhuangfeng]!;
  round.handNumber = model.jushu + 1;
  round.events[0]!.data.defen = model.player_id.map((id: number) => model.defen[id]);
  return restored(state);
}

function discard(state: FourState, wind: FourSeat = 0, riichi = false) {
  const seat = stable(state, wind);
  return actFour(
    restored(state),
    seat,
    { type: 'discard', index: state.drawnIndices[seat]!, riichi },
    NOW + 1,
  );
}
function fullWall(state: FourState) {
  return [
    ...core(state)._model.shan._pai,
    ...state.hands.flat(),
    ...state.rivers.flat().map((p) => p.tile),
  ];
}

test('four-player deal preserves every physical tile, records packet dealing, and hides live private data', () => {
  for (const mode of ['standard', 'team', 'challenge'] as FourMode[]) {
    const state = createFourMatch(mode, names, { roundLength: 'east', thinkingSeconds: 30 }, NOW);
    assert.equal(state.config.roundLength, mode === 'standard' ? 'east' : 'south');
    assert.equal(state.config.thinkingSeconds, mode === 'standard' ? 30 : 60);
    assert.equal(new Set(state.seatOrder).size, 4);
    const round = state.replay[0]!;
    assert.equal(round.rawWall.length, 136);
    assert.equal(new Set(round.wallOrder).size, 136);
    assert.equal(round.dealOrder.length, 52);
    assert.equal(new Set(round.dealOrder.map((d) => d.slot)).size, 52);
    assert.equal(round.deadWallSlots!.length, 14);
    assert.equal(round.doraSlots!.length, 5);
    assert.equal(round.uraSlots!.length, 5);
    assert.equal(fullWall(state).length, 136);
    const normalized = fullWall(state).map((t) => t.replace('0', '5'));
    assert.equal(new Set(normalized).size, 34);
    for (const tile of new Set(normalized))
      assert.equal(normalized.filter((t) => t === tile).length, 4);
    for (const tile of ['m0', 'p0', 's0'])
      assert.equal(fullWall(state).filter((t) => t === tile).length, 1);
    for (const seat of SEATS) {
      assert.equal(round.dealOrder.filter((d) => d.seat === seat).length, 13);
      const view = fourView(restored(state), seat);
      assert.equal(view.players[seat].score, 25000);
      assert.equal(view.players[seat].hand!.length, view.players[seat].concealedCount);
      for (const other of SEATS.filter((s) => s !== seat))
        assert.equal(view.players[other].hand, null);
      assert.equal('core' in view || 'replay' in view || 'rawWall' in view, false);
    }
    // The actual 4-tile packets alternate around all four seats, with a final single each.
    assert.deepEqual(
      round.dealOrder.slice(0, 16).map((d) => d.seat),
      state.seatOrder.flatMap((s) => [s, s, s, s]),
    );
    if (mode !== 'standard')
      for (const team of [0, 1]) {
        const indices = state.seatOrder
          .map((s, i) => (state.teams[s] === team ? i : -1))
          .filter((i) => i >= 0);
        assert.equal(indices.length, 2);
        assert.ok([1, 3].includes(Math.abs(indices[0]! - indices[1]!)));
      }
  }
});

test('JSON restoration can play a complete round through timeout, preserve the replay, and start only from the next dealer', () => {
  let state = createFourMatch('standard', names, { roundLength: 'east', thinkingSeconds: 20 }, NOW);
  let steps = 0;
  while (state.phase !== 'roundEnd' && state.phase !== 'matchEnd') {
    assert.ok(steps++ < 300, 'the live wall must eventually exhaust');
    const deadline = state.deadline!;
    const before = restored(state);
    assert.deepEqual(
      advanceFourTimeout(restored(state), deadline - 1),
      before,
      'no premature timeout',
    );
    const active = state.phase === 'discard' ? state.pending[0]! : null;
    const drawnTile = active === null ? null : state.hands[active][state.drawnIndices[active]!];
    const riverLength = active === null ? 0 : state.rivers[active].length;
    state = advanceFourTimeout(restored(state), deadline);
    assert.equal(fullWall(state).length, 136);
    if (active !== null) {
      assert.equal(state.rivers[active].length, riverLength + 1);
      assert.equal(state.rivers[active].at(-1)!.tile, drawnTile);
      assert.equal(state.rivers[active].at(-1)!.tsumogiri, true);
    }
  }
  assert.equal(state.phase, 'roundEnd');
  assert.ok(state.replay[0]!.result);
  assert.ok(state.replay[0]!.events.some((e) => e.type === 'dapai'));
  for (const event of state.replay[0]!.events) {
    assert.equal(
      event.position!.players.every((p) => p.hand !== null),
      true,
    );
    assert.equal(new Set(event.position!.wallSlots).size, event.position!.wallSlots.length);
  }
  const view = fourView(restored(state), 0);
  assert.throws(
    () =>
      actFour(restored(state), ((view.nextDealer + 1) % 4) as FourSeat, { type: 'next' }, NOW + 1),
    GameError,
  );
  const next = actFour(restored(state), view.nextDealer, { type: 'next' }, NOW + 1);
  assert.equal(next.phase, 'discard');
  assert.equal(next.round, 2);
  assert.equal(fourView(next, view.nextDealer).dealer, view.nextDealer);
});

test('a real closed tsumo settles scores once, including after serialization, and records the winning hand', () => {
  const before = fixture('standard', CHANTA);
  const seat = stable(before, 0);
  assert.equal(fourView(before, seat).actions.canTsumo, true);
  const state = actFour(before, seat, { type: 'tsumo' }, NOW + 1);
  assert.equal(state.phase, 'roundEnd');
  assert.equal(state.result!.reason, 'win');
  assert.equal(state.result!.wins[0]!.seat, seat);
  assert.equal(state.result!.wins[0]!.from, null);
  assert.ok(state.result!.wins[0]!.yaku.some((y) => y.name === '混全帯幺九'));
  assert.ok(state.result!.wins[0]!.points > 0);
  const view = fourView(restored(state), seat);
  assert.equal(
    view.players.reduce((n, p) => n + p.score, 0),
    100000,
  );
  assert.equal(
    state.result!.delta.reduce((n, delta) => n + delta, 0),
    0,
  );
  assert.deepEqual(state.replay[0]!.result, state.result);
  const lastPosition = state.replay[0]!.events.at(-1)!.position!;
  assert.deepEqual(
    lastPosition.players.map((p) => p.score),
    view.players.map((p) => p.score),
  );
  assert.equal(lastPosition.handNumber, 1, 'settled hand must not be labeled as its successor');
  assert.throws(() => actFour(restored(state), seat, { type: 'tsumo' }, NOW + 2), GameError);
});

test('standard riichi costs 1000 and subsequently permits only the newly drawn discard', () => {
  let state = fixture('standard', 'm123p123s123789z1z2');
  const seat = stable(state, 0),
    index = state.drawnIndices[seat]!;
  assert.ok(fourView(state, seat).actions.riichiIndices.includes(index));
  state = discard(state, 0, true);
  let view = fourView(state, seat);
  assert.equal(view.players[seat].score, 24000);
  assert.equal(view.players[seat].riichi, true);
  assert.equal(view.players[seat].riichiStick, true);
  assert.equal(view.players[seat].river.at(-1)!.riichi, true);
  assert.equal(view.riichiPot, 1);
  for (let guard = 0; !(state.phase === 'discard' && state.pending[0] === seat); guard++) {
    assert.ok(guard < 20);
    state = advanceFourTimeout(restored(state), state.deadline!);
  }
  view = fourView(state, seat);
  assert.deepEqual(view.actions.discardIndices, [state.drawnIndices[seat]!]);
});

test('a riichi tray stick waits for acceptance, even when an older deposit is carried', () => {
  let state = fixture('standard', 'm123p123s123789z1z2');
  core(state)._model.lizhibang = 1;
  putHand(state, 1, 'm123p123s123789z2');
  state = discard(state, 0, true);
  let view = fourView(restored(state), 0);
  assert.equal(state.phase, 'response');
  assert.equal(view.players[0].river.at(-1)!.riichi, true, 'the declaration tile is sideways immediately');
  assert.equal(view.players[0].riichi, true);
  assert.equal(view.players[0].riichiStick, false, 'a carried deposit cannot masquerade as this declaration');
  assert.equal(view.players[0].score, 25000);
  assert.equal(view.riichiPot, 1);
  state = actFour(restored(state), 1, { type: 'pass' }, NOW + 2);
  view = fourView(restored(state), 0);
  assert.equal(view.players[0].riichiStick, true);
  assert.equal(view.players[0].score, 24000);
  assert.equal(view.riichiPot, 2);
  assert.equal(state.replay[0]!.events.at(-1)!.position!.players[0].riichiStick, true);
});

test('a declaration claimed by ron never leaves a paid stick on the tray', () => {
  let state = fixture('standard', 'm123p123s123789z1z2');
  core(state)._model.lizhibang = 1;
  putHand(state, 1, 'm123p123s123789z2');
  state = discard(state, 0, true);
  state = actFour(restored(state), 1, { type: 'ron' }, NOW + 2);
  const view = fourView(restored(state), 0);
  assert.equal(state.phase, 'roundEnd');
  assert.equal(view.riichiPot, 0);
  assert.equal(view.players[0].riichiStick, false);
  assert.equal(view.players.some((player) => player.riichiStick), false);
  assert.equal(state.result!.wins[0]!.from, 0);
});

test('pon beats an earlier chi response after JSON persistence, and kuikae is rejected', () => {
  let state = fixture('standard', 'm147p258s369z1234m3');
  putHand(state, 1, 'm124p258s369z1234');
  putHand(state, 2, 'm333p147s258z1234');
  state = discard(state);
  const chi = fourView(state, 1).actions.calls.find((c) => c.type === 'chi')!;
  const pon = fourView(state, 2).actions.calls.find((c) => c.type === 'pon')!;
  assert.ok(chi);
  assert.ok(pon);
  state = actFour(restored(state), 1, { type: 'call', option: chi.id }, NOW + 2);
  assert.equal(state.phase, 'response');
  assert.equal(
    fourView(state, 1).actions.calls.length,
    0,
    'an accepted response cannot be changed',
  );
  state = actFour(restored(state), 2, { type: 'call', option: pon.id }, NOW + 3);
  assert.equal(state.phase, 'discard');
  assert.equal(fourView(state, 2).turn, 2);
  assert.equal(fourView(state, 2).players[2].melds[0]!.type, 'pon');
  assert.equal(fourView(state, 2).players[1].melds.length, 0);
  assert.equal(state.rivers[0][0]!.called, true);
  const forbidden = state.hands[2].findIndex((t) => t === 'm3');
  assert.ok(forbidden >= 0);
  assert.ok(!fourView(state, 2).actions.discardIndices.includes(forbidden));
  assert.throws(
    () => actFour(restored(state), 2, { type: 'discard', index: forbidden }, NOW + 4),
    GameError,
  );
});

test('ron takes priority over pon, while passing a ron creates temporary furiten until the next own discard', () => {
  let state = fixture('standard', 'm147p258s369z1234m3');
  putHand(state, 1, 'm12p123s123789z11');
  putHand(state, 2, 'm333p147s258z1234');
  state = discard(state);
  assert.equal(fourView(state, 1).actions.canRon, true);
  const pon = fourView(state, 2).actions.calls.find((c) => c.type === 'pon')!;
  state = actFour(state, 2, { type: 'call', option: pon.id }, NOW + 2);
  state = actFour(restored(state), 1, { type: 'ron' }, NOW + 3);
  assert.equal(state.result!.wins[0]!.seat, 1);
  assert.equal(state.result!.wins[0]!.from, 0);
  assert.equal(fourView(state, 1).players[2].melds.length, 0);

  state = fixture('standard', 'm147p258s369z1234z1');
  putHand(state, 1, 'm123p123s123789z1');
  state = discard(state);
  assert.equal(fourView(state, 1).actions.canRon, true);
  state = actFour(restored(state), 1, { type: 'pass' }, NOW + 2);
  assert.equal(state.phase, 'discard');
  assert.equal(fourView(state, 1).turn, 1);
  assert.equal(core(state)._neng_rong[1], false);
  const index = state.drawnIndices[1]!;
  state = actFour(restored(state), 1, { type: 'discard', index }, NOW + 3);
  assert.equal(core(state)._neng_rong[1], true);
});

test('a player cannot ron their own discarded wait, and an open hand without yaku cannot ron', () => {
  let state = fixture('standard', CHANTA, 1);
  state = discard(state, 1);
  assert.equal(
    core(state)._neng_rong[1],
    false,
    'discarding the winning tile creates permanent river furiten',
  );
  assert.equal(fourView(state, 2).turn, 2);
  putHand(state, 2, 'm147p258s369z1234z1');
  state = discard(state, 2);
  assert.equal(fourView(state, 1).actions.canRon, false);

  state = fixture('standard', 'm147p258s369z1234z2');
  putHand(state, 1, 'm456p123s789z2,m123-');
  state = discard(state);
  assert.equal(fourView(state, 1).actions.canRon, false);
  assert.ok(!state.pending.includes(1) || state.phase === 'discard');
});

test('ankan consumes a replacement tile, opens the next dora indicator, and survives restoration', () => {
  let state = fixture('standard', 'm1111p123s123z1112');
  const kan = fourView(state, 0).actions.kans.find((k) => k.type === 'ankan')!;
  assert.ok(kan);
  const remaining = fourView(state, 0).remaining;
  const wallBefore = core(state)._model.shan._slots as number[];
  state = actFour(restored(state), 0, { type: 'kan', option: kan.id }, NOW + 1);
  const view = fourView(restored(state), 0);
  assert.equal(view.phase, 'discard');
  assert.equal(view.turn, 0);
  assert.equal(view.remaining, remaining - 1);
  assert.equal(view.doraIndicators.length, 2);
  assert.equal(view.players[0].melds[0]!.type, 'ankan');
  assert.equal(core(state)._model.shan._slots.includes(wallBefore[0]), false);
  assert.equal(state.replay[0]!.events.at(-1)!.position!.doraIndicators.length, 2);
  state = actFour(restored(state), 0, { type: 'discard', index: state.drawnIndices[0]! }, NOW + 2);
  assert.equal(state.rivers[0].length, 1);
});

test('kokushi can rob a concealed kan, while other complete shapes cannot', () => {
  let state = fixture('standard', 'm1111p123s123z1112');
  putHand(state, 1, 'm19p19s19z1234567');
  // Thirteen-sided kokushi includes m1, so use a single m1 wait instead.
  putHand(state, 1, 'm9p19s19z11234567');
  const kan = fourView(state, 0).actions.kans.find((k) => k.type === 'ankan')!;
  state = actFour(restored(state), 0, { type: 'kan', option: kan.id }, NOW + 1);
  assert.equal(state.phase, 'response');
  assert.equal(fourView(state, 1).actions.canRon, true);
  assert.equal(
    fourView(state, 1).doraIndicators.length,
    1,
    'an incomplete kan reveals no extra dora',
  );
  state = actFour(restored(state), 1, { type: 'ron' }, NOW + 2);
  assert.equal(state.result!.wins[0]!.yakuman, 1);
  assert.ok(state.result!.wins[0]!.yaku.some((y) => y.name === '国士無双'));
  assert.equal(state.result!.wins[0]!.from, 0);

  state = fixture('standard', 'm1111p123s123z1112');
  putHand(state, 1, 'm23p123s123789z11');
  const ordinaryKan = fourView(state, 0).actions.kans.find((k) => k.type === 'ankan')!;
  state = actFour(restored(state), 0, { type: 'kan', option: ordinaryKan.id }, NOW + 1);
  assert.equal(state.phase, 'discard');
  assert.equal(fourView(state, 1).actions.canRon, false);
  assert.equal(fourView(state, 0).doraIndicators.length, 2);
});

const goals: [ChallengeGoal, string][] = [
  ['sanankou', 'm111p222s333m456z11'],
  ['ittsuu', 'm123456789p123z11'],
  ['sanshoku', CHANTA],
  ['chiitoitsu', 'm1122p3344s5566z11'],
  ['chanta', CHANTA],
];
for (const [goal, hand] of goals)
  test(`challenge credits actual ${goal} yaku and ends when its team clears the fifth goal`, () => {
    let state = fixture('challenge', hand);
    state.challenge[0] = CHALLENGE_GOALS.filter((g) => g !== goal);
    assert.equal(fourView(state, 0).actions.canTsumo, true);
    state = actFour(restored(state), 0, { type: 'tsumo' }, NOW + 1);
    assert.equal(state.phase, 'matchEnd');
    assert.equal(state.challenge[0].length, 5);
    assert.equal(state.matchResult!.reason, 'challenge');
    assert.equal(state.matchResult!.winningTeam, 0);
    assert.deepEqual(state.matchResult!.winners, [0, 1]);
  });

test('teammates share progress across real consecutive wins, and a single win can clear two distinct goals', () => {
  let state = createFourMatch('challenge', names, {}, NOW);
  const wins: [FourSeat, string, number][] = [
    [0, 'm111p222s333m456z11', 1],
    [1, 'm1122p3344s5566z11', 2],
    [0, 'm123456789p123z11', 3],
    [1, CHANTA, 5],
  ];
  for (const [winner, hand, goalCount] of wins) {
    const wind = core(state)._model.player_id.indexOf(winner) as FourSeat;
    state = fixture('challenge', hand, wind, state);
    state = actFour(restored(state), winner, { type: 'tsumo' }, NOW + 1);
    assert.equal(state.challenge[0].length, goalCount);
    assert.deepEqual(state.challenge[1], []);
    if (goalCount < 5) {
      const nextDealer = fourView(state, winner).nextDealer;
      state = actFour(restored(state), nextDealer, { type: 'next' }, NOW + 2);
    }
  }
  assert.equal(state.phase, 'matchEnd');
  assert.equal(state.matchResult!.winningTeam, 0);
  assert.deepEqual(new Set(state.challenge[0]), new Set(CHALLENGE_GOALS));
});

test('challenge rotates the dealer even after a dealer win and stays in east beyond a full rotation', () => {
  let state = createFourMatch('challenge', names, {}, NOW);
  for (let round = 0; round < 6; round++) {
    state = fixture('challenge', TANYAO, 0, state);
    const dealer = fourView(state, 0).dealer;
    state = actFour(restored(state), dealer, { type: 'tsumo' }, NOW + round * 10 + 1);
    assert.equal(state.phase, 'roundEnd');
    assert.equal(
      state.challenge.flat().length,
      0,
      'unrelated winning yaku does not advance the checklist',
    );
    const view = fourView(state, dealer);
    assert.equal(view.roundWind, '東');
    assert.equal(view.nextDealer, (dealer + 1) % 4);
    state = actFour(restored(state), view.nextDealer, { type: 'next' }, NOW + round * 10 + 2);
    assert.equal(fourView(state, view.nextDealer).roundWind, '東');
    assert.equal(fourView(state, view.nextDealer).dealer, view.nextDealer);
  }
  assert.equal(state.round, 7);
});

test('team scheduled result compares both team members, rather than the individual leader', () => {
  let state = fixture('team');
  const model = core(state)._model;
  model.zhuangfeng = 1;
  model.jushu = 3;
  model.player_id = [3, 0, 1, 2];
  model.defen = [30000, 30000, 39000, 1000];
  state = fixture('team', 'm234p345s23455,m456-', 2, state);
  const round = state.replay[0]!;
  round.wind = '南';
  round.handNumber = 4;
  round.dealer = 3;
  state = actFour(restored(state), 1, { type: 'tsumo' }, NOW + 1);
  assert.equal(state.phase, 'matchEnd');
  assert.equal(state.matchResult!.reason, 'scheduled');
  assert.equal(state.matchResult!.winningTeam, 0);
  assert.deepEqual(state.matchResult!.winners, [0, 1]);
  assert.equal(state.matchResult!.ranks[2], 1, 'the individual leader belongs to the losing team');
  assert.equal(
    fourView(state, 0).players.reduce((sum, p) => sum + p.score, 0),
    100000,
  );
});

test('bankruptcy ends a team match immediately and defeats the bankrupted player’s whole team', () => {
  let state = fixture('team', CHANTA, 2);
  core(state)._model.defen = [100, 24900, 25000, 50000];
  state.replay[0]!.events[0]!.data.defen = [...core(state)._model.defen];
  state = actFour(restored(state), 2, { type: 'tsumo' }, NOW + 1);
  assert.equal(state.phase, 'matchEnd');
  assert.equal(state.matchResult!.reason, 'bankrupt');
  assert.ok(fourView(state, 0).players[0].score < 0);
  assert.equal(state.matchResult!.winningTeam, 1);
  assert.deepEqual(state.matchResult!.winners, [2, 3]);
  assert.equal(fourView(state, 0).actions.canNext, false);
});

test('a last-hand team dealer win continues even if that dealer is the individual leader', () => {
  let state = fixture('team');
  const model = core(state)._model;
  model.zhuangfeng = 1;
  model.jushu = 3;
  model.player_id = [3, 0, 1, 2];
  model.defen = [20000, 20000, 20000, 40000];
  state = fixture('team', CHANTA, 0, state);
  state = actFour(restored(state), 3, { type: 'tsumo' }, NOW + 1);
  assert.equal(state.phase, 'roundEnd');
  assert.equal(fourView(state, 3).nextDealer, 3);
  assert.equal(state.matchResult, null);
});

test('east-only standard play ends after east four without extending to reach 30000 points', () => {
  let state = fixture('standard');
  state.config.roundLength = 'east';
  core(state)._rule['場数'] = 1;
  core(state)._max_jushu = 3;
  const model = core(state)._model;
  model.jushu = 3;
  model.player_id = [3, 0, 1, 2];
  state = fixture('standard', TANYAO, 1, state);
  state = actFour(restored(state), 0, { type: 'tsumo' }, NOW + 1);
  assert.equal(state.phase, 'matchEnd');
  assert.equal(state.matchResult!.reason, 'scheduled');
  assert.ok(fourView(state, 0).players.every((p) => p.score < 30000));
});

test('a recorded ron survives the response timeout while unresponsive call opportunities are passed', () => {
  let state = fixture('standard', 'm147p258s369z1234m3');
  putHand(state, 1, 'm12p123s123789z11');
  putHand(state, 2, 'm333p147s258z1234');
  state = discard(state);
  state = actFour(restored(state), 1, { type: 'ron' }, NOW + 2);
  assert.equal(state.phase, 'response');
  state = advanceFourTimeout(restored(state), state.deadline!);
  assert.equal(state.phase, 'roundEnd');
  assert.equal(state.result!.wins[0]!.seat, 1);
  assert.equal(fourView(state, 2).players[2].melds.length, 0);
});
