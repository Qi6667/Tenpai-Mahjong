import Majiang from '@kobalab/majiang-core';
import type {
  AvailableActions,
  CallOption,
  GameAction,
  GameState,
  GameView,
  Meld,
  Player,
  RoundResult,
  ScoreResult,
  Seat,
  Tile,
} from './types';

export class GameError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GameError';
  }
}

const other = (seat: Seat): Seat => (seat === 0 ? 1 : 0);
export const normalizeTile = (tile: Tile): Tile => tile.replace('0', '5');
export const TILE_TYPES: Tile[] = ['m', 'p', 's', 'z'].flatMap((suit) =>
  Array.from({ length: suit === 'z' ? 7 : 9 }, (_, i) => `${suit}${i + 1}`),
);
const rules = {
  withReds: Majiang.rule({ クイタンあり: true, 赤牌: { m: 1, p: 1, s: 1 } }),
  withoutReds: Majiang.rule({ クイタンあり: true, 赤牌: { m: 0, p: 0, s: 0 } }),
};

function requireThat(condition: unknown, message: string): asserts condition {
  if (!condition) throw new GameError(message);
}

/** Rejection sampling avoids bias in the shuffle, using browser/Node Web Crypto. */
function randomInt(max: number): number {
  const buffer = new Uint32Array(1);
  const ceiling = 0x100000000 - (0x100000000 % max);
  do {
    crypto.getRandomValues(buffer);
  } while (buffer[0]! >= ceiling);
  return buffer[0]! % max;
}

function shuffledWall(redFives: boolean): Tile[] {
  const tiles = TILE_TYPES.flatMap((tile) =>
    Array.from({ length: 4 }, (_, n) =>
      redFives && tile[0] !== 'z' && tile[1] === '5' && n === 0 ? `${tile[0]}0` : tile,
    ),
  );
  for (let i = tiles.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [tiles[i], tiles[j]] = [tiles[j]!, tiles[i]!];
  }
  return tiles;
}

function sortHand(hand: Tile[]): Tile[] {
  return hand.sort(
    (a, b) =>
      TILE_TYPES.indexOf(normalizeTile(a)) - TILE_TYPES.indexOf(normalizeTile(b)) ||
      a.localeCompare(b),
  );
}

function grouped(tiles: Tile[]): string {
  return ['m', 'p', 's', 'z']
    .map((s) => {
      const digits = tiles
        .filter((t) => t[0] === s)
        .map((t) => t[1])
        .join('');
      return digits ? s + digits : '';
    })
    .join('');
}

/** The adapter keeps third-party notation out of the game protocol. */
function coreHand(player: Player, tiles = player.hand, drawnIndex = player.drawnIndex) {
  const concealed = tiles.filter((_, i) => i !== drawnIndex);
  let notation = grouped(concealed);
  if (drawnIndex !== null) notation += tiles[drawnIndex];
  if (player.declared === 'riichi') notation += '*';
  notation += player.melds.map((m) => `,${m.notation}`).join('');
  // A call is followed by a discard without drawing. The trailing comma tells
  // the library to apply its normal kuikae (swap calling) restrictions.
  if (
    drawnIndex === null &&
    (tiles.length + player.melds.length * 3) % 3 === 2 &&
    player.melds.length
  )
    notation += ',';
  return Majiang.Shoupai.fromString(notation);
}

/** Structural waits deliberately ignore public tile availability (empty waits). */
export function waitsFor(player: Player, tiles = player.hand): Tile[] {
  const hand = coreHand(player, tiles, null);
  if (Majiang.Util.xiangting(hand) !== 0) return [];
  return Majiang.Util.tingpai(hand) ?? [];
}

function isFuriten(player: Player, waits: Tile[], discarded?: Tile): boolean {
  return (
    player.river.some((d) => waits.includes(normalizeTile(d.tile))) ||
    (discarded !== undefined && waits.includes(normalizeTile(discarded)))
  );
}

function emptyPlayer(name: string, score = 0, sticks = 10): Player {
  return {
    name,
    score,
    sticks,
    hand: [],
    drawnIndex: null,
    river: [],
    melds: [],
    draws: 0,
    declared: null,
    riichiLevel: 0,
  };
}

