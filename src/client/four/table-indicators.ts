import type { FourPlayerView } from '../../game/four/types';

export function relativeTableSide(player: Pick<FourPlayerView, 'seatIndex'>, observer: Pick<FourPlayerView, 'seatIndex'>) {
  return (player.seatIndex - observer.seatIndex + 4) % 4;
}

/** Old replays have no paid-stick flag; live views provide the exact deposit state. */
export function hasRiichiStick(player: Pick<FourPlayerView, 'riichi' | 'riichiStick'>, riichiPot: number) {
  return riichiPot > 0 && (player.riichiStick ?? player.riichi);
}
