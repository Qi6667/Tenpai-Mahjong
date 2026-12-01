import type { DiscardTimeoutSeconds, GameAction, GameView, Seat } from '../game/types';

export interface RoomPlayer {
  seat: Seat;
  name: string;
  connected: boolean;
}
export interface RoomInfo {
  players: RoomPlayer[];
  revision: number;
  status: string;
  durationMinutes: number;
  targetScore: number;
  discardTimeoutSeconds: DiscardTimeoutSeconds;
  redFives: boolean;
  hostSeat: Seat;
  seat: Seat;
  forfeit?: { winner: Seat | null; loser: Seat } | null;
}
export interface Snapshot {
  room: RoomInfo;
  game: GameView | null;
}
export interface LobbyInfo {
  players: RoomPlayer[];
  occupied: number;
  capacity: number;
  durationMinutes: number;
  targetScore: number;
  discardTimeoutSeconds: DiscardTimeoutSeconds;
  redFives: boolean;
  status: string;
  revision: number;
}
export type RoomAction =
  | GameAction
  | {
      type: 'configure';
      durationMinutes?: number;
      targetScore?: number;
      redFives?: boolean;
      discardTimeoutSeconds?: number;
    }
  | { type: 'start' }
  | { type: 'rematch' }
  | { type: 'reset' };
