import type { Discard, PlayerView } from '../game/types';

export const OPPONENT_DISCARD_FLIGHT_MS = 190;
export const OPPONENT_HAND_HOLD_MS = 900;

/** Visual preview only. The server still validates and commits the move. */
export function previewDiscard(
  player: PlayerView,
  index: number,
  declare?: 'riichi' | 'tenpai',
  hidden = false,
): PlayerView {
  if (!player.hand || !player.hand[index]) return player;
  const hand = player.hand
    .filter((_, i) => i !== index)
    .sort((a, b) => {
      const order = (tile: string) => 'mpsz'.indexOf(tile[0]!) * 10 + (Number(tile[1]) || 5);
      return order(a) - order(b) || a.localeCompare(b);
    });
  return {
    ...player,
    hand,
    concealedCount: hand.length,
    drawnIndex: null,
    river: [
      ...player.river,
      {
        tile: player.hand[index]!,
        tsumogiri: index === player.drawnIndex,
        fromIndex: index,
        riichi: declare === 'riichi',
        called: false,
        ...(hidden ? { hidden: true } : {}),
      },
    ],
  };
}

/** Reconstruct the visible positions when polling skipped a short draw state. */
export function discardMotionHand(before: PlayerView, after: PlayerView, discard: Discard) {
  // An advance can already contain the next draw. Remove it before inferring
  // the size of the hand that produced this discard, rather than adding a 15th tile.
  const afterHeldCount = Math.max(0, after.concealedCount - (after.drawnIndex === null ? 0 : 1));
  const sourceIndex =
    discard.fromIndex ??
    (discard.tsumogiri
      ? (before.drawnIndex ?? afterHeldCount)
      : Math.max(0, Math.floor((before.concealedCount - 1) / 2)));
  const count = Math.max(afterHeldCount + 1, sourceIndex + 1);
  const calledWithoutDraw = before.melds.length !== after.melds.length && !discard.tsumogiri;
  const knownDraw =
    before.drawnIndex !== null && before.drawnIndex < count ? before.drawnIndex : null;
  const missedDraw = count > before.concealedCount || after.draws > before.draws;
  return {
    sourceIndex,
    player: {
      ...before,
      concealedCount: count,
      // A new draw is always displayed separately on the viewer's right.
      drawnIndex: discard.tsumogiri
        ? sourceIndex
        : calledWithoutDraw
          ? null
          : (knownDraw ?? (missedDraw ? count - 1 : null)),
    },
  };
}

export interface DiscardMotion {
  player: PlayerView;
  after: PlayerView;
  sourceIndex: number;
  riverIndex: number;
  tile: string;
  hidden: boolean;
  tsumogiri: boolean;
}

export interface PostDiscardHand {
  player: PlayerView;
  vacantIndex: number;
}

/** Ignore unchanged polls and score updates when preserving the discarded slot. */
export function opponentHandAdvanced(before: PlayerView, after: PlayerView): boolean {
  return (
    before.draws !== after.draws ||
    before.drawnIndex !== after.drawnIndex ||
    before.concealedCount !== after.concealedCount ||
    JSON.stringify(before.melds) !== JSON.stringify(after.melds) ||
    JSON.stringify(before.river) !== JSON.stringify(after.river) ||
    JSON.stringify(before.hand) !== JSON.stringify(after.hand)
  );
}

/**
 * After a hand discard, briefly retain the empty old slot and separate draw.
 * The empty slot is layout space, never an extra tile or a revealed tile value.
 */
export function postDiscardHand(
  motion: DiscardMotion,
  current = motion.after,
): PostDiscardHand | null {
  const { player, sourceIndex } = motion;
  if (
    motion.tsumogiri ||
    player.drawnIndex === null ||
    player.drawnIndex === sourceIndex ||
    sourceIndex < 0 ||
    sourceIndex >= player.concealedCount ||
    current.drawnIndex !== null ||
    current.concealedCount !== player.concealedCount - 1 ||
    current.river.length !== motion.riverIndex + 1 ||
    opponentHandAdvanced(motion.after, current)
  )
    return null;
  return { player: { ...player, hand: null }, vacantIndex: sourceIndex };
}

/** Every newly received discard must arrive in order, even after a slow poll. */
export function newDiscardMotions(before: PlayerView, after: PlayerView): DiscardMotion[] {
  return after.river.slice(before.river.length).map((discard, index) => ({
    ...discardMotionHand(before, after, discard),
    after,
    riverIndex: before.river.length + index,
    tile: discard.tile,
    hidden: !!discard.hidden || discard.tile === 'back',
    tsumogiri: discard.tsumogiri,
  }));
}
