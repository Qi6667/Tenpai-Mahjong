import { actFour, advanceFourTimeout, createFourMatch, fourView } from '../game/four/engine';
import type {
  FourAction,
  FourConfig,
  FourMode,
  FourNames,
  FourReplayMatch,
  FourSeat,
  FourState,
  FourThinkingSeconds,
} from '../game/four/types';
import type {
  FourForfeit,
  FourLobby,
  FourRoomInfo,
  FourRoomPlayer,
  FourSnapshot,
} from '../client/four-contracts';
import type { RoomStore } from './store';

interface Occupant {
  token: string;
  name: string;
  seat: FourSeat;
  joinedAt: number;
}
interface Room extends FourConfig {
  mode: FourMode;
  players: [Occupant | null, Occupant | null, Occupant | null, Occupant | null];
  hostSeat: FourSeat;
  game: FourState | null;
  aborted: boolean;
  forfeit: FourForfeit | null;
  currentMatchId: string | null;
  archives: { id: string; compressed: string }[];
}
class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const SEATS: FourSeat[] = [0, 1, 2, 3];
const REPLAY_LIMIT = 5;
const MAX_BODY = 4096;
export const FOUR_MODES: FourMode[] = ['standard', 'team', 'challenge'];
export function fourModeFromPath(pathname: string): FourMode | null {
  const part = pathname.match(/^\/api\/modes\/(standard|team|challenge)(?:\/|$)/)?.[1];
  return part ? (part as FourMode) : null;
}
function emptyRoom(mode: FourMode, archives: Room['archives'] = []): Room {
  return {
    mode,
    players: [null, null, null, null],
    hostSeat: 0,
    roundLength: 'south',
    thinkingSeconds: mode === 'standard' ? 20 : 60,
    game: null,
    aborted: false,
    forfeit: null,
    currentMatchId: null,
    archives,
  };
}
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
function tokenOf(request: Request, mode: FourMode) {
  const bearer = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (bearer) return bearer;
  const key = `tenpai_${mode}_session=`;
  const cookie = request.headers
    .get('Cookie')
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(key));
  if (!cookie) return '';
  try {
    return decodeURIComponent(cookie.slice(key.length));
  } catch {
    return '';
  }
}
function sessionResponse(
  value: unknown,
  request: Request,
  mode: FourMode,
  token: string,
  clear = false,
) {
  const response = json(value);
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  response.headers.set(
    'Set-Cookie',
    `tenpai_${mode}_session=${clear ? '' : encodeURIComponent(token)}; Path=/api/modes/${mode}; HttpOnly; SameSite=Lax; Max-Age=${clear ? 0 : 30 * 24 * 60 * 60}${secure}`,
  );
  return response;
}
function roundLengthOf(value: unknown): FourConfig['roundLength'] {
  if (value !== 'east' && value !== 'south') throw new HttpError(400, '请选择东风场或南风场。');
  return value;
}
function thinkingOf(value: unknown): FourThinkingSeconds {
  if (![20, 30, 40, 60].includes(value as number))
    throw new HttpError(400, '思考时间须为 20、30、40 或 60 秒。');
  return value as FourThinkingSeconds;
}
async function pack(value: unknown): Promise<string> {
  const stream = new Blob([JSON.stringify(value)])
    .stream()
    .pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 32768)
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(binary);
}
async function unpack<T>(compressed: string): Promise<T> {
  const binary = atob(compressed);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  return JSON.parse(await new Response(stream).text()) as T;
}

