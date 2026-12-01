export type FourSeat = 0 | 1 | 2 | 3;
export type FourMode = 'standard' | 'team' | 'challenge';
export type FourTeam = 0 | 1;
export type FourTile = string;
export type FourPhase = 'discard' | 'response' | 'roundEnd' | 'matchEnd';
export type FourThinkingSeconds = 20 | 30 | 40 | 60;
export type FourNames = [string, string, string, string];
export interface FourOptions {
  roundLength?: 'east' | 'south';
  thinkingSeconds?: number;
}
export interface FourConfig {
  roundLength: 'east' | 'south';
  thinkingSeconds: FourThinkingSeconds;
}
export type ChallengeGoal = 'sanankou' | 'ittsuu' | 'sanshoku' | 'chiitoitsu' | 'chanta';
export const CHALLENGE_GOALS: ChallengeGoal[] = [
  'sanankou',
  'ittsuu',
  'sanshoku',
  'chiitoitsu',
  'chanta',
];
export const CHALLENGE_LABELS: Record<ChallengeGoal, string> = {
  sanankou: '三暗刻',
  ittsuu: '一气通贯',
  sanshoku: '三色同顺',
  chiitoitsu: '七对子',
  chanta: '混全带幺九',
};
export interface FourDiscard {
  tile: FourTile;
  fromIndex: number;
  tsumogiri: boolean;
  riichi: boolean;
  called: boolean;
}
export interface FourMeld {
  type: 'chi' | 'pon' | 'kan' | 'ankan' | 'kakan';
  tiles: FourTile[];
  calledTile: FourTile | null;
  from: FourSeat | null;
  notation: string;
}
export interface FourCall {
  id: string;
  type: FourMeld['type'];
  tiles: FourTile[];
  notation: string;
}
export interface FourActions {
  discardIndices: number[];
  riichiIndices: number[];
  calls: FourCall[];
  kans: FourCall[];
  canTsumo: boolean;
  canRon: boolean;
  canPass: boolean;
  canAbort: boolean;
  canNext: boolean;
}
export type FourAction =
  | { type: 'discard'; index: number; riichi?: boolean }
  | { type: 'call'; option: string }
  | { type: 'kan'; option: string }
  | { type: 'tsumo' }
  | { type: 'ron' }
  | { type: 'pass' }
  | { type: 'abort' }
  | { type: 'next' };
