import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, act, publicView } from '../src/game/engine';
import {
  discardMotionHand,
  newDiscardMotions,
  opponentHandAdvanced,
  postDiscardHand,
  previewDiscard,
  OPPONENT_DISCARD_FLIGHT_MS,
  OPPONENT_HAND_HOLD_MS,
} from '../src/client/table-motion';

test('immediate discard preview matches the committed hand and river without mutating the snapshot', () => {
  const state = createMatch(['甲', '乙'], 30);
  const before = publicView(state, state.turn).players[state.turn];
  for (const index of [0, 6, 13]) {
    const preview = previewDiscard(before, index);
    const committed = act(state, state.turn, { type: 'discard', index });
    const after = publicView(committed, state.turn).players[state.turn];
    assert.deepEqual(preview.hand, after.hand);
    assert.deepEqual(preview.river, after.river);
    assert.equal(preview.drawnIndex, null);
    assert.equal(before.hand!.length, 14);
    assert.equal(before.river.length, 0);
  }
});

test('opponent discard uses its actual original slot while the new tile stays separate', () => {
  const state = createMatch(['甲', '乙'], 30);
  const seat = state.turn;
  const viewer = (1 - seat) as 0 | 1;
  const before = publicView(state, viewer).players[seat];
  for (const index of [0, 6, 13]) {
    const after = publicView(act(state, seat, { type: 'discard', index }), viewer).players[seat];
    const motion = discardMotionHand(before, after, after.river.at(-1)!);
    assert.equal(motion.sourceIndex, index);
    assert.equal(motion.player.drawnIndex, 13);
    assert.equal(motion.player.hand, null);
  }
});

test('a skipped draw snapshot still animates the rightmost new tile without exposing it', () => {
  const state = createMatch(['甲', '乙'], 30);
  const before = publicView(state, (1 - state.turn) as 0 | 1).players[state.turn];
  const after = { ...before, concealedCount: 13, drawnIndex: null };
  const missedDraw = { ...before, concealedCount: 13, drawnIndex: null };
  const motion = discardMotionHand(missedDraw, after, {
    tile: 'p5',
    tsumogiri: true,
    fromIndex: 13,
    riichi: false,
    called: false,
  });
  assert.equal(motion.sourceIndex, 13);
  assert.equal(motion.player.concealedCount, 14);
  assert.equal(motion.player.drawnIndex, 13);
  assert.equal(motion.player.hand, null);
});

test('advance snapshots with fourteen tiles before and after never reconstruct fifteen', () => {
  const state = createMatch(['甲', '乙'], 30);
  const before = publicView(state, (1 - state.turn) as 0 | 1).players[state.turn];
  const discarded = {
    tile: 'p5',
    tsumogiri: true,
    fromIndex: 13,
    riichi: false,
    called: false,
  };
  const after = { ...before, river: [...before.river, discarded] };
  const motion = discardMotionHand(before, after, discarded);
  assert.equal(motion.player.concealedCount, 14);
  assert.equal(motion.player.drawnIndex, 13);
  assert.equal(motion.sourceIndex, 13);

  const legacy = { ...discarded, fromIndex: undefined };
  const missedDraw = { ...before, concealedCount: 13, drawnIndex: null };
  const legacyMotion = discardMotionHand(missedDraw, after, legacy);
  assert.equal(legacyMotion.player.concealedCount, 14);
  assert.equal(legacyMotion.sourceIndex, 13);
  assert.equal(legacyMotion.player.drawnIndex, 13);
});

test('one poll queues every new discard in river order and does not replay old arrivals', () => {
  const state = createMatch(['甲', '乙'], 30);
  const before = publicView(state, (1 - state.turn) as 0 | 1).players[state.turn];
  const after = {
    ...before,
    river: [
      { tile: 'm9', tsumogiri: true, fromIndex: 13, riichi: false, called: false },
      { tile: 'back', hidden: true, tsumogiri: true, fromIndex: 13, riichi: false, called: false },
      { tile: 'p4', tsumogiri: false, fromIndex: 6, riichi: false, called: false },
    ],
  };
  const motions = newDiscardMotions(before, after);
  assert.deepEqual(
    motions.map(({ riverIndex, sourceIndex, tile, hidden }) => ({
      riverIndex,
      sourceIndex,
      tile,
      hidden,
    })),
    [
      { riverIndex: 0, sourceIndex: 13, tile: 'm9', hidden: false },
      { riverIndex: 1, sourceIndex: 13, tile: 'back', hidden: true },
      { riverIndex: 2, sourceIndex: 6, tile: 'p4', hidden: false },
    ],
  );
  assert.equal(
    motions.every((motion) => motion.player.concealedCount === 14),
    true,
  );
  assert.equal(
    motions.every((motion) => motion.player.hand === null),
    true,
  );
  assert.deepEqual(newDiscardMotions(after, after), []);
  const next = {
    ...after,
    river: [
      ...after.river,
      { tile: 'z1', tsumogiri: true, fromIndex: 13, riichi: false, called: false },
    ],
  };
  assert.deepEqual(
    newDiscardMotions(after, next).map((motion) => motion.riverIndex),
    [3],
  );
});

