import Majiang from '@kobalab/majiang-core';
import {
  CHALLENGE_GOALS,
  type ChallengeGoal,
  type FourAction,
  type FourActions,
  type FourCall,
  type FourConfig,
  type FourMatchResult,
  type FourMeld,
  type FourMode,
  type FourNames,
  type FourOptions,
  type FourPlayerView,
  type FourReplayPosition,
  type FourReplayRound,
  type FourRoundResult,
  type FourSeat,
  type FourState,
  type FourTeam,
  type FourView,
} from './types';

// The upstream package is JavaScript. Keep its private runtime state inside this
// adapter; the public protocol never contains a core object or an upstream log.
const Runtime = Majiang as unknown as {
  Game: new (...args: any[]) => any;
  Shan: new (...args: any[]) => any;
  Shoupai: { prototype: object; fromString(s: string): any };
  He: { prototype: object };
  rule(options: Record<string, unknown>): Record<string, unknown>;
};
const SEATS: FourSeat[] = [0, 1, 2, 3];
const WINDS = ['東', '南', '西', '北'] as const;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const tuple = <T>(fn: (s: FourSeat) => T): [T, T, T, T] => SEATS.map(fn) as [T, T, T, T];
export class GameError extends Error {
  name = 'GameError';
}

function randomInt(max: number): number {
  const limit = Math.floor(0x100000000 / max) * max;
  const sample = new Uint32Array(1);
  do {
    crypto.getRandomValues(sample);
  } while (sample[0] >= limit);
  return sample[0] % max;
}
function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}
function sorted(tiles: string[]): string[] {
  return tiles.sort(
    (a, b) =>
      'mpsz'.indexOf(a[0]) - 'mpsz'.indexOf(b[0]) ||
      (+a[1] || 5) - (+b[1] || 5) ||
      a.localeCompare(b),
  );
}
function handTiles(hand: any): string[] {
  const tiles: string[] = [];
  for (const suit of ['m', 'p', 's', 'z']) {
    const counts: number[] = hand._bingpai[suit];
    for (let n = 1; n < counts.length; n++) {
      const reds = suit !== 'z' && n === 5 ? counts[0] : 0;
      for (let i = 0; i < counts[n]; i++) tiles.push(suit + (i < reds ? 0 : n));
    }
  }
  return sorted(tiles);
}
function meldType(notation: string): FourMeld['type'] {
  const digits = notation.match(/\d/g) || [];
  if (digits.length === 4) {
    if (!/[+=-]/.test(notation)) return 'ankan';
    return /[+=-]\d$/.test(notation) ? 'kakan' : 'kan';
  }
  return new Set(digits.map((n) => +n || 5)).size === 1 ? 'pon' : 'chi';
}
function call(notation: string): FourCall {
  return {
    id: notation,
    notation,
    type: meldType(notation),
    tiles: (notation.match(/\d/g) || []).map((n) => notation[0] + n),
  };
}
function emptyActions(): FourActions {
  return {
    discardIndices: [],
    riichiIndices: [],
    calls: [],
    kans: [],
    canTsumo: false,
    canRon: false,
    canPass: false,
    canAbort: false,
    canNext: false,
  };
}

/** Slots are original physical wall ids, and survive serialization alongside tiles. */
class TrackedWall extends Runtime.Shan {
  zimo(): string {
    const tile = super.zimo();
    this._slots.pop();
    return tile;
  }
  gangzimo(): string {
    const tile = super.gangzimo();
    this._slots.shift();
    return tile;
  }
}

