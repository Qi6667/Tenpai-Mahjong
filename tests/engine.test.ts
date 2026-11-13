import assert from 'node:assert/strict';
import test from 'node:test';
import {
  act,
  createMatch,
  GameError,
  normalizeTile,
  publicView,
  scoreHand,
  waitsFor,
} from '../src/game/engine';
import type { GameState, Player, Tile } from '../src/game/types';

const NOW = 1_800_000_000_000;
const tiles = (notation: string): Tile[] =>
  [...notation.matchAll(/([mpsz])(\d+)/g)].flatMap(([, suit, digits]) =>
    [...digits!].map((n) => suit! + n),
  );

function fixture(base = 'm123p123s123789z1', draw = 'z2'): GameState {
  const state = createMatch(['东家', '西家'], 30, NOW);
  state.firstCycle = false;
  state.dora = ['z7'];
  state.ura = ['z7'];
  state.players[0].hand = [...tiles(base), draw];
  state.players[0].drawnIndex = state.players[0].hand.length - 1;
  return state;
}

function declare(state = fixture(), riichi = false): GameState {
  return act(
    state,
    0,
    { type: 'discard', index: state.players[0].drawnIndex!, declare: riichi ? 'riichi' : 'tenpai' },
    NOW + 1,
  );
}

function attack(state = declare()): GameState {
  let next = act(state, 1, { type: 'guess', tile: 'm9' }, NOW + 2);
  next = act(next, 1, { type: 'guess', tile: 'p9' }, NOW + 3);
  return next;
}

test('dealing uses 136 tiles, one red per suit, and a separate 14-tile dead wall', () => {
  const state = createMatch(['A', 'B'], 30, NOW);
  assert.equal(state.players[0].hand.length, 14);
  assert.equal(state.players[1].hand.length, 13);
  assert.equal(state.deadWall.length, 14);
  assert.equal(state.wall.length, 95);
  const all = [...state.wall, ...state.deadWall, ...state.players.flatMap((p) => p.hand)];
  assert.equal(all.length, 136);
  for (const tile of new Set(all.map(normalizeTile))) {
    assert.equal(all.filter((t) => normalizeTile(t) === tile).length, 4);
  }
  for (const tile of ['m0', 'p0', 's0']) assert.equal(all.filter((t) => t === tile).length, 1);
  assert.equal(state.deadline, NOW + 30 * 60_000);
});

test('red-five setting preserves all 136 tiles and remains fixed across rounds', () => {
  for (const redFives of [true, false]) {
    let state = createMatch(['A', 'B'], 30, NOW, { redFives });
    const assertWall = (game: GameState) => {
      const all = [...game.wall, ...game.deadWall, ...game.players.flatMap((p) => p.hand)];
      assert.equal(all.length, 136);
      assert.equal(all.filter((t) => t[1] === '0').length, redFives ? 3 : 0);
      for (const tile of new Set(all.map(normalizeTile)))
        assert.equal(all.filter((t) => normalizeTile(t) === tile).length, 4);
      assert.equal(publicView(game, 0).redFives, redFives);
    };
    assertWall(state);
    state.phase = 'roundEnd';
    state.result = {
      reason: 'guess',
      message: '流局',
      winner: null,
      score: null,
      winningTile: null,
      waits: [],
    };
    state = act(state, 0, { type: 'next' }, NOW + 1);
    assertWall(state);
  }
  const legacy = fixture();
  delete legacy.redFives;
  assert.equal(publicView(legacy, 0).redFives, true);
});

test('ordinary fives have no red dora; enabled red five adds exactly one han', () => {
  const plain = fixture('m123p12355s45667', 's8');
  plain.redFives = false;
  const ordinary = scoreHand(plain, 0)!;
  assert.equal(
    ordinary.yaku.some((y) => y.name === '赤ドラ'),
    false,
  );
  const red = structuredClone(plain);
  red.redFives = true;
  red.players[0].hand[red.players[0].hand.indexOf('p5')] = 'p0';
  const withRed = scoreHand(red, 0)!;
  assert.equal(withRed.han, ordinary.han + 1);
  assert.equal(withRed.yaku.find((y) => y.name === '赤ドラ')!.han, 1);
});

test('views contain no opponent concealed tiles, wall, waits, or ura', () => {
  const state = declare();
  const view = publicView(state, 1);
  assert.equal(view.players[0].hand, null);
  assert.equal(view.players[0].drawnIndex, null);
  for (const key of ['wall', 'deadWall', 'frozenWaits', 'ura']) assert.equal(key in view, false);
  assert.equal(view.actions.canGuess, true);
  assert.equal(publicView(state, 0).actions.canGuess, false);
});

