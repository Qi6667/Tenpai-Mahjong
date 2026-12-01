import assert from 'node:assert/strict';
import test from 'node:test';
import Majiang from '@kobalab/majiang-core';
import { act, createMatch, publicView } from '../src/game/engine';
import type { GameState, Meld, Seat } from '../src/game/types';
import { createFourMatch, fourView } from '../src/game/four/engine';
import type { FourSeat } from '../src/game/four/types';
import {
  fourMeldSource,
  layoutMeld,
  type DisplayMeld,
  type MeldColumn,
  type MeldSource,
} from '../src/client/meld-layout';

const NOW = 1_800_000_000_000;
const tiles = (notation: string) => [...notation.matchAll(/([mpsz])(\d+)/g)]
  .flatMap(([, suit, digits]) => [...digits!].map((digit) => suit! + digit));
const marker = { left: '-', opposite: '=', right: '+' } as const;
const sources: MeldSource[] = ['left', 'opposite', 'right'];
const claimed = (columns: MeldColumn[]) => columns.filter((column) => column.called);
const physicalTiles = (columns: MeldColumn[]) => columns.flatMap((column) =>
  column.addedTile ? [column.tile, column.addedTile] : [column.tile]);

/** Use adapter output with deliberately different session IDs, physical seats and winds. */
function fourMeld(notation: string) {
  const state = createFourMatch('standard', ['甲', '乙', '丙', '丁'], {}, NOW);
  state.seatOrder = [2, 0, 3, 1];
  const model = (state.core as any)._model;
  model.player_id = [1, 2, 3, 0];
  const seat: FourSeat = 0;
  const wind = model.player_id.indexOf(state.seatOrder.indexOf(seat));
  model.shoupai[wind]._fulou = [notation];
  const view = fourView(state, seat, true);
  const owner = view.players[seat];
  return { meld: owner.melds[0]!, owner, players: view.players };
}

function duelBeforeDiscard(caller: Seat): GameState {
  const state = createMatch(['甲', '乙'], 30, NOW);
  const source = (1 - caller) as Seat;
  state.phase = 'race';
  state.turn = source;
  state.firstCycle = false;
  state.players[source].hand = [...tiles('m147p258s369z1234'), 'p8'];
  state.players[source].drawnIndex = 13;
  state.players[caller].hand = tiles('m123p79s123z11223');
  state.players[caller].drawnIndex = null;
  return state;
}

for (const caller of [0, 1] as Seat[]) {
  test(`duel player ${caller} really claims eight circles and displays that tile in the middle`, () => {
    const source = (1 - caller) as Seat;
    let state = act(duelBeforeDiscard(caller), source, { type: 'discard', index: 13 }, NOW + 1);
    const choice = publicView(state, caller).actions.calls.find((option) =>
      option.type === 'chi' && option.notation === 'p78-9');
    assert.ok(choice, 'seven and nine circles can eat the actual eight-circle discard');
    state = act(state, caller, { type: 'call', option: choice.id }, NOW + 2);
    const meld = state.players[caller].melds[0]!;
    assert.equal(state.players[source].river.at(-1)!.tile, 'p8');
    assert.equal(state.players[source].river.at(-1)!.called, true);
    assert.equal(meld.calledTile, 'p8');
    assert.equal(meld.from, source);
    const before = structuredClone(meld);
    const columns = layoutMeld(meld, 'opposite');
    assert.deepEqual(columns.map((column) => column.tile), ['p7', 'p8', 'p9']);
    assert.deepEqual(columns.map((column) => column.called), [false, true, false]);
    assert.deepEqual(meld, before, 'display must not reorder the stored sequence');
  });
}

for (const [notation, calledTile, expected] of [
  ['p7-89', 'p7', ['p7', 'p8', 'p9']],
  ['p78-9', 'p8', ['p8', 'p7', 'p9']],
  ['p789-', 'p9', ['p9', 'p7', 'p8']],
  ['p340-', 'p0', ['p0', 'p3', 'p4']],
] as const) {
  test(`four-player chi ${notation} turns the actual claimed tile at the upper-player side`, () => {
    assert.equal(Majiang.Shoupai.fromString('m123p123s123z1,' + notation).toString().split(',')[1], notation);
    const { meld, owner, players } = fourMeld(notation);
    const source = fourMeldSource(meld, owner, players);
    assert.equal(source, 'left');
    assert.equal(meld.calledTile, calledTile);
    const columns = layoutMeld(meld, source);
    assert.deepEqual(columns.map((column) => column.tile), expected);
    assert.deepEqual(columns.map((column) => column.called), [true, false, false]);
  });
}