export function createMatch(
  names: [string, string],
  durationMinutes: number,
  now = Date.now(),
  options: { redFives?: boolean } = {},
): GameState {
  requireThat(
    Number.isFinite(durationMinutes) && durationMinutes >= 5 && durationMinutes <= 180,
    '总限时须为 5 至 180 分钟',
  );
  const state: GameState = {
    version: 1,
    redFives: options.redFives ?? true,
    players: [emptyPlayer(names[0]), emptyPlayer(names[1])],
    dealer: 0,
    round: 0,
    phase: 'race',
    turn: 0,
    attacker: null,
    wall: [],
    deadWall: [],
    kanCount: 0,
    dora: [],
    ura: [],
    lastDiscard: null,
    guesses: [],
    guessBatch: 1,
    guessesThisBatch: 0,
    attackDrawsLeft: 0,
    frozenWaits: [],
    ippatsu: false,
    rinshan: false,
    firstCycle: true,
    riichiPot: 0,
    startedAt: now,
    deadline: now + durationMinutes * 60_000,
    roundStartedAt: now,
    dice: [1, 1],
    result: null,
    lastEvent: '',
    eventId: 0,
  };
  startRound(state, now);
  return state;
}

function event(state: GameState, message: string) {
  state.lastEvent = message;
  state.eventId++;
}

function startRound(state: GameState, now: number) {
  const tiles = shuffledWall(state.redFives ?? true);
  state.players = state.players.map((p) => emptyPlayer(p.name, p.score, p.sticks)) as [
    Player,
    Player,
  ];
  // Deal three packets of four followed by a single tile, from the shuffled wall.
  for (let packet = 0; packet < 3; packet++) {
    for (const seat of [state.dealer, other(state.dealer)]) {
      state.players[seat].hand.push(...tiles.splice(0, 4));
    }
  }
  for (const p of state.players) {
    p.hand.push(tiles.shift()!);
    sortHand(p.hand);
  }
  state.deadWall = tiles.splice(-14);
  state.wall = tiles;
  state.kanCount = 0;
  state.dora = [state.deadWall[4]!];
  state.ura = [state.deadWall[5]!];
  state.phase = 'race';
  state.turn = state.dealer;
  state.attacker = null;
  state.lastDiscard = null;
  state.guesses = [];
  state.guessBatch = 1;
  state.guessesThisBatch = 0;
  state.attackDrawsLeft = 0;
  state.frozenWaits = [];
  state.ippatsu = false;
  state.rinshan = false;
  state.firstCycle = true;
  state.result = null;
  state.roundStartedAt = now;
  state.round++;
  state.dice = [randomInt(6) + 1, randomInt(6) + 1];
  drawRace(state, state.dealer, now);
  event(state, `第 ${state.round} 局开局，${state.players[state.dealer].name} 坐庄`);
}

function endRound(state: GameState, result: RoundResult, now: number) {
  state.result = result;
  state.phase = now >= state.deadline ? 'matchEnd' : 'roundEnd';
  event(state, result.message);
}

function exhaustive(state: GameState, now: number) {
  endRound(
    state,
    {
      reason: 'exhaustive',
      message: '牌山已尽，本局流局。',
      winner: null,
      score: null,
      winningTile: null,
      waits: state.frozenWaits,
    },
    now,
  );
}

function drawRace(state: GameState, seat: Seat, now: number) {
  const player = state.players[seat];
  if (player.draws >= 18) {
    endRound(
      state,
      {
        reason: 'eighteen',
        message: '十八巡无人宣布听牌，本局流局。',
        winner: null,
        score: null,
        winningTile: null,
        waits: [],
      },
      now,
    );
    return;
  }
  if (!state.wall.length) {
    exhaustive(state, now);
    return;
  }
  player.hand.push(state.wall.shift()!);
  player.drawnIndex = player.hand.length - 1;
  player.draws++;
  state.turn = seat;
  state.phase = 'race';
  state.rinshan = false;
}

function meldTiles(notation: string): Tile[] {
  return Array.from(notation.slice(1))
    .filter((c) => /\d/.test(c))
    .map((n) => notation[0] + n);
}

function option(notation: string, type: CallOption['type']): CallOption {
  return { id: `${type}:${notation}`, type, tiles: meldTiles(notation), notation };
}