test('only legal non-furiten tenpai discards may declare; invalid actions are immutable', () => {
  const state = fixture();
  assert.deepEqual(waitsFor(state.players[0], state.players[0].hand.slice(0, -1)), ['z1']);
  const before = structuredClone(state);
  assert.throws(() => act(state, 1, { type: 'discard', index: 0 }, NOW), GameError);
  assert.throws(
    () => act(state, 0, { type: 'discard', index: 0, declare: 'riichi' }, NOW),
    GameError,
  );
  assert.deepEqual(state, before);
  const furiten = fixture();
  furiten.players[0].river.push({ tile: 'z1', tsumogiri: false, riichi: false, called: false });
  assert.throws(() => declare(furiten), /假听或振听/);
  const discardIntoFuriten = fixture('m123p123s123789z1', 'z1');
  assert.throws(() => declare(discardIntoFuriten), /假听或振听/);
});

test('dead waits are permitted, and red fives normalize to one guessable tile type', () => {
  const state = fixture('m123p123s123789p5', 'z2');
  state.players[1].river = Array.from({ length: 3 }, () => ({
    tile: 'p5',
    tsumogiri: false,
    riichi: false,
    called: false,
  }));
  state.wall = ['m9', 'p9', 's9'];
  const next = declare(state);
  assert.deepEqual(next.frozenWaits, ['p5']);
  const guessed = act(next, 1, { type: 'guess', tile: 'p0' }, NOW + 2);
  assert.equal(guessed.phase, 'roundEnd');
  assert.equal(guessed.guesses[0]!.tile, 'p5');
});

test('two guesses are sequential and a correct first guess immediately reveals hand without scoring', () => {
  const state = declare();
  assert.equal(state.phase, 'guess');
  const miss = act(state, 1, { type: 'guess', tile: 'm9' }, NOW + 2);
  assert.equal(miss.phase, 'guess');
  assert.equal(miss.guessesThisBatch, 1);
  assert.throws(() => act(miss, 0, { type: 'draw' }, NOW), /不能摸牌/);
  assert.throws(() => act(miss, 1, { type: 'guess', tile: 'm9' }, NOW), /已经猜过/);
  const hit = act(state, 1, { type: 'guess', tile: 'z1' }, NOW + 2);
  assert.equal(hit.result?.reason, 'guess');
  assert.equal(hit.result?.winner, null);
  assert.deepEqual(
    hit.players.map((p) => p.score),
    [0, 0],
  );
  assert.deepEqual(publicView(hit, 1).players[0].hand, state.players[0].hand);
  assert.equal(hit.dealer, 0);
});

test('five attack tiles are drawn individually, only the new tile may be discarded', () => {
  let state = attack();
  state.wall = ['m9', 'p9', 's9', 'z4', 'z6', 'm8', 'p8'];
  assert.equal(state.phase, 'attack');
  assert.equal(state.attackDrawsLeft, 5);
  const frozenHand = [...state.players[0].hand];
  for (let i = 0; i < 5; i++) {
    state = act(state, 0, { type: 'draw' }, NOW + 10 + i * 2);
    assert.equal(state.players[0].hand.length, 14);
    assert.deepEqual(publicView(state, 0).actions.discardIndices, [13]);
    assert.throws(() => act(state, 0, { type: 'discard', index: 0 }, NOW), /不能打/);
    state = act(state, 0, { type: 'discard', index: 13 }, NOW + 11 + i * 2);
    assert.deepEqual(state.players[0].hand, frozenHand);
  }
  assert.equal(state.phase, 'guess');
  assert.equal(state.guessBatch, 2);
  assert.equal(state.guessesThisBatch, 0);
  assert.equal(state.wall.length, 2);
});

test('advance combines only a safe discard and the next one visible draw, exactly five total', () => {
  let state = attack();
  state.wall = ['m9', 'p9', 's9', 'z4', 'z6', 'm8', 'p8'];
  const frozen = [...state.players[0].hand];
  const initialRiverSize = state.players[0].river.length;
  assert.throws(() => act(state, 0, { type: 'advance' }, NOW), /自动摸切/);
  state = act(state, 0, { type: 'draw' }, NOW + 1);
  for (let index = 0; index < 5; index++) {
    assert.equal(state.phase, 'attack');
    assert.equal(state.players[0].hand.length, 14);
    assert.deepEqual(state.players[0].hand.slice(0, -1), frozen);
    assert.equal(state.attackDrawsLeft, 4 - index);
    assert.throws(() => act(state, 1, { type: 'advance' }, NOW), /自动摸切/);
    state = act(state, 0, { type: 'advance' }, NOW + 2 + index);
  }
  assert.equal(state.phase, 'guess');
  assert.equal(state.wall.length, 2);
  assert.equal(state.players[0].river.length - initialRiverSize, 5);
  assert.deepEqual(state.players[0].hand, frozen);
});

