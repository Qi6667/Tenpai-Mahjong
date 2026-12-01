import type { Discard, GameAction, Guess, Meld, Phase, Player, RoundResult, Seat, Tile } from './types';

export interface ReplayDeal {
  seat: Seat;
  tile: Tile;
  kind: 'deal' | 'draw';
  slot?: number;
}

export interface ReplayWallBreak {
  version: 1;
  diceTotal: number;
  /** East/South/West/North, relative to the current dealer. */
  side: 0 | 1 | 2 | 3;
  stacksFromRight: number;
  /** One-based stack containing the first tile dealt, from that wall owner's right. */
  startStack: number;
  /** Raw physical slot in wallOrder; each stack stores its top tile then bottom tile. */
  startSlot: number;
  /** First 122 slots clockwise from the break, then 14 dead-wall slots nearest the break first. */
  order: number[];
}

export interface ReplayPlayerPatch {
  seat: Seat;
  hand?: Tile[];
  drawnIndex?: number | null;
  riverAppend?: Discard[];
  riverSet?: { index: number; discard: Discard }[];
  melds?: Meld[];
  score?: number;
  draws?: number;
  declared?: Player['declared'];
  riichiLevel?: Player['riichiLevel'];
  sticks?: number;
}

/** Delta from the previous event, including a logical state before automatic draws. */
export interface ReplayPatch {
  players?: ReplayPlayerPatch[];
  wall?: { takeHead?: number; takeTail?: number };
  deadWallSet?: { index: number; tile: Tile }[];
  dora?: Tile[];
  ura?: Tile[];
  guessesAppend?: Guess[];
  phase?: Phase;
  turn?: Seat;
  attacker?: Seat | null;
  kanCount?: number;
  riichiPot?: number;
  result?: RoundResult | null;
}

/** Private while a match is running; publish completed rounds only after the match ends. */
export interface ReplayPosition {
  players: [Player, Player];
  wall: Tile[];
  deadWall: Tile[];
  dora: Tile[];
  ura: Tile[];
  guesses: Guess[];
  phase: Phase;
  turn: Seat;
  attacker: Seat | null;
  riichiPot: number;
  kanCount?: number;
  result?: RoundResult | null;
}

export interface ReplayEvent {
  sequence: number;
  at: number;
  type: GameAction['type'] | 'result';
  seat: Seat | null;
  action?: GameAction;
  tile?: Tile;
  fromIndex?: number;
  source?: 'wall' | 'deadWall';
  deadIndex?: number;
  patch?: ReplayPatch;
  meld?: Meld;
  result?: RoundResult;
  wallRemaining: number;
  message: string;
}

export interface ReplayRound {
  formatVersion?: 2;
  wallBreak?: ReplayWallBreak;
  round: number;
  dealer: Seat;
  honba: number;
  startedAt: number;
  endedAt: number | null;
  dice: [number, number];
  wallOrder: Tile[];
  dealOrder: ReplayDeal[];
  initial: ReplayPosition;
  events: ReplayEvent[];
  final: ReplayPosition | null;
  result: RoundResult | null;
}

export interface ReplayMatch {
  mode?: 'duel';
  id: string;
  startedAt: number;
  endedAt: number;
  names: [string, string];
  scores: [number, number];
  winner: Seat | null;
  loser: Seat | null;
  reason: 'time' | 'target' | 'forfeit';
  targetScore: number;
  durationMinutes: number;
  redFives: boolean;
  /** Older saves may have unrecorded rounds. They are omitted rather than reconstructed. */
  incomplete: boolean;
  omittedRound: number | null;
  rounds: ReplayRound[];
}