class GameAdapter extends Runtime.Game {
  state: FourState;
  now: number;
  opening = false;
  constructor(state: FourState, now: number, restore = true) {
    const rule = Runtime.rule({
      場数: state.config.roundLength === 'east' ? 1 : 2,
      配給原点: 25000,
      赤牌: { m: 1, p: 1, s: 1 },
      延長戦方式: 0,
      トビ終了あり: true,
      連荘方式: state.mode === 'challenge' ? 0 : 2,
      オーラス止めあり: state.mode === 'standard',
      // Reveal the extra indicator as soon as a completed kan draws its replacement.
      カンドラ後乗せ: false,
    });
    super([], undefined, rule, '天听 友人麻将');
    this.state = state;
    this.now = now;
    if (restore) {
      Object.assign(this, clone(state.core));
      const model = this._model;
      if (model.shan) model.shan = Object.assign(Object.create(TrackedWall.prototype), model.shan);
      model.shoupai = model.shoupai.map((h: object) =>
        Object.assign(Object.create(Runtime.Shoupai.prototype), h),
      );
      model.he = model.he.map((h: object) => Object.assign(Object.create(Runtime.He.prototype), h));
      this._paipu.log = [];
    }
    this._sync = true;
  }
  stable(l: number): FourSeat {
    return this.state.seatOrder[this._model.player_id[l]];
  }
  relative(seat: FourSeat): number {
    return this._model.player_id.indexOf(this.state.seatOrder.indexOf(seat));
  }
  nextDealer(): FourSeat {
    return this.state.seatOrder[(this._model.qijia + this._model.jushu) % 4];
  }
  delay(callback: () => void): void {
    callback();
  }
  notify_players(): void {
    /* No asynchronous callbacks: requests advance the state explicitly. */
  }
  call_players(type: string): void {
    this._status = type;
    this._reply = [{}, {}, {}, {}];
  }
  qipai(): void {
    if (!this.opening) {
      this.state.nextRound = true;
      return;
    }
    this.opening = false;
    const state = this.state;
    state.round++;
    state.result = null;
    state.pending = [];
    state.replies = {};
    state.nextRound = false;
    state.hands = tuple(() => []);
    state.drawnIndices = tuple(() => null);
    state.rivers = tuple(() => []);
    state.draws = [0, 0, 0, 0];
    const rawWall = shuffle(
      ['m', 'p', 's', 'z'].flatMap((suit) =>
        Array.from({ length: suit === 'z' ? 7 : 9 }, (_, n) => n + 1).flatMap((n) =>
          Array.from(
            { length: 4 },
            (_, copy) => suit + (suit !== 'z' && n === 5 && copy === 0 ? 0 : n),
          ),
        ),
      ),
    );
    const dice: [number, number] = [randomInt(6) + 1, randomInt(6) + 1];
    const total = dice[0] + dice[1];
    const dealerIndex = (this._model.qijia + this._model.jushu) % 4;
    const cut = (((dealerIndex + total - 1) % 4) * 34 + total * 2) % 136;
    const order = Array.from({ length: 136 }, (_, i) => (cut + i) % 136);
    const dealByWind: number[][] = [[], [], [], []];
    const dealOrder: FourReplayRound['dealOrder'] = [];
    let cursor = 0;
    // Three packets of four, followed by one tile per player.
    for (let packet = 0; packet < 4; packet++)
      for (let wind = 0; wind < 4; wind++) {
        const seat = state.seatOrder[(dealerIndex + wind) % 4];
        for (let n = 0; n < (packet === 3 ? 1 : 4); n++) {
          const slot = order[cursor++];
          dealByWind[wind].push(slot);
          dealOrder.push({ slot, tile: rawWall[slot], seat });
        }
      }
    const dead = order.slice(122);
    const slots = [...dead, ...order.slice(52, 122).reverse(), ...dealByWind.flat().reverse()];
    const wall = Object.assign(Object.create(TrackedWall.prototype), {
      _rule: this._rule,
      _pai: slots.map((slot) => rawWall[slot]),
      _slots: slots,
      _baopai: [rawWall[dead[4]]],
      _fubaopai: [rawWall[dead[9]]],
      _weikaigang: false,
      _closed: false,
    });
    const round: FourReplayRound = {
      round: state.round,
      dealer: this.nextDealer(),
      wind: WINDS[this._model.zhuangfeng],
      handNumber: this._model.jushu + 1,
      honba: this._model.changbang,
      dice,
      rawWall,
      wallOrder: order,
      dealOrder,
      events: [],
      result: null,
      deadWallSlots: dead,
      doraSlots: dead.slice(4, 9),
      uraSlots: dead.slice(9, 14),
    };
    state.replay.push(round);
    super.qipai(wall);
  }
  add_paipu(native: Record<string, any>): void {
    const state = this.state,
      model = this._model;
    const type = Object.keys(native)[0],
      data = native[type];
    let seat: FourSeat | null = typeof data.l === 'number' ? this.stable(data.l) : null;
    let fromIndex: number | undefined;
    if (type === 'qipai') {
      for (const l of SEATS) state.hands[this.stable(l)] = handTiles(model.shoupai[l]);
    } else if ((type === 'zimo' || type === 'gangzimo') && seat !== null) {
      sorted(state.hands[seat]);
      state.hands[seat].push(data.p);
      state.drawnIndices[seat] = state.hands[seat].length - 1;
      state.draws[seat]++;
    } else if (type === 'dapai' && seat !== null) {
      const hand = state.hands[seat],
        drawn = state.drawnIndices[seat];
      fromIndex =
        /_/.test(data.p) && drawn !== null
          ? drawn
          : (this.discardSlot ?? hand.indexOf(data.p.slice(0, 2)));
      if (fromIndex < 0 || hand[fromIndex] !== data.p.slice(0, 2))
        throw new GameError('手牌位置与出牌不一致');
      hand.splice(fromIndex, 1);
      // The retained draw joins the hand; animation holds the old vacated slot.
      state.drawnIndices[seat] = null;
      state.rivers[seat].push({
        tile: data.p.slice(0, 2),
        fromIndex,
        tsumogiri: /_/.test(data.p),
        riichi: /\*/.test(data.p),
        called: false,
      });
      this.discardSlot = undefined;
    } else if ((type === 'fulou' || type === 'gang') && seat !== null) {
      if (type === 'fulou') {
        const direction = data.m.match(/[+=-]/)?.[0];
        const fromWind = (data.l + '_+=-'.indexOf(direction)) % 4;
        const river = state.rivers[this.stable(fromWind)];
        if (river.length) river[river.length - 1].called = true;
      }
      state.hands[seat] = handTiles(model.shoupai[data.l]);
      state.drawnIndices[seat] = null;
    } else if (type === 'hule' && seat !== null) {
      if (!state.result)
        state.result = {
          reason: 'win',
          message: '和牌',
          wins: [],
          delta: [0, 0, 0, 0],
          tenpai: [],
        };
      state.result.wins.push({
        seat,
        from: data.baojia === null ? null : this.stable(data.baojia),
        tile:
          data.baojia === null
            ? model.shoupai[data.l]._zimo
            : this._hule_option === 'qianggang'
              ? this._gang[0] + this._gang.slice(-1)
              : this._dapai.slice(0, 2),
        hand: data.shoupai,
        fu: data.fu || 0,
        han: data.fanshu || 0,
        yakuman: data.damanguan || 0,
        points: data.defen,
        yaku: (data.hupai || []).map((y: any) => ({ name: y.name, han: y.fanshu })),
        uraIndicators: data.fubaopai || [],
      });
      if (state.mode === 'challenge') {
        const labels: Record<ChallengeGoal, string> = {
          sanankou: '三暗刻',
          ittsuu: '一気通貫',
          sanshoku: '三色同順',
          chiitoitsu: '七対子',
          chanta: '混全帯幺九',
        };
        const team = state.teams[seat]!;
        for (const goal of CHALLENGE_GOALS)
          if (
            (data.hupai || []).some((y: any) => y.name === labels[goal]) &&
            !state.challenge[team].includes(goal)
          )
            state.challenge[team].push(goal);
      }
    } else if (type === 'pingju') {
      const abort = !['荒牌平局', '流し満貫'].includes(data.name);
      state.result = {
        reason: abort ? 'abort' : 'draw',
        message: data.name === '荒牌平局' ? '荒牌流局' : data.name,
        wins: [],
        delta: [0, 0, 0, 0],
        tenpai: abort ? [] : SEATS.filter((l) => !!data.shoupai[l]).map((l) => this.stable(l)),
      };
    }
    state.eventId++;
    state.lastEvent = type;
    const round = state.replay[state.replay.length - 1];
    round.events.push({
      at: this.now,
      type,
      seat,
      data: clone(data),
      ...(fromIndex === undefined ? {} : { fromIndex }),
      position: this.position(),
    });
  }
  discardSlot: number | undefined;
  private kokushiRob(l: number): boolean {
    const hand = this._model.shoupai[l].clone().zimo(this._gang[0] + this._gang.slice(-1));
    if (hand._fulou.length) return false;
    let pairs = 0,
      total = 0;
    for (const suit of ['m', 'p', 's', 'z'])
      for (let n = 1; n < hand._bingpai[suit].length; n++) {
        const count = hand._bingpai[suit][n];
        if (suit === 'z' || n === 1 || n === 9) {
          if (count !== 1 && count !== 2) return false;
          pairs += count === 2 ? 1 : 0;
          total += count;
        } else if (count) return false;
      }
    return total === 14 && pairs === 1;
  }
  allow_hule(l?: number): boolean {
    // An ankan may only be robbed for kokushi; the upstream default bypasses
    // this rare decision altogether, so explicitly retain that exception here.
    if (
      l !== undefined &&
      this._status === 'gang' &&
      /^[mpsz]\d{4}$/.test(this._gang) &&
      !this.kokushiRob(l)
    )
      return false;
    return !!super.allow_hule(l);
  }
  reply_gang(): void {
    if (!/^[mpsz]\d{4}$/.test(this._gang)) {
      super.reply_gang();
      return;
    }
    for (let offset = 1; offset < 4; offset++) {
      const l = (this._model.lunban + offset) % 4;
      if (this.get_reply(l).hule && this.allow_hule(l)) {
        if (this._rule['最大同時和了数'] !== 1 || !this._hule.length) this._hule.push(l);
      } else if (this.kokushiRob(l)) this._neng_rong[l] = false;
    }
    if (this._hule.length === 3 && this._rule['最大同時和了数'] === 2) {
      this.pingju(
        '三家和',
        SEATS.map((l) => (this._hule.includes(l) ? this._model.shoupai[l].toString() : '')),
      );
    } else if (this._hule.length) this.hule();
    else this.gangzimo();
  }
  last(): void {
    const state = this.state;
    state.pending = [];
    state.replies = {};
    state.deadline = null;
    const round = state.replay[state.replay.length - 1];
    if (state.result) {
      const start = round.events[0].data.defen as number[];
      state.result.delta = tuple(
        (s) => this._model.defen[state.seatOrder.indexOf(s)] - start[this.relative(s)],
      );
      if (state.result.reason === 'win')
        state.result.message = state.result.wins
          .map((w) => state.names[w.seat] + (w.from === null ? '自摸' : '荣和'))
          .join('、');
    }
    state.phase = 'roundEnd';
    if (state.mode === 'challenge') {
      this._model.lunban = -1;
      this._model.jushu = (this._model.jushu + 1) % 4;
      this._model.zhuangfeng = 0;
      if (
        this._model.defen.some((n: number) => n < 0) ||
        state.challenge.some((goals) => goals.length === 5)
      )
        this.jieju();
      else state.nextRound = true;
    } else super.last();
    if (state.result) {
      // Final riichi-pot allocation (on match completion) is part of this settlement.
      const start = round.events[0].data.defen as number[];
      state.result.delta = tuple(
        (s) => this._model.defen[state.seatOrder.indexOf(s)] - start[this.relative(s)],
      );
      round.result = clone(state.result);
    }
    // Record the settled scores rather than the pre-payment win notification.
    const finalPosition = this.position();
    finalPosition.roundWind = round.wind;
    finalPosition.handNumber = round.handNumber;
    finalPosition.honba = round.honba;
    round.events.push({
      at: this.now,
      type: 'roundEnd',
      seat: null,
      data: { result: clone(state.result) },
      position: finalPosition,
    });
    state.eventId++;
    state.lastEvent = state.matchResult ? 'matchEnd' : 'roundEnd';
  }
  jieju(): void {
    // Upstream awards any unclaimed riichi pot to the final first-place player.
    super.jieju();
    this._model.lizhibang = 0;
    const state = this.state,
      scores = this._model.defen as number[];
    const stableScores = tuple((s) => scores[state.seatOrder.indexOf(s)]);
    const bankrupt = SEATS.filter((s) => stableScores[s] < 0);
    const teamScores: [number, number] | null = state.mode === 'standard' ? null : [0, 0];
    if (teamScores) for (const s of SEATS) teamScores[state.teams[s]!] += stableScores[s];
    let winningTeam: FourTeam | null = null;
    let winners: FourSeat[];
    let reason: FourMatchResult['reason'] = bankrupt.length ? 'bankrupt' : 'scheduled';
    if (state.mode === 'challenge' && !bankrupt.length) {
      reason = 'challenge';
      const completed = ([0, 1] as FourTeam[]).filter((t) => state.challenge[t].length === 5);
      winningTeam =
        completed.length === 1
          ? completed[0]
          : teamScores![0] === teamScores![1]
            ? null
            : teamScores![0] > teamScores![1]
              ? 0
              : 1;
    } else if (teamScores) {
      const losingTeams = new Set(bankrupt.map((s) => state.teams[s]));
      if (losingTeams.size === 1) winningTeam = (1 - [...losingTeams][0]!) as FourTeam;
      else
        winningTeam =
          teamScores[0] === teamScores[1] ? null : teamScores[0] > teamScores[1] ? 0 : 1;
    }
    if (teamScores)
      winners = winningTeam === null ? [] : SEATS.filter((s) => state.teams[s] === winningTeam);
    else winners = [state.seatOrder[this._paipu.rank.indexOf(1)]];
    state.matchResult = {
      reason,
      winners,
      winningTeam,
      teamScores,
      ranks: tuple((s) => this._paipu.rank[state.seatOrder.indexOf(s)]),
      message: teamScores
        ? winningTeam === null
          ? '双方平局'
          : `${winningTeam === 0 ? '甲' : '乙'}队获胜${reason === 'challenge' ? ' · 完成五关' : reason === 'bankrupt' ? ' · 对方被击飞' : ' · 半庄总点数领先'}`
        : `${state.names[winners[0]]}获胜${bankrupt.length ? ' · 击飞结束' : ' · 对局结束'}`,
    };
    state.phase = 'matchEnd';
    state.nextRound = false;
    state.endedAt = this.now;
    state.deadline = null;
  }
  players(reveal: boolean, me: FourSeat): FourView['players'] {
    return tuple((seat) => {
      const l = this.relative(seat),
        h = this._model.shoupai[l];
      const physical = this.state.seatOrder.indexOf(seat) as FourSeat;
      return {
        seat,
        name: this.state.names[seat],
        seatIndex: physical,
        wind: WINDS[l],
        team: this.state.teams[seat],
        score: this._model.defen[physical],
        hand: reveal || seat === me ? [...this.state.hands[seat]] : null,
        concealedCount: this.state.hands[seat].length,
        drawnIndex: this.state.drawnIndices[seat],
        river: clone(this.state.rivers[seat]),
        draws: this.state.draws[seat],
        riichi: !!h.lizhi,
        riichiStick:
          !!h.lizhi && this._model.lizhibang > 0 &&
          !(this._status === 'dapai' && this._model.lunban === l && /\*/.test(this._dapai ?? '')),
        melds: h._fulou.map((notation: string): FourMeld => {
          const direction = notation.match(/[+=-]/)?.[0];
          return {
            type: meldType(notation),
            notation,
            tiles: (notation.match(/\d/g) || []).map((n) => notation[0] + n),
            calledTile: direction ? notation[0] + notation.match(/\d(?=[+=-])/)![0] : null,
            from: direction ? this.stable((l + '_+=-'.indexOf(direction)) % 4) : null,
          };
        }),
      } satisfies FourPlayerView;
    });
  }
  position(): FourReplayPosition {
    const model = this._model;
    return {
      players: this.players(true, 0),
      turn: model.lunban < 0 ? null : this.stable(model.lunban),
      remaining: model.shan.paishu,
      doraIndicators: model.shan.baopai,
      roundWind: WINDS[model.zhuangfeng],
      handNumber: model.jushu + 1,
      honba: model.changbang,
      riichiPot: model.lizhibang,
      wallSlots: [...model.shan._slots],
      wall: [...model.shan._pai],
    };
  }
  actions(seat: FourSeat): FourActions {
    const state = this.state,
      actions = emptyActions();
    if (state.phase === 'roundEnd') {
      actions.canNext = seat === this.nextDealer();
      return actions;
    }
    if (state.phase === 'matchEnd' || !state.pending.includes(seat) || state.replies[seat])
      return actions;
    const l = this.relative(seat),
      model = this._model;
    if (state.phase === 'discard' && l === model.lunban) {
      const legal = this.get_dapai() as string[];
      for (let i = 0; i < state.hands[seat].length; i++) {
        const p = this.discardNotation(seat, i);
        if (legal.includes(p)) {
          actions.discardIndices.push(i);
          if (this._status !== 'fulou' && this.allow_lizhi(p)) actions.riichiIndices.push(i);
        }
      }
      if (this._status !== 'fulou') {
        actions.canTsumo = !!this.allow_hule();
        actions.canAbort = !!this.allow_pingju();
        actions.kans = (this.get_gang_mianzi() || []).map(call);
      }
    } else if (state.phase === 'response') {
      actions.canRon = !!this.allow_hule(l);
      if (this._status === 'dapai')
        actions.calls = [
          ...(this.get_gang_mianzi(l) || []),
          ...(this.get_peng_mianzi(l) || []),
          ...(this.get_chi_mianzi(l) || []),
        ].map(call);
      actions.canPass = true;
    }
    return actions;
  }
  discardNotation(seat: FourSeat, index: number): string {
    return this.state.hands[seat][index] + (this.state.drawnIndices[seat] === index ? '_' : '');
  }
  /** Stop at a human decision. All rule-only transitions are completed atomically. */
  settle(): void {
    const state = this.state;
    for (let guard = 0; guard < 32; guard++) {
      if (state.nextRound || state.phase === 'matchEnd') return;
      if (this._status === 'kaiju') {
        this.opening = true;
        this.reply_kaiju();
        continue;
      }
      if (this._status === 'qipai') {
        this.reply_qipai();
        continue;
      }
      if (this._status === 'hule') {
        this.reply_hule();
        continue;
      }
      if (this._status === 'pingju') {
        this.reply_pingju();
        continue;
      }
      if (
        this._status === 'zimo' ||
        this._status === 'gangzimo' ||
        (this._status === 'fulou' && !this._gang)
      ) {
        state.phase = 'discard';
        state.pending = [this.stable(this._model.lunban)];
        state.replies = {};
        state.deadline = this.now + state.config.thinkingSeconds * 1000;
        return;
      }
      if (this._status === 'fulou') {
        this.reply_fulou();
        continue;
      }
      if (this._status === 'dapai' || this._status === 'gang') {
        state.phase = 'response';
        state.pending = [];
        state.replies = {};
        for (const l of SEATS) {
          if (l === this._model.lunban) continue;
          const canRon = !!this.allow_hule(l);
          const canCall =
            this._status === 'dapai' &&
            (this.get_gang_mianzi(l) || []).length +
              (this.get_peng_mianzi(l) || []).length +
              (this.get_chi_mianzi(l) || []).length >
              0;
          if (canRon || canCall) state.pending.push(this.stable(l));
        }
        if (state.pending.length) {
          state.deadline = this.now + state.config.thinkingSeconds * 1000;
          return;
        }
        if (this._status === 'dapai') this.reply_dapai();
        else this.reply_gang();
        continue;
      }
      throw new GameError('牌局状态无法继续');
    }
    throw new GameError('规则进程超出预期');
  }
  save(): FourState {
    const payload: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(this)) {
      if (
        [
          'state',
          'now',
          'opening',
          'discardSlot',
          '_players',
          '_callback',
          '_view',
          '_handler',
          '_timeout_id',
          '_stop',
        ].includes(key) ||
        typeof value === 'function' ||
        value === undefined
      )
        continue;
      payload[key] = key === '_paipu' ? { ...(value as object), log: [] } : value;
    }
    this.state.core = clone(payload);
    return this.state;
  }
}

