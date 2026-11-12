import { act, createMatch, publicView } from '../game/engine';
import type { GameAction, GameState, Seat } from '../game/types';
import type { RoomStore } from './store';

interface Occupant {
  token: string;
  name: string;
  seat: Seat;
  joinedAt: number;
}
interface Room {
  players: (Occupant | null)[];
  durationMinutes: number;
  hostSeat: Seat;
  game: GameState | null;
  aborted: boolean;
}
class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const emptyRoom = (): Room => ({
  players: [null, null],
  durationMinutes: 30,
  hostSeat: 0,
  game: null,
  aborted: false,
});
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
const tokenOf = (request: Request) =>
  request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
const durationOf = (value: unknown) => {
  if (!Number.isInteger(value) || Number(value) < 5 || Number(value) > 180) {
    throw new HttpError(400, '总限时应为 5–180 分钟的整数。');
  }
  return Number(value);
};

export function createApi(store: RoomStore, clock = Date.now) {
  async function load() {
    const row = await store.read();
    return {
      room: row ? (JSON.parse(row.data) as Room) : emptyRoom(),
      revision: row?.revision ?? null,
    };
  }
  async function save(room: Room, revision: number | null) {
    const next = (revision ?? -1) + 1;
    if (!(await store.compareAndSet(revision, { revision: next, data: JSON.stringify(room) }))) {
      throw new HttpError(409, '牌桌刚刚更新，请稍后再试。');
    }
    return next;
  }
  async function players(room: Room) {
    return Promise.all(
      room.players
        .filter((p): p is Occupant => !!p)
        .map(async (p) => ({
          name: p.name,
          seat: p.seat,
          connected: clock() - ((await store.lastSeen(p.token)) ?? p.joinedAt) < 15_000,
        })),
    );
  }
  async function view(room: Room, revision: number | null, seat: Seat) {
    return {
      room: {
        players: await players(room),
        revision: revision ?? 0,
        status: room.aborted ? 'aborted' : room.game ? 'playing' : 'waiting',
        durationMinutes: room.durationMinutes,
        hostSeat: room.hostSeat,
        seat,
      },
      game: room.game ? publicView(room.game, seat) : null,
    };
  }
  async function expire() {
    // Both abandoned seats are eventually released; an active opponent gets an explicit abort.
    const { room, revision } = await load();
    let changed = false;
    const removed: string[] = [];
    for (const player of room.players) {
      if (!player) continue;
      const seen = (await store.lastSeen(player.token)) ?? player.joinedAt;
      const timeout = room.game && !room.aborted ? 300_000 : 90_000;
      if (clock() - seen > timeout) {
        room.players[player.seat] = null;
        removed.push(player.token);
        changed = true;
      }
    }
    if (!changed) return;
    if (room.game) room.aborted = true;
    const present = room.players.find((p) => p !== null);
    if (!present) Object.assign(room, emptyRoom());
    else room.hostSeat = present.seat;
    try {
      await save(room, revision);
    } catch (error) {
      if (error instanceof HttpError && error.status === 409) return;
      throw error;
    }
    await Promise.all(removed.map((t) => store.forget(t)));
  }

  return async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (!['GET', 'POST'].includes(request.method)) throw new HttpError(405, '请求方式不支持。');
      if (request.method === 'POST') {
        const origin = request.headers.get('Origin');
        if (origin && origin !== url.origin) throw new HttpError(403, '请从牌桌页面操作。');
        if (Number(request.headers.get('Content-Length') ?? 0) > 4096)
          throw new HttpError(413, '请求内容过长。');
      }
      const token = tokenOf(request);
      // A returning player refreshes its own lease before vacancy checks.
      if (token) {
        const current = await load();
        if (current.room.players.some((p) => p?.token === token)) await store.touch(token, clock());
      }
      await expire();
      const { room, revision } = await load();
      if (url.pathname === '/api/lobby' && request.method === 'GET') {
        const listed = await players(room);
        return json({
          players: listed,
          occupied: listed.length,
          capacity: 2,
          durationMinutes: room.durationMinutes,
          status: room.aborted ? 'aborted' : room.game ? 'playing' : 'waiting',
          revision: revision ?? 0,
        });
      }
      let body: Record<string, unknown> = {};
      if (request.method === 'POST') {
        const raw = await request.text();
        if (raw.length > 4096) throw new HttpError(413, '请求内容过长。');
        try {
          body = raw ? JSON.parse(raw) : {};
        } catch {
          throw new HttpError(400, '请求内容无法读取。');
        }
        if (!body || typeof body !== 'object' || Array.isArray(body))
          throw new HttpError(400, '请求内容无效。');
      }
      if (url.pathname === '/api/join' && request.method === 'POST') {
        const existing = room.players.find((p) => p?.token === token);
        if (existing)
          return json({
            token,
            seat: existing.seat,
            view: await view(room, revision, existing.seat),
          });
        if (room.players.every(Boolean) || room.game || room.aborted)
          throw new HttpError(409, '房间已满或对局尚未结束，请稍后再尝试。');
        const name = typeof body.name === 'string' ? body.name.trim().slice(0, 16) : '';
        if (!name) throw new HttpError(400, '请先填写你的称呼。');
        const seat = room.players.findIndex((p) => !p) as Seat;
        if (!room.players.some(Boolean)) {
          room.durationMinutes = durationOf(body.durationMinutes ?? 30);
          room.hostSeat = seat;
        }
        const newToken = crypto.randomUUID();
        room.players[seat] = { token: newToken, seat, name, joinedAt: clock() };
        const next = await save(room, revision);
        await store.touch(newToken, clock());
        return json({ token: newToken, seat, view: await view(room, next, seat) });
      }
      const player = room.players.find((p) => p?.token === token);
      if (!player) throw new HttpError(401, '座位已释放，请重新进入房间。');
      const seat = player.seat;
      if (url.pathname === '/api/state' && request.method === 'GET')
        return json(await view(room, revision, seat));
      if (url.pathname === '/api/leave' && request.method === 'POST') {
        room.players[seat] = null;
        const other = room.players.find((p) => p !== null);
        if (!other) Object.assign(room, emptyRoom());
        else {
          room.hostSeat = other.seat;
          if (room.game) room.aborted = true;
        }
        await save(room, revision);
        await store.forget(token);
        return json({ ok: true });
      }
      if (url.pathname === '/api/action' && request.method === 'POST') {
        if (body.revision !== revision) throw new HttpError(409, '牌桌已更新，正在同步最新状态。');
        const action = body.action as Record<string, unknown> | undefined;
        if (!action || typeof action.type !== 'string')
          throw new HttpError(400, '请选择有效操作。');
        if (action.type === 'reset') {
          if (room.game?.phase !== 'matchEnd' && !room.aborted)
            throw new HttpError(400, '当前牌局仍在进行。');
          if (seat !== room.hostSeat) throw new HttpError(403, '由房主开启新的比赛。');
          room.game = null;
          room.aborted = false;
        } else if (action.type === 'configure') {
          if (room.game || seat !== room.hostSeat)
            throw new HttpError(403, '由房主在开局前设置总限时。');
          room.durationMinutes = durationOf(action.durationMinutes);
        } else if (action.type === 'start') {
          if (seat !== room.hostSeat) throw new HttpError(403, '请等待房主开始。');
          if (room.game || room.aborted || !room.players.every(Boolean))
            throw new HttpError(400, '需要两位玩家入座后才能开始。');
          room.game = createMatch(
            [room.players[0]!.name, room.players[1]!.name],
            room.durationMinutes,
            clock(),
          );
        } else {
          if (!room.game || room.aborted) throw new HttpError(400, '牌局尚未开始或已经中止。');
          room.game = act(room.game, seat, action as GameAction, clock());
        }
        const next = await save(room, revision);
        return json(await view(room, next, seat));
      }
      throw new HttpError(404, '没有这个牌桌接口。');
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      if (error instanceof Error && error.name === 'GameError')
        return json({ error: error.message }, 400);
      console.error('Mahjong API failed', error instanceof Error ? error.message : 'unknown');
      return json({ error: '牌桌暂时无法响应，请稍后再试。' }, 500);
    }
  };
}