export interface FourPlayerView {
  /** Stable session seat, never reassigned when the physical seating is randomized. */
  seat: FourSeat;
  name: string;
  seatIndex: FourSeat;
  wind: '東' | '南' | '西' | '北';
  team: FourTeam | null;
  score: number;
  hand: FourTile[] | null;
  concealedCount: number;
  drawnIndex: number | null;
  river: FourDiscard[];
  melds: FourMeld[];
  draws: number;
  riichi: boolean;
  /** Accepted, paid declaration. Optional for replays saved before tray sticks existed. */
  riichiStick?: boolean;
}
export interface FourWin {
  seat: FourSeat;
  from: FourSeat | null;
  tile: FourTile;
  hand: string;
  fu: number;
  han: number;
  yakuman: number;
  points: number;
  yaku: { name: string; han: number | string }[];
  uraIndicators: FourTile[];
}
export interface FourRoundResult {
  reason: 'win' | 'draw' | 'abort';
  message: string;
  wins: FourWin[];
  delta: [number, number, number, number];
  tenpai: FourSeat[];
}
export interface FourMatchResult {
  reason: 'scheduled' | 'bankrupt' | 'challenge';
  winners: FourSeat[];
  winningTeam: FourTeam | null;
  teamScores: [number, number] | null;
  ranks: [number, number, number, number];
  message: string;
}
export interface FourView {
  mode: FourMode;
  config: FourConfig;
  phase: FourPhase;
  me: FourSeat;
  players: [FourPlayerView, FourPlayerView, FourPlayerView, FourPlayerView];
  /** Fixed physical order, containing stable session seats. */
  seatOrder: [FourSeat, FourSeat, FourSeat, FourSeat];
  dealer: FourSeat;
  nextDealer: FourSeat;
  turn: FourSeat | null;
  round: number;
  handNumber: number;
  roundWind: '東' | '南' | '西' | '北';
  honba: number;
  riichiPot: number;
  remaining: number;
  doraIndicators: FourTile[];
  deadline: number | null;
  eventId: number;
  lastEvent: string;
  challenge: [ChallengeGoal[], ChallengeGoal[]];
  result: FourRoundResult | null;
  matchResult: FourMatchResult | null;
  actions: FourActions;
}
export interface FourReplayEvent {
  at: number;
  type: string;
  seat: FourSeat | null;
  data: Record<string, unknown>;
  /** Optional observed discard slot, never a textual hand/draw-cut label. */
  fromIndex?: number;
  /** Recorded authoritative board after this event; never sent during a live match. */
  position?: FourReplayPosition;
}
export interface FourReplayPosition {
  players: [FourPlayerView, FourPlayerView, FourPlayerView, FourPlayerView];
  turn: FourSeat | null;
  remaining: number;
  doraIndicators: FourTile[];
  roundWind: string;
  handNumber: number;
  honba: number;
  riichiPot: number;
  /** Original physical ids remaining in the core wall (draws pop, replacement draws shift). */
  wallSlots: number[];
  wall: FourTile[];
}
export interface FourReplayRound {
  round: number;
  dealer: FourSeat;
  wind: string;
  handNumber: number;
  honba: number;
  dice: [number, number];
  rawWall: FourTile[];
  wallOrder: number[];
  /** Original physical slot ids for the dead wall and the five indicator pairs. */
  deadWallSlots?: number[];
  doraSlots?: number[];
  uraSlots?: number[];
  /** Physical draw order for the first 52 tiles, including actual receiving seat. */
  dealOrder: { slot: number; tile: FourTile; seat: FourSeat }[];
  events: FourReplayEvent[];
  result: FourRoundResult | null;
}
export interface FourReplayMatch {
  id: string;
  mode: FourMode;
  startedAt: number;
  endedAt: number;
  names: FourNames;
  seatOrder: [FourSeat, FourSeat, FourSeat, FourSeat];
  teams: [FourTeam | null, FourTeam | null, FourTeam | null, FourTeam | null];
  config: FourConfig;
  scores: [number, number, number, number];
  winners: FourSeat[];
  winningTeam: FourTeam | null;
  reason: 'scheduled' | 'bankrupt' | 'challenge' | 'forfeit';
  forfeit: {
    loser: FourSeat;
    losingTeam: FourTeam | null;
    winners: FourSeat[];
    winningTeam: FourTeam | null;
  } | null;
  matchResult: FourMatchResult | null;
  incomplete: boolean;
  omittedRound: number | null;
  rounds: FourReplayRound[];
}
/** Entire object is private and must never be spread into a client response. */
export interface FourState {
  version: 1;
  mode: FourMode;
  config: FourConfig;
  names: FourNames;
  seatOrder: [FourSeat, FourSeat, FourSeat, FourSeat];
  teams: [FourTeam | null, FourTeam | null, FourTeam | null, FourTeam | null];
  phase: FourPhase;
  deadline: number | null;
  eventId: number;
  lastEvent: string;
  round: number;
  startedAt: number;
  endedAt: number | null;
  challenge: [ChallengeGoal[], ChallengeGoal[]];
  result: FourRoundResult | null;
  matchResult: FourMatchResult | null;
  replay: FourReplayRound[];
  /** Serializable state of the installed Majiang.Game, including private furiten flags. */
  core: Record<string, unknown>;
  /** Stable session-seat order, preserving actual observed hand slots. */
  hands: [FourTile[], FourTile[], FourTile[], FourTile[]];
  drawnIndices: [number | null, number | null, number | null, number | null];
  rivers: [FourDiscard[], FourDiscard[], FourDiscard[], FourDiscard[]];
  draws: [number, number, number, number];
  pending: FourSeat[];
  replies: Partial<Record<FourSeat, Record<string, unknown>>>;
  nextRound: boolean;
}