test('a skipped chi and discard reconstruct eleven tiles without inventing a separate draw', () => {
  const state = createMatch(['甲', '乙'], 30);
  const before = { ...publicView(state, 1).players[0], concealedCount: 13, drawnIndex: null };
  const after = {
    ...before,
    concealedCount: 10,
    melds: [
      {
        type: 'chi' as const,
        tiles: ['m1', 'm2', 'm3'],
        from: 1 as const,
        calledTile: 'm1',
        notation: 'm1-23',
      },
    ],
  };
  const discard = { tile: 'p4', tsumogiri: false, fromIndex: 6, riichi: false, called: false };
  const motion = discardMotionHand(before, after, discard);
  assert.equal(motion.player.concealedCount, 11);
  assert.equal(motion.player.drawnIndex, null);
  assert.equal(motion.sourceIndex, 6);

  const observedCall = { ...after, concealedCount: 11 };
  assert.equal(discardMotionHand(observedCall, after, discard).player.drawnIndex, null);
});

test('a landed hand discard retains its empty original slot and separate draw for observation', () => {
  const state = createMatch(['甲', '乙'], 30);
  const seat = state.turn;
  const viewer = (1 - seat) as 0 | 1;
  const before = publicView(state, viewer).players[seat];
  const after = publicView(act(state, seat, { type: 'discard', index: 6 }), viewer).players[seat];
  const motion = newDiscardMotions(before, after)[0]!;
  const original = structuredClone(motion);
  const hold = postDiscardHand(motion)!;
  assert.equal(hold.vacantIndex, 6);
  assert.equal(hold.player.drawnIndex, 13);
  assert.equal(hold.player.concealedCount - 1, after.concealedCount);
  assert.equal(hold.player.hand, null);
  assert.deepEqual(motion, original);
  assert.equal(OPPONENT_DISCARD_FLIGHT_MS, 190);
  assert.equal(OPPONENT_HAND_HOLD_MS, 900);
});

test('draw discards close immediately and a call discard never invents a separated draw', () => {
  const state = createMatch(['甲', '乙'], 30);
  const seat = state.turn;
  const viewer = (1 - seat) as 0 | 1;
  const before = publicView(state, viewer).players[seat];
  const after = publicView(act(state, seat, { type: 'discard', index: 13 }), viewer).players[seat];
  const motion = newDiscardMotions(before, after)[0]!;
  assert.equal(postDiscardHand(motion), null);

  const callDiscard = { ...after.river[0]!, tsumogiri: false, fromIndex: 6 };
  const callBefore = { ...before, drawnIndex: null, concealedCount: 11 };
  const callAfter = {
    ...after,
    concealedCount: 10,
    river: [callDiscard],
  };
  assert.equal(postDiscardHand(newDiscardMotions(callBefore, callAfter)[0]!), null);
});

test('a skipped draw still retains only anonymous hand positions after landing', () => {
  const state = createMatch(['甲', '乙'], 30);
  const seat = state.turn;
  const viewer = (1 - seat) as 0 | 1;
  const before = publicView(state, viewer).players[seat];
  const after = publicView(act(state, seat, { type: 'discard', index: 2 }), viewer).players[seat];
  const missedDraw = { ...before, concealedCount: 13, drawnIndex: null, draws: before.draws - 1 };
  const motion = newDiscardMotions(missedDraw, after)[0]!;
  const hold = postDiscardHand(motion)!;
  assert.equal(hold.player.drawnIndex, 13);
  assert.equal(hold.vacantIndex, 2);
  assert.equal(hold.player.hand, null);
  // Even an accidentally supplied face-up snapshot cannot expose retained values.
  assert.equal(
    postDiscardHand({ ...motion, player: { ...motion.player, hand: ['z1'] } })!.player.hand,
    null,
  );
});

test('unchanged polls preserve observation while subsequent hand actions supersede it', () => {
  const state = createMatch(['甲', '乙'], 30);
  const seat = state.turn;
  const viewer = (1 - seat) as 0 | 1;
  const before = publicView(state, viewer).players[seat];
  const after = publicView(act(state, seat, { type: 'discard', index: 6 }), viewer).players[seat];
  const motion = newDiscardMotions(before, after)[0]!;
  const samePoll = structuredClone(after);
  const scoresUpdated = { ...samePoll, score: samePoll.score + 1000 };
  assert.equal(opponentHandAdvanced(after, samePoll), false);
  assert.equal(opponentHandAdvanced(after, scoresUpdated), false);
  assert.ok(postDiscardHand(motion, scoresUpdated));

  const nextDraw = { ...after, draws: after.draws + 1, drawnIndex: 13, concealedCount: 14 };
  assert.equal(opponentHandAdvanced(after, nextDraw), true);
  assert.equal(postDiscardHand(motion, nextDraw), null);
  const nextDiscard = {
    ...after,
    river: [...after.river, { ...after.river[0]!, tsumogiri: true }],
  };
  assert.equal(opponentHandAdvanced(after, nextDiscard), true);
  assert.equal(postDiscardHand(motion, nextDiscard), null);
  const called = { ...after, river: [{ ...after.river[0]!, called: true }] };
  assert.equal(opponentHandAdvanced(after, called), true);
  assert.equal(postDiscardHand(motion, called), null);
  assert.deepEqual(newDiscardMotions(after, samePoll), []);
});