for (const source of sources) {
  test(`four-player ${source} pon uses physical seating rather than stable session IDs`, () => {
    const { meld, owner, players } = fourMeld('p555' + marker[source]);
    assert.equal(owner.seat, 0);
    assert.equal(owner.seatIndex, 1);
    assert.notEqual(meld.from, null);
    assert.equal(fourMeldSource(meld, owner, players), source);
    const columns = layoutMeld(meld, source);
    assert.equal(columns.findIndex((column) => column.called),
      source === 'left' ? 0 : source === 'opposite' ? 1 : 2);
    assert.equal(claimed(columns).length, 1);
    assert.equal(columns.length, 3);
    assert.equal(fourMeldSource(meld, owner, []), source, 'old replay notation retains the relative source');
  });

  test(`four-player ${source} open kan retains all four tiles and places the claimed red five correctly`, () => {
    const { meld, owner, players } = fourMeld('p5550' + marker[source]);
    assert.equal(meld.type, 'kan');
    assert.equal(meld.calledTile, 'p0');
    const actualSource = fourMeldSource(meld, owner, players);
    assert.equal(actualSource, source);
    const columns = layoutMeld(meld, actualSource);
    assert.equal(columns.length, 4);
    assert.equal(columns.findIndex((column) => column.called),
      source === 'left' ? 0 : source === 'opposite' ? 1 : 3);
    assert.deepEqual(claimed(columns).map((column) => column.tile), ['p0']);
    assert.deepEqual(physicalTiles(columns).sort(), ['p0', 'p5', 'p5', 'p5']);
    assert(columns.every((column) => !column.back && !column.addedTile));
  });

  for (const [prefix, calledTile] of [['p550', 'p0'], ['p505', 'p5']] as const) {
    test(`${source} pon distinguishes a claimed red five from a red five already in hand (${prefix})`, () => {
      const { meld, owner, players } = fourMeld(prefix + marker[source]);
      const columns = layoutMeld(meld, fourMeldSource(meld, owner, players));
      assert.deepEqual(claimed(columns).map((column) => column.tile), [calledTile]);
      assert.deepEqual(physicalTiles(columns).sort(), ['p0', 'p5', 'p5']);
      assert.equal(claimed(columns).length, 1);
    });
  }
}

for (const [originalPon, drawn, calledTile] of [
  ['p555=', 'p0', 'p5'],
  ['p550=', 'p5', 'p0'],
] as const) {
  test(`actual duel added kan keeps the old claimed tile and stacks the new ${drawn}`, () => {
    const state = createMatch(['甲', '乙'], 30, NOW);
    state.phase = 'race';
    state.turn = 0;
    state.firstCycle = false;
    state.players[0].hand = tiles('m123' + drawn + 's123z1122');
    state.players[0].drawnIndex = 3;
    state.players[0].melds = [{
      type: 'pon', tiles: [...originalPon.matchAll(/\d/g)].map((match) => 'p' + match[0]),
      calledTile, from: 1, notation: originalPon,
    }];
    const choice = publicView(state, 0).actions.kans.find((option) =>
      option.type === 'kakan' && option.notation === originalPon + drawn[1]);
    assert.ok(choice);
    const next = act(state, 0, { type: 'kan', option: choice.id }, NOW + 1);
    const meld = next.players[0].melds[0]!;
    assert.equal(meld.type, 'kan', 'legacy duel protocol intentionally stores added kan as kan');
    assert.equal(meld.calledTile, calledTile);
    assert.equal(meld.from, 1);
    const columns = layoutMeld(meld, 'opposite');
    assert.equal(columns.length, 3, 'the added tile belongs to the old sideways slot, not a fourth slot');
    assert.deepEqual(columns[1], { tile: calledTile, called: true, back: false, addedTile: drawn });
    assert.equal(claimed(columns).length, 1);
    assert.deepEqual(physicalTiles(columns).sort(), ['p0', 'p5', 'p5', 'p5']);
  });
}

for (const source of sources) {
  for (const [prefix, addedTile, calledTile] of [
    ['p555', 'p0', 'p5'], ['p550', 'p5', 'p0'], ['p505', 'p5', 'p5'],
  ] as const) {
    test(`four-player ${source} added kan stacks ${addedTile} and retains the original ${calledTile} claim (${prefix})`, () => {
      const { meld, owner, players } = fourMeld(prefix + marker[source] + addedTile[1]);
      assert.equal(meld.type, 'kakan');
      const before = structuredClone(meld);
      const columns = layoutMeld(meld, fourMeldSource(meld, owner, players));
      assert.equal(columns.length, 3);
      const at = source === 'left' ? 0 : source === 'opposite' ? 1 : 2;
      assert.equal(columns.findIndex((column) => column.called), at);
      assert.deepEqual(columns[at], { tile: calledTile, called: true, back: false, addedTile });
      assert.equal(columns.filter((column) => column.addedTile).length, 1);
      assert.deepEqual(physicalTiles(columns).sort(), [...meld.tiles].sort());
      assert.deepEqual(meld, before);
    });
  }
}

test('concealed kan has two outside backs, no claimed tile and no claimed source', () => {
  const meld: DisplayMeld = {
    type: 'ankan', tiles: ['p5', 'p5', 'p5', 'p0'], calledTile: null, from: null, notation: 'p5550',
  };
  const columns = layoutMeld(meld, null);
  assert.deepEqual(columns.map((column) => column.back), [true, false, false, true]);
  assert.equal(claimed(columns).length, 0);
  assert.equal(fourMeldSource(meld, { seatIndex: 0 }, []), null);
  assert.deepEqual(physicalTiles(columns), meld.tiles);
});

test('display does not mutate frozen melds or infer a false claimed tile when metadata is missing', () => {
  const meld: DisplayMeld = Object.freeze({
    type: 'chi', tiles: Object.freeze(['p7', 'p8', 'p9']), calledTile: 'p8', from: 1, notation: 'p78-9',
  });
  assert.deepEqual(layoutMeld(meld, 'left').map((column) => column.tile), ['p8', 'p7', 'p9']);
  assert.deepEqual(meld.tiles, ['p7', 'p8', 'p9']);
  const old = { ...meld, calledTile: null };
  assert.deepEqual(claimed(layoutMeld(old, 'opposite')).map((column) => column.tile), ['p8']);
  const unknown: Meld = { type: 'pon', tiles: ['p5', 'p5', 'p5'], calledTile: null, from: null, notation: '' };
  assert.equal(claimed(layoutMeld(unknown, null)).length, 0);
});