export function createFourMatch(
  mode: FourMode,
  names: FourNames,
  options: FourOptions = {},
  now = Date.now(),
): FourState {
  if (!['standard', 'team', 'challenge'].includes(mode) || names.length !== 4)
    throw new GameError('需要四位玩家入座');
  const seconds = mode === 'standard' ? (options.thinkingSeconds ?? 20) : 60;
  if (![20, 30, 40, 60].includes(seconds)) throw new GameError('思考时间必须为20、30、40或60秒');
  const config: FourConfig = {
    roundLength:
      mode === 'standard' ? (options.roundLength === 'east' ? 'east' : 'south') : 'south',
    thinkingSeconds: seconds as FourConfig['thinkingSeconds'],
  };
  const seatOrder = shuffle([...SEATS]) as FourState['seatOrder'];
  const teams = tuple<FourTeam | null>(() => null);
  if (mode !== 'standard') {
    const offset = randomInt(4),
      firstTeam = randomInt(2) as FourTeam;
    for (let i = 0; i < 4; i++)
      teams[seatOrder[(offset + i) % 4]] = (i < 2 ? firstTeam : 1 - firstTeam) as FourTeam;
  }
  const state: FourState = {
    version: 1,
    mode,
    config,
    names: [...names],
    seatOrder,
    teams,
    phase: 'discard',
    deadline: null,
    eventId: 0,
    lastEvent: '',
    round: 0,
    startedAt: now,
    endedAt: null,
    challenge: [[], []],
    result: null,
    matchResult: null,
    replay: [],
    core: {},
    hands: tuple(() => []),
    drawnIndices: tuple(() => null),
    rivers: tuple(() => []),
    draws: [0, 0, 0, 0],
    pending: [],
    replies: {},
    nextRound: false,
  };
  const game = new GameAdapter(state, now, false);
  game._model.player = seatOrder.map((s) => names[s]);
  game.kaiju(0);
  game.settle();
  return game.save();
}