function callChoices(state: GameState, seat: Seat): CallOption[] {
  if (state.phase !== 'response' || state.turn !== seat || !state.lastDiscard || !state.wall.length)
    return [];
  const last = state.lastDiscard;
  const tile = state.players[last.seat].river[last.index]!.tile;
  const hand = coreHand(state.players[seat]);
  // Two-player turn order makes the other participant the previous player.
  return [
    ...(hand.get_chi_mianzi(`${tile}-`) ?? []).map((m) => option(m, 'chi')),
    ...(hand.get_peng_mianzi(`${tile}=`) ?? []).map((m) => option(m, 'pon')),
    ...(state.kanCount < 4 ? (hand.get_gang_mianzi(`${tile}=`) ?? []) : []).map((m) =>
      option(m, 'kan'),
    ),
  ];
}

function sameWaits(a: Tile[], b: Tile[]): boolean {
  return a.length === b.length && a.every((tile) => b.includes(tile));
}

function kanChoices(state: GameState, seat: Seat): CallOption[] {
  const player = state.players[seat];
  if (
    (state.phase !== 'race' && state.phase !== 'attack') ||
    state.turn !== seat ||
    player.drawnIndex === null ||
    state.kanCount >= 4 ||
    !state.wall.length
  )
    return [];
  const hand = coreHand(player);
  return (hand.get_gang_mianzi() ?? []).flatMap((notation) => {
    const type = /\d{4}$/.test(notation) ? 'ankan' : 'kakan';
    if (state.phase === 'attack') {
      // Frozen attacks permit only a freshly drawn fourth copy, never kakan.
      if (
        type !== 'ankan' ||
        normalizeTile(player.hand[player.drawnIndex!]!) !== normalizeTile(notation.slice(0, 2))
      )
        return [];
      const after = hand.clone().gang(notation);
      const waits = Majiang.Util.xiangting(after) === 0 ? (Majiang.Util.tingpai(after) ?? []) : [];
      if (!sameWaits(state.frozenWaits, waits)) return [];
      // A riichi ankan must also preserve all winning decompositions, as in the
      // library's strict default riichi-kan rule, not just wait cardinality.
      if (player.declared === 'riichi') {
        const before = hand.clone().dapai(player.hand[player.drawnIndex!]!);
        const forms = (h: typeof hand, ws: Tile[]) =>
          ws.reduce((n, t) => n + Majiang.Util.hule_mianzi(h, `${t}_`).length, 0);
        if (forms(before, state.frozenWaits) > forms(after, waits)) return [];
      }
    }
    return [option(notation, type)];
  });
}

export function scoreHand(state: GameState, seat: Seat): ScoreResult | null {
  const p = state.players[seat];
  if (p.drawnIndex === null) return null;
  const hand = coreHand(p);
  if (Majiang.Util.xiangting(hand) !== -1) return null;
  const riichi = p.declared === 'riichi';
  const firstDraw = state.phase === 'race' && state.firstCycle && p.river.length === 0;
  const result = Majiang.Util.hule(
    hand,
    null,
    Majiang.Util.hule_param({
      rule: state.redFives === false ? rules.withoutReds : rules.withReds,
      zhuangfeng: 0,
      menfeng: seat === state.dealer ? 0 : 2,
      lizhi: riichi ? p.riichiLevel : 0,
      yifa: riichi && state.ippatsu,
      lingshang: state.rinshan,
      haidi: !state.wall.length && !state.rinshan ? 1 : 0,
      tianhu: firstDraw ? (seat === state.dealer ? 1 : 2) : 0,
      baopai: state.dora,
      fubaopai: riichi ? state.ura : null,
      changbang: 0,
      lizhibang: 0,
    }),
  );
  // Dora cannot make an otherwise yakuless open hand legal.
  if (!result?.hupai?.length || !result.defen) return null;
  const yakuman = result.damanguan ?? 0;
  const han = result.fanshu ?? 0;
  return {
    han,
    fu: result.fu,
    points: result.defen,
    yaku: result.hupai.map((yaku) => ({ name: yaku.name, han: yaku.fanshu })),
    title: yakuman
      ? `${yakuman > 1 ? yakuman + ' 倍' : ''}役满`
      : han >= 13
        ? '累计役满'
        : han >= 11
          ? '三倍满'
          : han >= 8
            ? '倍满'
            : han >= 6
              ? '跳满'
              : han >= 5 || (han === 4 && result.fu >= 40) || (han === 3 && result.fu >= 70)
                ? '满贯'
                : `${result.fu} 符 ${han} 番`,
  };
}

