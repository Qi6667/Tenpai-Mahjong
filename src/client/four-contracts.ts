import type {
  FourAction,
  FourConfig,
  FourMode,
  FourSeat,
  FourTeam,
  FourView,
} from '../game/four/types';
export type { FourReplayMatch } from '../game/four/types';

export interface FourRoomPlayer {
  seat: FourSeat;
  name: string;
  connected: boolean;
}
export interface FourForfeit {
  loser: FourSeat;
  losingTeam: FourTeam | null;
  winners: FourSeat[];
  winningTeam: FourTeam | null;
}
export interface FourRoomInfo extends FourConfig {
  mode: FourMode;
  players: FourRoomPlayer[];
  revision: number;
  status: 'waiting' | 'playing' | 'ended' | 'aborted';
  hostSeat: FourSeat;
  seat: FourSeat;
  forfeit: FourForfeit | null;
}
export interface FourSnapshot {
  room: FourRoomInfo;
  game: FourView | null;
}
export interface FourLobby extends FourConfig {
  mode: FourMode;
  players: FourRoomPlayer[];
  occupied: number;
  capacity: 4;
  revision: number;
  status: FourRoomInfo['status'];
  hostSeat: FourSeat;
}
export type FourRoomAction =
  | FourAction
  | { type: 'configure'; roundLength?: 'east' | 'south'; thinkingSeconds?: number }
  | { type: 'start' }
  | { type: 'rematch' }
  | { type: 'reset' };
