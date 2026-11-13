import type { GameAction, GameView, Seat } from '../game/types';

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
  redFives: boolean;
  hostSeat: Seat;
  seat: Seat;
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
  redFives: boolean;
  status: string;
  revision: number;
}
export type RoomAction =
  | GameAction
  | { type: 'configure'; durationMinutes?: number; redFives?: boolean }
  | { type: 'start' }
  | { type: 'reset' };