test('advance cannot silently discard a winning tile or a tile allowing a legal kan', () => {
  let winning = attack();
  winning.wall = ['z1', 'm9'];
  winning = act(winning, 0, { type: 'draw' }, NOW + 1);
  assert.throws(() => act(winning, 0, { type: 'advance' }, NOW + 2), /自动摸切/);
  let kan = attack(declare(fixture('m111p123s123789z1', 'z2')));
  kan.wall = ['m1', 'p9'];
  kan = act(kan, 0, { type: 'draw' }, NOW + 1);
  assert.ok(publicView(kan, 0).actions.kans.length > 0);
  assert.throws(() => act(kan, 0, { type: 'advance' }, NOW + 2), /自动摸切/);
});

test('riichi uses separate point sticks and pot, no opponent score deduction on tsumo', () => {
  let state = attack(declare(fixture(), true));
  assert.equal(state.players[0].sticks, 9);
  assert.equal(state.riichiPot, 1);
  assert.deepEqual(
    state.players.map((p) => p.score),
    [0, 0],
  );
  state.wall = ['z1', 'm9'];
  state = act(state, 0, { type: 'draw' }, NOW + 10);
  assert.equal(publicView(state, 0).actions.canTsumo, true);
  const result = act(state, 0, { type: 'tsumo' }, NOW + 11);
  assert.equal(result.players[0].score, result.result!.score!.points + 1000);
  assert.equal(result.players[1].score, 0);
  assert.equal(result.riichiPot, 0);
  assert.equal(
    result.result!.score!.yaku.some((y) => y.name === '一発'),
    true,
  );
});

test('a low scoring winning tile may be passed without changing frozen hand', () => {
  let state = attack();
  state.wall = ['z1', 'm9'];
  state = act(state, 0, { type: 'draw' }, NOW + 4);
  assert.equal(publicView(state, 0).actions.canTsumo, true);
  state = act(state, 0, { type: 'discard', index: 13 }, NOW + 5);
  assert.equal(state.phase, 'attack');
  assert.deepEqual(state.frozenWaits, ['z1']);
  assert.equal(state.players[0].hand.length, 13);
  const passed = state.players[0].river.at(-1)!;
  assert.equal(passed.tile, 'z1', 'server retains the real winning tile');
  assert.equal(passed.hidden, true);
  assert.equal(publicView(state, 0).players[0].river.at(-1)!.tile, 'z1');
  assert.equal(publicView(state, 0).players[0].river.at(-1)!.hidden, false);
  const opponent = publicView(state, 1);
  assert.equal(opponent.players[0].river.at(-1)!.tile, 'back');
  assert.equal(opponent.players[0].river.at(-1)!.hidden, true);
  assert.equal(opponent.lastEvent.includes('z1'), false);
  state = act(state, 0, { type: 'draw' }, NOW + 6);
  state = act(state, 0, { type: 'discard', index: 13 }, NOW + 7);
  assert.equal(state.phase, 'roundEnd');
  const revealed = publicView(state, 1).players[0].river.at(-2)!;
  assert.equal(revealed.tile, 'z1', 'round end reveals the concealed winning discard');
  assert.equal(revealed.hidden, false);
});

test('normal four-player scoring totals: 20 fu 2 han nondealer tsumo = 1500', () => {
  const state = fixture('m123p12355s45667', 's8');
  state.players[1].hand = state.players[0].hand;
  state.players[1].drawnIndex = 13;
  state.turn = 1;
  const result = scoreHand(state, 1);
  assert.equal(result?.fu, 20);
  assert.equal(result?.han, 2);
  assert.equal(result?.points, 1500);
  assert.equal(
    result?.yaku.some((y) => y.name === '平和'),
    true,
  );
});

test('an open yakuless hand cannot tsumo, even when it has dora', () => {
  const state = fixture('p12355s45667', 's8');
  state.players[0].melds = [
    { type: 'chi', tiles: tiles('m123'), from: 1, calledTile: 'm1', notation: 'm1-23' },
  ];
  state.dora = ['p4'];
  assert.equal(scoreHand(state, 0), null);
  assert.equal(publicView(state, 0).actions.canTsumo, false);
  assert.throws(() => act(state, 0, { type: 'tsumo' }, NOW), /有效役种/);
});