function available(state: GameState, seat: Seat): AvailableActions {
  const actions: AvailableActions = {
    discardIndices: [],
    tenpaiIndices: [],
    riichiIndices: [],
    calls: [],
    kans: [],
    canPass: false,
    canDraw: false,
    canTsumo: false,
    canGuess: false,
    canNext: false,
  };
  if (state.phase === 'roundEnd') {
    actions.canNext = true;
    return actions;
  }
  if (state.phase === 'matchEnd') return actions;
  if (state.phase === 'guess') {
    actions.canGuess = seat !== state.attacker;
    return actions;
  }
  if (state.turn !== seat) return actions;
  if (state.phase === 'response') {
    actions.calls = callChoices(state, seat);
    actions.canPass = true;
    return actions;
  }
  const player = state.players[seat];
  if (state.phase === 'attack' && player.drawnIndex === null) {
    actions.canDraw = true;
    return actions;
  }
  const hand = coreHand(player);
  const legal = hand.get_dapai() ?? [];
  actions.discardIndices = player.hand.flatMap((tile, index) => {
    if (state.phase === 'attack') return index === player.drawnIndex ? [index] : [];
    const notation = index === player.drawnIndex ? `${tile}_` : tile;
    return legal.includes(notation) ? [index] : [];
  });
  if (state.phase === 'race') {
    actions.tenpaiIndices = actions.discardIndices.filter((index) => {
      const tiles = player.hand.filter((_, i) => i !== index);
      const waits = waitsFor(player, tiles);
      return waits.length > 0 && !isFuriten(player, waits, player.hand[index]);
    });
    if (hand.menqian && player.sticks > 0) actions.riichiIndices = [...actions.tenpaiIndices];
  }
  actions.kans = kanChoices(state, seat);
  actions.canTsumo = scoreHand(state, seat) !== null;
  return actions;
}

function removeTiles(player: Player, tiles: Tile[]) {
  for (const tile of tiles) {
    const index = player.hand.indexOf(tile);
    requireThat(index >= 0, '手牌中没有这张牌');
    player.hand.splice(index, 1);
  }
  player.drawnIndex = null;
  sortHand(player.hand);
}

function kanDraw(state: GameState, seat: Seat) {
  const tile = state.deadWall[state.kanCount]!;
  state.deadWall[state.kanCount] = state.wall.pop()!;
  state.kanCount++;
  state.dora.push(state.deadWall[4 + 2 * state.kanCount]!);
  state.ura.push(state.deadWall[5 + 2 * state.kanCount]!);
  const player = state.players[seat];
  player.hand.push(tile);
  player.drawnIndex = player.hand.length - 1;
  state.rinshan = true;
  state.ippatsu = false;
  state.firstCycle = false;
}