export function actFour(
  state: FourState,
  seat: FourSeat,
  action: FourAction,
  now = Date.now(),
): FourState {
  if (!SEATS.includes(seat)) throw new GameError('座位无效');
  if (state.deadline !== null && now >= state.deadline) {
    advanceFourTimeout(state, now);
    throw new GameError('本次操作已超时，牌局已自动继续');
  }
  const game = new GameAdapter(state, now),
    actions = game.actions(seat);
  let reply: Record<string, unknown>;
  if (action.type === 'next') {
    if (!actions.canNext) throw new GameError('由下一局庄家掷骰开局');
    state.nextRound = false;
    game.opening = true;
    game.qipai();
    game.settle();
    return game.save();
  }
  if (action.type === 'discard') {
    if (
      !actions.discardIndices.includes(action.index) ||
      (action.riichi && !actions.riichiIndices.includes(action.index))
    )
      throw new GameError('这张牌现在不能这样打出');
    game.discardSlot = action.index;
    reply = { dapai: game.discardNotation(seat, action.index) + (action.riichi ? '*' : '') };
  } else if (action.type === 'tsumo' && actions.canTsumo) reply = { hule: '-' };
  else if (action.type === 'ron' && actions.canRon) reply = { hule: '-' };
  else if (action.type === 'pass' && actions.canPass) reply = {};
  else if (action.type === 'abort' && actions.canAbort) reply = { daopai: '-' };
  else if (action.type === 'call' && actions.calls.some((c) => c.id === action.option))
    reply = { fulou: action.option };
  else if (action.type === 'kan' && actions.kans.some((c) => c.id === action.option))
    reply = { gang: action.option };
  else throw new GameError('当前不能执行这个操作');
  const id = state.seatOrder.indexOf(seat);
  game._reply[id] = reply;
  state.replies[seat] = reply;
  if (state.phase === 'response' && state.pending.some((s) => !state.replies[s])) {
    state.eventId++;
    state.lastEvent = 'response';
    return game.save();
  }
  state.pending = [];
  state.replies = {};
  state.deadline = null;
  if (game._status === 'zimo' || game._status === 'gangzimo') game.reply_zimo();
  else if (game._status === 'fulou') game.reply_fulou();
  else if (game._status === 'dapai') game.reply_dapai();
  else if (game._status === 'gang') game.reply_gang();
  game.settle();
  return game.save();
}