test('only a nondealer win changes dealer; end time allows current round to finish', () => {
  const state = fixture();
  state.result = {
    reason: 'guess',
    message: '流局',
    winner: null,
    score: null,
    winningTile: null,
    waits: [],
  };
  state.phase = 'roundEnd';
  assert.equal(act(state, 1, { type: 'next' }, NOW + 20).dealer, 0);
  state.result.reason = 'tsumo';
  state.result.winner = 1;
  assert.equal(act(state, 1, { type: 'next' }, NOW + 20).dealer, 1);
  const ended = act(state, 0, { type: 'next' }, state.deadline);
  assert.equal(ended.phase, 'matchEnd');
  assert.equal(ended.round, state.round);
  let ongoing = attack();
  ongoing.wall = ['z1', 'm9'];
  ongoing = act(ongoing, 0, { type: 'draw' }, ongoing.deadline + 1);
  assert.equal(ongoing.phase, 'attack');
  ongoing = act(ongoing, 0, { type: 'tsumo' }, ongoing.deadline + 2);
  assert.equal(ongoing.phase, 'matchEnd');
  assert.equal(ongoing.result!.reason, 'tsumo');
});

test('eighteen race draws each without declaration end the hand', () => {
  let state = fixture();
  state.players[0].draws = 18;
  state.players[1].draws = 18;
  state = act(state, 0, { type: 'discard', index: 13 }, NOW);
  assert.equal(state.result?.reason, 'eighteen');
});

test('chi/pon have separate choices and correctly remove called river tile', () => {
  const state = fixture('m123p123s123789z1', 'p1');
  state.players[1].hand = tiles('m123p2344s678z222');
  state.players[1].drawnIndex = null;
  let next = act(state, 0, { type: 'discard', index: 13 }, NOW + 1);
  assert.equal(next.phase, 'response');
  const choices = publicView(next, 1).actions.calls;
  const chi = choices.find((c) => c.type === 'chi' && c.notation === 'p1-23');
  assert.ok(chi);
  next = act(next, 1, { type: 'call', option: chi.id }, NOW + 2);
  assert.equal(next.players[0].river[0]!.called, true);
  assert.equal(next.players[1].melds[0]!.type, 'chi');
  assert.equal(next.players[1].hand.length, 11);
  const legal = publicView(next, 1).actions.discardIndices;
  assert.equal(
    legal.some((i) => next.players[1].hand[i] === 'p4'),
    false,
    'suji kuikae forbidden',
  );
});

test('ankan reveals new dora, draws rinshan and keeps the live wall boundary', () => {
  const state = fixture('m111p123s123789z1', 'm1');
  const action = publicView(state, 0).actions.kans.find((c) => c.type === 'ankan');
  assert.ok(action);
  const live = state.wall.length;
  const replacement = state.deadWall[0];
  const next = act(state, 0, { type: 'kan', option: action.id }, NOW + 1);
  assert.equal(next.kanCount, 1);
  assert.equal(next.dora.length, 2);
  assert.equal(next.wall.length, live - 1);
  assert.equal(next.deadWall.length, 14);
  assert.equal(next.players[0].hand.length, 11);
  assert.equal(next.players[0].hand[next.players[0].drawnIndex!], replacement);
  assert.equal(next.players[0].draws, state.players[0].draws);
  assert.equal(next.rinshan, true);
});

test('attack ankan cannot change the wait set; concealed allowed kan preserves it', () => {
  let state = attack(declare(fixture('m111p123s123789z1', 'z2')));
  state.wall = ['m1', 'p9'];
  state = act(state, 0, { type: 'draw' }, NOW + 5);
  const legal = publicView(state, 0).actions.kans.find((c) => c.type === 'ankan');
  assert.ok(legal);
  const next = act(state, 0, { type: 'kan', option: legal.id }, NOW + 6);
  assert.deepEqual(next.frozenWaits, ['z1']);
  assert.deepEqual(waitsFor(next.players[0], next.players[0].hand.slice(0, -1)), ['z1']);
  assert.equal(next.attackDrawsLeft, 4, 'rinshan does not consume a second live draw of the batch');
});

test('four kans is the limit; a fully exhausted wall cannot draw beyond its end', () => {
  let state = attack();
  state.wall = [];
  state = act(state, 0, { type: 'draw' }, NOW + 6);
  assert.equal(state.result?.reason, 'exhaustive');
  assert.equal(state.players[0].hand.includes(undefined as unknown as string), false);
  const kan = fixture('m111p123s123789z1', 'm1');
  kan.kanCount = 4;
  assert.deepEqual(publicView(kan, 0).actions.kans, []);
});