/** Immutable reducer: illegal actions never change the original state. */
export function act(state: GameState, seat: Seat, action: GameAction, now = Date.now()): GameState {
  requireThat(seat === 0 || seat === 1, '无效座位');
  const choices = available(state, seat);
  if (action.type === 'advance') {
    const drawnIndex = state.players[seat].drawnIndex;
    requireThat(
      state.phase === 'attack' &&
        state.turn === seat &&
        drawnIndex !== null &&
        !choices.canTsumo &&
        choices.kans.length === 0,
      '只能自动摸切不能和牌或杠牌的进攻摸牌',
    );
    // Combine the safe discard with just the next single draw. A winning tile
    // or legal kan always requires a separate, explicit player decision.
    const discarded = act(state, seat, { type: 'discard', index: drawnIndex }, now);
    return available(discarded, seat).canDraw
      ? act(discarded, seat, { type: 'draw' }, now)
      : discarded;
  }
  const next = structuredClone(state);
  const player = next.players[seat];

  switch (action.type) {
    case 'discard': {
      requireThat(choices.discardIndices.includes(action.index), '现在不能打这张牌');
      if (action.declare !== undefined) {
        requireThat(action.declare === 'riichi' || action.declare === 'tenpai', '无效的听牌声明');
        const allowed = action.declare === 'riichi' ? choices.riichiIndices : choices.tenpaiIndices;
        requireThat(allowed.includes(action.index), '不能假听或振听宣布；立直还须门清且有点棒');
      }
      const tile = player.hand[action.index]!;
      const tsumogiri = action.index === player.drawnIndex;
      const riichi = action.declare === 'riichi';
      player.hand.splice(action.index, 1);
      player.drawnIndex = null;
      sortHand(player.hand);
      // A passed winning attack tile stays face down to the defender. Preserve
      // its identity internally so the round-end view can reveal it normally.
      const hidden = next.phase === 'attack' && choices.canTsumo;
      player.river.push({
        tile,
        tsumogiri,
        riichi,
        called: false,
        ...(hidden ? { hidden: true } : {}),
      });
      next.lastDiscard = { seat, index: player.river.length - 1 };
      next.rinshan = false;
      if (action.declare) {
        player.declared = action.declare;
        player.riichiLevel = riichi ? (next.firstCycle && player.river.length === 1 ? 2 : 1) : 0;
        if (riichi) {
          player.sticks--;
          next.riichiPot++;
        }
        next.attacker = seat;
        next.frozenWaits = waitsFor(player);
        next.phase = 'guess';
        next.turn = other(seat);
        next.ippatsu = riichi;
        event(next, `${player.name}${riichi ? '立直' : '宣布听牌'}，转入猜牌阶段`);
      } else if (next.phase === 'attack') {
        next.ippatsu = false;
        if (!next.wall.length) exhaustive(next, now);
        else if (next.attackDrawsLeft <= 0) {
          next.phase = 'guess';
          next.turn = other(seat);
          next.guessBatch++;
          next.guessesThisBatch = 0;
          event(next, '五张摸切结束，防守方继续猜牌');
        } else event(next, `${player.name} 摸切`);
      } else {
        if (next.players.every((p) => p.river.length > 0)) next.firstCycle = false;
        next.turn = other(seat);
        next.phase = 'response';
        if (next.players.every((p) => p.draws >= 18)) {
          endRound(
            next,
            {
              reason: 'eighteen',
              message: '十八巡无人宣布听牌，本局流局。',
              winner: null,
              score: null,
              winningTile: null,
              waits: [],
            },
            now,
          );
        } else if (!callChoices(next, other(seat)).length) drawRace(next, other(seat), now);
        event(next, `${player.name} ${tsumogiri ? '摸切' : '手切'}`);
      }
      break;
    }
    case 'pass': {
      requireThat(choices.canPass, '现在没有需要跳过的操作');
      drawRace(next, seat, now);
      event(next, `${player.name} 跳过副露`);
      break;
    }
    case 'call': {
      const selected = choices.calls.find((choice) => choice.id === action.option);
      requireThat(selected && next.lastDiscard, '这次副露不合法');
      const last = next.lastDiscard;
      const discarded = next.players[last.seat].river[last.index]!;
      const consumed = [...selected.tiles];
      consumed.splice(consumed.indexOf(discarded.tile), 1);
      removeTiles(player, consumed);
      discarded.called = true;
      player.melds.push({
        type: selected.type as Meld['type'],
        tiles: selected.tiles,
        calledTile: discarded.tile,
        from: last.seat,
        notation: selected.notation,
      });
      next.phase = 'race';
      next.turn = seat;
      next.firstCycle = false;
      if (selected.type === 'kan') kanDraw(next, seat);
      event(
        next,
        `${player.name} ${selected.type === 'chi' ? '吃' : selected.type === 'pon' ? '碰' : '杠'}`,
      );
      break;
    }
    case 'kan': {
      const selected = choices.kans.find((choice) => choice.id === action.option);
      requireThat(selected, '这次杠牌不合法，进攻中须保持听口及牌形');
      if (selected.type === 'ankan') {
        removeTiles(player, selected.tiles);
        player.melds.push({
          type: 'ankan',
          tiles: selected.tiles,
          calledTile: null,
          from: null,
          notation: selected.notation,
        });
      } else {
        const pon = player.melds.find((m) => m.notation === selected.notation.slice(0, -1));
        requireThat(pon, '没有可加杠的碰');
        removeTiles(player, [selected.notation[0] + selected.notation.slice(-1)]);
        pon.type = 'kan';
        pon.tiles = selected.tiles;
        pon.notation = selected.notation;
      }
      kanDraw(next, seat);
      event(next, `${player.name} ${selected.type === 'ankan' ? '暗杠' : '加杠'}`);
      break;
    }
    case 'guess': {
      requireThat(choices.canGuess && next.attacker !== null, '现在不是你的猜牌时间');
      requireThat(typeof action.tile === 'string', '请选择一种有效的麻将牌');
      const tile = normalizeTile(action.tile);
      requireThat(TILE_TYPES.includes(tile), '请选择一种有效的麻将牌');
      requireThat(!next.guesses.some((g) => g.tile === tile), '这张牌已经猜过了');
      const hit = next.frozenWaits.includes(tile);
      next.guesses.push({ tile, hit, batch: next.guessBatch });
      next.guessesThisBatch++;
      if (hit)
        endRound(
          next,
          {
            reason: 'guess',
            message: `${player.name} 猜中听口，本局流局。`,
            winner: null,
            score: null,
            winningTile: null,
            waits: next.frozenWaits,
          },
          now,
        );
      else if (next.guessesThisBatch === 2) {
        next.phase = 'attack';
        next.turn = next.attacker;
        next.attackDrawsLeft = 5;
        event(next, '两次猜牌均未命中，进攻方开始逐张摸牌');
      } else event(next, '第一次未命中，请猜第二种牌');
      break;
    }
    case 'draw': {
      requireThat(choices.canDraw, '现在不能摸牌');
      if (!next.wall.length) {
        exhaustive(next, now);
        break;
      }
      player.hand.push(next.wall.shift()!);
      player.drawnIndex = player.hand.length - 1;
      next.attackDrawsLeft--;
      next.rinshan = false;
      event(next, `${player.name} 摸入一张牌`);
      break;
    }
    case 'tsumo': {
      const score = scoreHand(next, seat);
      requireThat(choices.canTsumo && score, '当前手牌不能自摸和牌（需要有效役种）');
      const tile = player.hand[player.drawnIndex!]!;
      const pot = next.riichiPot * 1000;
      player.score += score.points + pot;
      next.riichiPot = 0;
      endRound(
        next,
        {
          reason: 'tsumo',
          winner: seat,
          score,
          winningTile: tile,
          waits: next.frozenWaits,
          message: `${player.name} 自摸，${score.title}，获得 ${score.points}${pot ? ` + 供托 ${pot}` : ''} 点。`,
        },
        now,
      );
      break;
    }
    case 'next': {
      requireThat(choices.canNext, '当前不能开始下一局');
      if (now >= next.deadline) {
        next.phase = 'matchEnd';
        event(next, '总限时已到，比赛结束');
      } else {
        if (
          next.result?.winner !== null &&
          next.result?.winner !== undefined &&
          next.result.winner !== next.dealer
        )
          next.dealer = next.result.winner;
        startRound(next, now);
      }
      break;
    }
    default:
      throw new GameError('不支持的牌局操作');
  }
  return next;
}

