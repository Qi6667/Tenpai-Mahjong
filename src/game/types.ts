import type { ReplayRound } from './replay-types';

export type Tile = string;
export type Seat = 0 | 1;
export type Phase = 'race' | 'response' | 'guess' | 'attack' | 'roundEnd' | 'matchEnd';
export type Declaration = 'riichi' | 'tenpai';
export type DiscardTimeoutSeconds = 20 | 30 | 40 | 60;

export interface Discard {
  tile: Tile;
  /** Visible hand slot before the discard; absent on older saved games. */
  fromIndex?: number;
  /** Passed winning tile is concealed from the opponent until the hand ends. */
  hidden?: boolean;
  tsumogiri: boolean;
  riichi: boolean;
  called: boolean;
}

export interface Meld {
  type: 'chi' | 'pon' | 'kan' | 'ankan';
  tiles: Tile[];
  calledTile: Tile | null;
  from: Seat | null;
  notation: string;
}

export interface Player {
  name: string;
  score: number;
  /** Legacy storage field. Current matches do not use deposits. */
  sticks: number;
  hand: Tile[];
  drawnIndex: number | null;
  river: Discard[];
  melds: Meld[];
  draws: number;
  declared: Declaration | null;
  riichiLevel: 0 | 1 | 2;
}

export interface CallOption {
  id: string;
  type: 'chi' | 'pon' | 'kan' | 'ankan' | 'kakan';
  tiles: Tile[];
  notation: string;
}

export interface Guess {
  tile: Tile;
  hit: boolean;
  batch: number;
}

export interface ScoreResult {
  han: number;
  fu: number;
  points: number;
  yaku: { name: string; han: number | string }[];
  title: string;
}

export interface RoundResult {
  reason: 'guess' | 'exhaustive' | 'eighteen' | 'tsumo';
  message: string;
  winner: Seat | null;
  score: ScoreResult | null;
  winningTile: Tile | null;
  waits: Tile[];
}

/** Internal game state. Never send this object to a browser. */
export interface GameState {
  version: 1;
  /** Missing on saves from before the red-five setting; those games use reds. */
  redFives?: boolean;
  /** Missing on older saves; defaults to 30000 cumulative points. */
  targetScore?: number;
  /** Missing on older saves; defaults to 20 seconds. */
  discardTimeoutSeconds?: DiscardTimeoutSeconds;
  /** Persisted deadline for the current legal discard opportunity only. */
  discardDeadline?: number | null;
  /** Missing on older saves; defaults to zero. */
  honba?: number;
  /** Complete private round records; never include in the live public view. */
  replay?: ReplayRound[];
  players: [Player, Player];
  dealer: Seat;
  round: number;
  phase: Phase;
  turn: Seat;
  attacker: Seat | null;
  wall: Tile[];
  deadWall: Tile[];
  kanCount: number;
  /** Actual indicator tiles; the scoring library resolves their dora. */
  dora: Tile[];
  ura: Tile[];
  lastDiscard: { seat: Seat; index: number } | null;
  guesses: Guess[];
  guessBatch: number;
  guessesThisBatch: number;
  attackDrawsLeft: number;
  frozenWaits: Tile[];
  ippatsu: boolean;
  rinshan: boolean;
  firstCycle: boolean;
  /** Legacy storage field; current rules always keep this at zero. */
  riichiPot: number;
  startedAt: number;
  deadline: number;
  roundStartedAt: number;
  dice: [number, number];
  result: RoundResult | null;
  lastEvent: string;
  eventId: number;
}

export type GameAction =
  | { type: 'discard'; index: number; declare?: Declaration }
  | { type: 'call'; option: string }
  | { type: 'kan'; option: string }
  | { type: 'pass' }
  | { type: 'guess'; tile: Tile }
  | { type: 'draw' }
  | { type: 'advance' }
  | { type: 'tsumo' }
  | { type: 'next' };

export interface PlayerView {
  name: string;
  score: number;
  wind: '東' | '西';
  hand: Tile[] | null;
  concealedCount: number;
  /** Public position of the separately held draw; never reveals its tile value. */
  drawnIndex: number | null;
  river: Discard[];
  melds: Meld[];
  draws: number;
  declared: Declaration | null;
}

/** All actionable choices are computed by the server. */
export interface AvailableActions {
  discardIndices: number[];
  tenpaiIndices: number[];
  riichiIndices: number[];
  calls: CallOption[];
  kans: CallOption[];
  canPass: boolean;
  canDraw: boolean;
  canTsumo: boolean;
  canGuess: boolean;
  canNext: boolean;
}

export interface GameView {
  me: Seat;
  redFives: boolean;
  targetScore: number;
  discardTimeoutSeconds: DiscardTimeoutSeconds;
  discardDeadline: number | null;
  honba: number;
  players: [PlayerView, PlayerView];
  dealer: Seat;
  /** Only this seat may roll the dice to start the following round. */
  nextDealer: Seat;
  round: number;
  phase: Phase;
  turn: Seat;
  attacker: Seat | null;
  remaining: number;
  /** @deprecated Use doraIndicators. Values have always been indicator tiles. */
  dora: Tile[];
  doraIndicators: Tile[];
  guesses: Guess[];
  guessBatch: number;
  guessesThisBatch: number;
  attackDrawsLeft: number;
  deadline: number;
  dice: [number, number];
  result: RoundResult | null;
  lastEvent: string;
  eventId: number;
  actions: AvailableActions;
}