export function advanceFourTimeout(state: FourState, now = Date.now()): FourState {
  if (
    state.deadline === null ||
    now < state.deadline ||
    ['roundEnd', 'matchEnd'].includes(state.phase)
  )
    return state;
  const game = new GameAdapter(state, now);
  if (state.phase === 'discard') {
    const seat = state.pending[0],
      legal = game.actions(seat).discardIndices;
    const drawn = state.drawnIndices[seat];
    const index = drawn !== null && legal.includes(drawn) ? drawn : legal[legal.length - 1];
    if (index === undefined) throw new GameError('没有合法的超时出牌');
    game.discardSlot = index;
    game._reply[state.seatOrder.indexOf(seat)] = { dapai: game.discardNotation(seat, index) };
    if (game._status === 'fulou') game.reply_fulou();
    else game.reply_zimo();
  } else {
    for (const seat of state.pending)
      if (!state.replies[seat]) game._reply[state.seatOrder.indexOf(seat)] = {};
    if (game._status === 'dapai') game.reply_dapai();
    else game.reply_gang();
  }
  state.pending = [];
  state.replies = {};
  state.deadline = null;
  game.settle();
  return game.save();
}

export function fourView(state: FourState, seat: FourSeat, reveal = false): FourView {
  const game = new GameAdapter(state, state.startedAt),
    model = game._model;
  const round = state.replay[state.replay.length - 1];
  const ended = state.phase === 'roundEnd' || state.phase === 'matchEnd';
  return {
    mode: state.mode,
    config: { ...state.config },
    phase: state.phase,
    me: seat,
    players: game
      .players(reveal || state.phase === 'matchEnd', seat)
      .map((player) =>
        ended && state.result?.tenpai.includes(player.seat)
          ? { ...player, hand: [...state.hands[player.seat]] }
          : player,
      ) as FourView['players'],
    seatOrder: [...state.seatOrder],
    dealer: round.dealer,
    nextDealer: game.nextDealer(),
    turn: ended || model.lunban < 0 ? null : game.stable(model.lunban),
    round: state.round,
    handNumber: round.handNumber,
    roundWind: round.wind as FourView['roundWind'],
    honba: ended ? round.honba : model.changbang,
    riichiPot: model.lizhibang,
    remaining: model.shan.paishu,
    doraIndicators: model.shan.baopai,
    deadline: state.deadline,
    eventId: state.eventId,
    lastEvent: state.lastEvent,
    challenge: clone(state.challenge),
    result: clone(state.result),
    matchResult: clone(state.matchResult),
    actions: game.actions(seat),
  };
}