export function publicView(state: GameState, seat: Seat): GameView {
  const revealed = state.phase === 'roundEnd' || state.phase === 'matchEnd';
  return structuredClone({
    me: seat,
    redFives: state.redFives ?? true,
    players: state.players.map((player, index) => ({
      name: player.name,
      score: player.score,
      sticks: player.sticks,
      wind: index === state.dealer ? '東' : '西',
      hand: index === seat || revealed ? player.hand : null,
      concealedCount: player.hand.length,
      drawnIndex: index === seat || revealed ? player.drawnIndex : null,
      river: player.river.map((discard) => {
        if (!discard.hidden) return discard;
        return !revealed && index !== seat
          ? { ...discard, tile: 'back', hidden: true }
          : { ...discard, hidden: false };
      }),
      melds: player.melds,
      draws: player.draws,
      declared: player.declared,
    })) as GameView['players'],
    dealer: state.dealer,
    round: state.round,
    phase: state.phase,
    turn: state.turn,
    attacker: state.attacker,
    remaining: state.wall.length,
    dora: state.dora,
    guesses: state.guesses,
    guessBatch: state.guessBatch,
    guessesThisBatch: state.guessesThisBatch,
    attackDrawsLeft: state.attackDrawsLeft,
    riichiPot: state.riichiPot,
    deadline: state.deadline,
    dice: state.dice,
    result: state.result,
    lastEvent: state.lastEvent,
    eventId: state.eventId,
    actions: available(state, seat),
  });
}