/** Each mode has its own store, session namespace and atomic room revision. */
export function createFourApi(store: RoomStore, mode: FourMode, clock = Date.now) {
  const prefix = `/api/modes/${mode}`;
  async function load() {
    const row = await store.read();
    if (!row) return { room: emptyRoom(mode), revision: null };
    const stored = JSON.parse(row.data) as Room | { encoding: 'gzip-base64'; payload: string };
    const room = 'encoding' in stored ? await unpack<Room>(stored.payload) : stored;
    return { room, revision: row.revision };
  }
  async function save(room: Room, revision: number | null) {
    const next = (revision ?? -1) + 1;
    // Full board positions in the private live replay can grow beyond a D1 text
    // value's size limit. Compress them as well as the completed archives.
    const data = JSON.stringify({ encoding: 'gzip-base64', payload: await pack(room) });
    if (!(await store.compareAndSet(revision, { revision: next, data })))
      throw new HttpError(409, '牌桌刚刚更新，请同步最新状态。');
    return next;
  }
  const statusOf = (room: Room): FourRoomInfo['status'] =>
    room.aborted
      ? 'aborted'
      : room.game?.phase === 'matchEnd'
        ? 'ended'
        : room.game
          ? 'playing'
          : 'waiting';
  async function players(room: Room): Promise<FourRoomPlayer[]> {
    const now = clock();
    return Promise.all(
      room.players
        .filter((p): p is Occupant => !!p)
        .map(async (p) => ({
          seat: p.seat,
          name: p.name,
          connected: now - ((await store.lastSeen(p.token)) ?? p.joinedAt) < 15_000,
        })),
    );
  }
  async function view(room: Room, revision: number | null, seat: FourSeat): Promise<FourSnapshot> {
    return {
      room: {
        mode,
        players: await players(room),
        revision: revision ?? 0,
        status: statusOf(room),
        hostSeat: room.hostSeat,
        seat,
        roundLength: room.roundLength,
        thinkingSeconds: room.thinkingSeconds,
        forfeit: room.forfeit,
      },
      // Reveal only a fully finished match; an abandoned hand stays private.
      game: room.game ? fourView(room.game, seat, room.game.phase === 'matchEnd') : null,
    };
  }
  function forfeitOf(game: FourState, loser: FourSeat): FourForfeit {
    const losingTeam = game.teams[loser];
    const winningTeam = losingTeam === null ? null : losingTeam === 0 ? 1 : 0;
    return {
      loser,
      losingTeam,
      winningTeam,
      winners: SEATS.filter((seat) =>
        losingTeam === null ? seat !== loser : game.teams[seat] === winningTeam,
      ),
    };
  }
  async function archive(room: Room, loser?: FourSeat) {
    const game = room.game;
    if (
      !game ||
      !room.currentMatchId ||
      room.archives.some((item) => item.id === room.currentMatchId)
    )
      return false;
    if (loser === undefined && game.phase !== 'matchEnd') return false;
    const forfeit = loser === undefined ? null : forfeitOf(game, loser);
    const unfinished = game.phase !== 'roundEnd' && game.phase !== 'matchEnd';
    const rounds = game.replay.filter((round) => round.result !== null);
    const match: FourReplayMatch = {
      id: room.currentMatchId,
      mode,
      startedAt: game.startedAt,
      endedAt: loser === undefined ? (game.endedAt ?? clock()) : clock(),
      names: game.names,
      seatOrder: game.seatOrder,
      teams: game.teams,
      config: game.config,
      scores: fourView(game, 0, true).players.map((p) => p.score) as [
        number,
        number,
        number,
        number,
      ],
      winners: forfeit?.winners ?? game.matchResult?.winners ?? [],
      winningTeam: forfeit?.winningTeam ?? game.matchResult?.winningTeam ?? null,
      reason: forfeit ? 'forfeit' : (game.matchResult?.reason ?? 'scheduled'),
      forfeit,
      matchResult: game.matchResult,
      incomplete: unfinished || rounds.length !== game.replay.length,
      omittedRound: unfinished ? game.round : null,
      rounds,
    };
    room.archives = [{ id: match.id, compressed: await pack(match) }, ...room.archives].slice(
      0,
      REPLAY_LIMIT,
    );
    return true;
  }
  async function abandon(room: Room, loser: FourSeat) {
    if (!room.game || room.aborted) return;
    if (room.game.phase !== 'matchEnd') {
      room.forfeit = forfeitOf(room.game, loser);
      await archive(room, loser);
    } else await archive(room);
    room.game.deadline = null;
    room.aborted = true;
  }
  function startMatch(room: Room, now: number) {
    room.game = createFourMatch(
      mode,
      room.players.map((p) => p!.name) as FourNames,
      { roundLength: room.roundLength, thinkingSeconds: room.thinkingSeconds },
      now,
    );
    room.currentMatchId = crypto.randomUUID();
    room.forfeit = null;
    room.aborted = false;
  }
  async function expire() {
    for (let attempt = 0; attempt < 5; attempt++) {
      const { room, revision } = await load();
      let changed = await archive(room);
      const removed: string[] = [];
      const active = room.game && room.game.phase !== 'matchEnd' && !room.aborted;
      const timeout = active ? 24 * 60 * 60_000 : 30 * 60_000;
      const now = clock();
      for (const p of room.players) {
        if (!p) continue;
        if (now - ((await store.lastSeen(p.token)) ?? p.joinedAt) <= timeout) continue;
        await abandon(room, p.seat);
        room.players[p.seat] = null;
        removed.push(p.token);
        changed = true;
      }
      if (!changed) return;
      if (removed.length) {
        const present = room.players.find((p) => p !== null);
        if (!present) Object.assign(room, emptyRoom(mode, room.archives));
        else if (!room.players[room.hostSeat]) room.hostSeat = present.seat;
      }
      try {
        await save(room, revision);
      } catch (error) {
        if (error instanceof HttpError && error.status === 409) continue;
        throw error;
      }
      await Promise.all(removed.map((token) => store.forget(token)));
      return;
    }
    throw new HttpError(409, '房间正在更新，请稍后再试。');
  }
  async function loadCurrent() {
    for (let attempt = 0; attempt < 5; attempt++) {
      const loaded = await load();
      const now = clock();
      const game = loaded.room.game;
      if (
        !game ||
        loaded.room.aborted ||
        game.phase === 'matchEnd' ||
        game.deadline === null ||
        game.deadline > now
      )
        return { ...loaded, now, timedOut: false };
      // The adapter mutates its input, so compare captured markers, not identity.
      const before = `${game.eventId}/${game.phase}/${game.deadline}/${game.pending.join(',')}`;
      loaded.room.game = advanceFourTimeout(game, now);
      const after = loaded.room.game;
      if (before === `${after.eventId}/${after.phase}/${after.deadline}/${after.pending.join(',')}`)
        return { ...loaded, now, timedOut: false };
      await archive(loaded.room);
      try {
        const revision = await save(loaded.room, loaded.revision);
        return { room: loaded.room, revision, now, timedOut: true };
      } catch (error) {
        if (!(error instanceof HttpError) || error.status !== 409) throw error;
      }
    }
    throw new HttpError(409, '牌桌正在同步超时操作，请稍后再试。');
  }
  async function bodyOf(request: Request) {
    const raw = await request.text();
    if (raw.length > MAX_BODY) throw new HttpError(413, '请求内容过长。');
    let body: unknown;
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      throw new HttpError(400, '请求内容无法读取。');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body))
      throw new HttpError(400, '请求内容无效。');
    return body as Record<string, unknown>;
  }
  function configure(room: Room, action: Record<string, unknown>) {
    if (mode !== 'standard') {
      // Team and challenge deliberately expose no mutable rule settings.
      if (action.roundLength !== undefined || action.thinkingSeconds !== undefined)
        throw new HttpError(400, '团队与闯关模式使用固定规则。');
      return;
    }
    if (action.roundLength !== undefined) room.roundLength = roundLengthOf(action.roundLength);
    if (action.thinkingSeconds !== undefined)
      room.thinkingSeconds = thinkingOf(action.thinkingSeconds);
  }

  return async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const route = url.pathname.slice(prefix.length);
    try {
      if (
        !url.pathname.startsWith(prefix + '/') ||
        !['/lobby', '/join', '/state', '/action', '/leave', '/replays'].includes(route)
      )
        throw new HttpError(404, '没有这个牌桌接口。');
      const expectedMethod = ['/lobby', '/state', '/replays'].includes(route) ? 'GET' : 'POST';
      if (request.method !== expectedMethod) throw new HttpError(405, '请求方式不支持。');
      if (request.method === 'POST') {
        const origin = request.headers.get('Origin');
        if (origin && origin !== url.origin) throw new HttpError(403, '请从牌桌页面操作。');
        if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BODY)
          throw new HttpError(413, '请求内容过长。');
      }
      const token = tokenOf(request, mode);
      if (token) {
        const current = await load();
        if (current.room.players.some((p) => p?.token === token)) await store.touch(token, clock());
      }
      await expire();
      let current = await loadCurrent();
      let { room, revision } = current;
      let timedOut = current.timedOut;
      if (route === '/replays')
        return json({
          matches: await Promise.all(
            room.archives
              .slice(0, REPLAY_LIMIT)
              .map((item) => unpack<FourReplayMatch>(item.compressed)),
          ),
        });
      if (route === '/lobby') {
        const listed = await players(room);
        const lobby: FourLobby = {
          mode,
          players: listed,
          occupied: listed.length,
          capacity: 4,
          hostSeat: room.hostSeat,
          revision: revision ?? 0,
          status: statusOf(room),
          roundLength: room.roundLength,
          thinkingSeconds: room.thinkingSeconds,
        };
        return json(lobby);
      }
      const body = request.method === 'POST' ? await bodyOf(request) : {};
      if (request.method === 'POST') {
        // Reading a request body yields; use an authoritative new transaction time.
        current = await loadCurrent();
        room = current.room;
        revision = current.revision;
        timedOut ||= current.timedOut;
      }
      if (route === '/join') {
        const existing = room.players.find((p) => p?.token === token);
        if (existing)
          return sessionResponse(
            { token, seat: existing.seat, view: await view(room, revision, existing.seat) },
            request,
            mode,
            token,
          );
        if (room.players.every(Boolean) || room.game || room.aborted)
          throw new HttpError(409, '房间已满或对局尚未结束，请稍后再尝试。');
        const name = typeof body.name === 'string' ? body.name.trim().slice(0, 16) : '';
        if (!name) throw new HttpError(400, '请先填写你的称呼。');
        const seat = room.players.findIndex((p) => !p) as FourSeat;
        if (!room.players.some(Boolean)) {
          if (mode === 'standard') configure(room, body);
          room.hostSeat = seat;
        }
        const newToken = crypto.randomUUID();
        room.players[seat] = { token: newToken, name, seat, joinedAt: clock() };
        const next = await save(room, revision);
        await store.touch(newToken, clock());
        return sessionResponse(
          { token: newToken, seat, view: await view(room, next, seat) },
          request,
          mode,
          newToken,
        );
      }
      const player = room.players.find((p) => p?.token === token);
      if (!player) {
        if (route === '/leave') return sessionResponse({ ok: true }, request, mode, '', true);
        throw new HttpError(401, '座位已释放，请重新进入房间。');
      }
      const seat = player.seat;
      if (route === '/state')
        return sessionResponse(await view(room, revision, seat), request, mode, token);
      if (route === '/leave') {
        await abandon(room, seat);
        room.players[seat] = null;
        const present = room.players.find((p) => p !== null);
        if (!present) Object.assign(room, emptyRoom(mode, room.archives));
        else if (room.hostSeat === seat) room.hostSeat = present.seat;
        await save(room, revision);
        await store.forget(token);
        return sessionResponse({ ok: true }, request, mode, '', true);
      }
      if (timedOut) throw new HttpError(409, '思考时间已到，已自动操作，请同步最新状态。');
      if (body.revision !== revision) throw new HttpError(409, '牌桌已更新，请同步最新状态。');
      const action = body.action as Record<string, unknown> | undefined;
      if (
        !action ||
        typeof action !== 'object' ||
        Array.isArray(action) ||
        typeof action.type !== 'string'
      )
        throw new HttpError(400, '请选择有效操作。');
      if (action.type === 'reset') {
        if (room.game?.phase !== 'matchEnd' && !room.aborted)
          throw new HttpError(400, '当前牌局仍在进行。');
        if (seat !== room.hostSeat) throw new HttpError(403, '由房主开启新的比赛。');
        await archive(room);
        room.game = null;
        room.aborted = false;
        room.forfeit = null;
        room.currentMatchId = null;
      } else if (action.type === 'rematch') {
        if (seat !== room.hostSeat) throw new HttpError(403, '由房主重新开局。');
        if (room.aborted || room.game?.phase !== 'matchEnd' || !room.players.every(Boolean))
          throw new HttpError(400, '整场对局正常结束且四位玩家全部在座后才能重新开局。');
        await archive(room);
        startMatch(room, current.now);
      } else if (action.type === 'configure') {
        if (room.game || room.aborted || seat !== room.hostSeat)
          throw new HttpError(403, '由房主在开局前设置规则。');
        configure(room, action);
      } else if (action.type === 'start') {
        if (seat !== room.hostSeat) throw new HttpError(403, '请等待房主开始。');
        if (room.game || room.aborted || !room.players.every(Boolean))
          throw new HttpError(400, '需要四位玩家入座后才能开始。');
        startMatch(room, current.now);
      } else {
        if (!room.game || room.aborted) throw new HttpError(400, '牌局尚未开始或已中止。');
        room.game = actFour(room.game, seat, action as FourAction, current.now);
      }
      await archive(room);
      const next = await save(room, revision);
      return json(await view(room, next, seat));
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      if (error instanceof Error && error.name === 'GameError')
        return json({ error: error.message }, 400);
      console.error('Four-player API failed', error instanceof Error ? error.message : 'unknown');
      return json({ error: '牌桌暂时无法响应，请稍后再试。' }, 500);
    }
  };
}
