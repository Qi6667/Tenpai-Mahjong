import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync, gunzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createFourApi, FOUR_MODES, fourModeFromPath } from '../src/server/four-api';
import { D1Store, MemoryStore, type Database } from '../src/server/store';
import type { FourMode } from '../src/game/four/types';

function tables() {
  let now = 1_800_000_000_000;
  const stores = Object.fromEntries(FOUR_MODES.map((mode) => [mode, new MemoryStore()])) as Record<
    FourMode,
    MemoryStore
  >;
  const apis = Object.fromEntries(
    FOUR_MODES.map((mode) => [mode, createFourApi(stores[mode], mode, () => now)]),
  );
  async function request(
    mode: FourMode,
    route: string,
    body?: unknown,
    token?: string,
    cookie?: string,
  ) {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (cookie) headers.Cookie = cookie;
    const response = await apis[mode](
      new Request(`https://test/api/modes/${mode}${route}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    return {
      status: response.status,
      body: (await response.json()) as any,
      headers: response.headers,
    };
  }
  async function seats(mode: FourMode, options: Record<string, unknown> = {}) {
    const joined = [];
    for (let i = 0; i < 4; i++) {
      const response = await request(mode, '/join', { name: `玩家${i}`, ...options });
      assert.equal(response.status, 200);
      joined.push(response.body);
    }
    return joined;
  }
  return {
    stores,
    request,
    seats,
    advance: (ms: number) => {
      now += ms;
    },
  };
}
async function readRoom(store: MemoryStore) {
  const row = (await store.read())!;
  const stored = JSON.parse(row.data);
  const room =
    stored.encoding === 'gzip-base64'
      ? JSON.parse(gunzipSync(Buffer.from(stored.payload, 'base64')).toString())
      : stored;
  return { row, room };
}
async function editRoom(store: MemoryStore, edit: (room: any) => void) {
  const { row, room } = await readRoom(store);
  edit(room);
  const data = JSON.stringify({
    encoding: 'gzip-base64',
    payload: gzipSync(JSON.stringify(room)).toString('base64'),
  });
  assert.equal(await store.compareAndSet(row.revision, { revision: row.revision + 1, data }), true);
  return room;
}
async function finish(store: MemoryStore) {
  // The room API treats engine state as an opaque settled record. Supply such
  // a record to isolate rematch/archival behavior from gameplay simulation.
  return editRoom(store, (room) => {
    const game = room.game;
    game.phase = 'matchEnd';
    game.deadline = null;
    game.pending = [];
    game.replies = {};
    game.endedAt = game.startedAt + 1000;
    const model = game.core._model;
    model.defen = [47000, 22000, 17000, 14000];
    game.matchResult = {
      reason: 'scheduled',
      winners: [game.seatOrder[0]],
      winningTeam: null,
      teamScores: null,
      ranks: game.seatOrder.map((_: unknown, index: number) => index + 1),
      message: '对局结束',
    };
    game.result = {
      reason: 'draw',
      message: '荒牌流局',
      wins: [],
      delta: [0, 0, 0, 0],
      tenpai: [],
    };
    game.replay[0].result = structuredClone(game.result);
  });
}

test('four-player room enforces host configuration, four seats and hidden live information', async () => {
  const { request } = tables();
  const mode = 'standard';
  assert.equal((await request(mode, '/join', { name: 'x', roundLength: 'west' })).status, 400);
  assert.equal((await request(mode, '/join', { name: 'x', thinkingSeconds: 25 })).status, 400);
  const joined = [];
  for (let i = 0; i < 3; i++)
    joined.push(
      (await request(mode, '/join', { name: `玩家${i}`, roundLength: 'east', thinkingSeconds: 30 }))
        .body,
    );
  const action = (token: string, revision: number, action: unknown) =>
    request(mode, '/action', { revision, action }, token);
  assert.equal(
    (await action(joined[0].token, joined[2].view.room.revision, { type: 'start' })).status,
    400,
  );
  const fourth = await request(mode, '/join', {
    name: '玩家3',
    roundLength: 'south',
    thinkingSeconds: 60,
  });
  joined.push(fourth.body);
  assert.equal(fourth.body.view.room.roundLength, 'east');
  assert.equal(fourth.body.view.room.thinkingSeconds, 30);
  const revision = fourth.body.view.room.revision;
  assert.equal((await request(mode, '/join', { name: '第五人' })).status, 409);
  assert.equal(
    (await action(joined[1].token, revision, { type: 'configure', roundLength: 'south' })).status,
    403,
  );
  assert.equal((await action(joined[1].token, revision, { type: 'start' })).status, 403);
  const configured = await action(joined[0].token, revision, {
    type: 'configure',
    roundLength: 'south',
    thinkingSeconds: 40,
  });
  assert.equal(configured.status, 200);
  const started = await action(joined[0].token, configured.body.room.revision, { type: 'start' });
  assert.equal(started.status, 200);
  assert.deepEqual(started.body.game.config, { roundLength: 'south', thinkingSeconds: 40 });
  assert.deepEqual(
    started.body.game.players.map((p: any) => p.score),
    [25000, 25000, 25000, 25000],
  );
  for (let seat = 0; seat < 4; seat++) {
    const state = await request(mode, '/state', undefined, joined[seat].token);
    assert.equal(state.status, 200);
    for (const player of state.body.game.players)
      assert.equal(Array.isArray(player.hand), player.seat === seat);
    const serialized = JSON.stringify(state.body);
    for (const secret of ['core', 'rawWall', 'replay', 'wallOrder', 'archives', 'compressed'])
      assert.equal(serialized.includes(`"${secret}"`), false, `${secret} must remain private`);
    assert.equal(serialized.includes(joined[(seat + 1) % 4].token), false);
  }
  assert.deepEqual((await request(mode, '/replays')).body.matches, []);
  assert.equal(
    (
      await action(joined[0].token, started.body.room.revision, {
        type: 'configure',
        thinkingSeconds: 60,
      })
    ).status,
    403,
  );
  assert.equal(
    (await action(joined[0].token, started.body.room.revision, { type: 'rematch' })).status,
    400,
  );
});

test('mode sessions and durable rooms are isolated, including cookie restoration', async () => {
  const { request, stores } = tables();
  assert.equal(fourModeFromPath('/api/modes/team/state'), 'team');
  assert.equal(fourModeFromPath('/api/modes/teammate/state'), null);
  assert.equal(fourModeFromPath('/api/modes/unknown/state'), null);
  const standard = await request('standard', '/join', { name: '标准房玩家' });
  const team = await request('team', '/join', { name: '队伍房玩家' });
  const challenge = await request('challenge', '/join', { name: '闯关房玩家' });
  const cookie = standard.headers.get('Set-Cookie')!;
  assert.match(cookie, /^tenpai_standard_session=/);
  assert.match(cookie, /Path=\/api\/modes\/standard;/);
  assert.match(cookie, /HttpOnly; SameSite=Lax/);
  assert.match(cookie, /Secure/);
  assert.equal(
    (await request('standard', '/state', undefined, undefined, cookie.split(';')[0])).status,
    200,
  );
  assert.equal(
    (await request('team', '/state', undefined, undefined, cookie.split(';')[0])).status,
    401,
  );
  assert.equal((await request('team', '/state', undefined, standard.body.token)).status, 401);
  assert.equal((await request('standard', '/state', undefined, team.body.token)).status, 401);
  assert.notEqual(team.body.token, challenge.body.token);
  const saved = (await stores.standard.read())!;
  const restored = new MemoryStore();
  await restored.compareAndSet(null, saved);
  const response = await createFourApi(
    restored,
    'standard',
    () => 1_800_000_000_000,
  )(
    new Request('https://test/api/modes/standard/state', {
      headers: { Cookie: cookie.split(';')[0] },
    }),
  );
  assert.equal(response.status, 200);
  assert.equal(((await response.json()) as any).room.players[0].name, '标准房玩家');
  assert.deepEqual(JSON.parse(saved.data).encoding, 'gzip-base64');
  await request('standard', '/leave', {}, standard.body.token);
  assert.equal((await request('standard', '/lobby')).body.occupied, 0);
  assert.equal((await request('team', '/lobby')).body.occupied, 1);
  assert.equal((await request('challenge', '/lobby')).body.occupied, 1);
});

test('production D1 namespaces isolate all mode records and heartbeats from the existing duel', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('drizzle/0000_duel_room.sql', 'utf8'));
  const adapter: Database = {
    prepare(sql) {
      let args: any[] = [];
      const statement = {
        bind(...values: unknown[]) {
          args = values;
          return statement;
        },
        async first<T>() {
          return (db.prepare(sql).get(...args) as T) ?? null;
        },
        async run() {
          return { meta: { changes: Number(db.prepare(sql).run(...args).changes) } };
        },
      };
      return statement;
    },
  };
  try {
    const duel = new D1Store(adapter);
    await duel.compareAndSet(null, { revision: 0, data: 'published-duel' });
    await duel.touch('same-token', 100);
    for (const [index, mode] of FOUR_MODES.entries()) {
      const store = new D1Store(adapter, mode);
      assert.equal(await store.read(), null);
      assert.equal(await store.lastSeen('same-token'), null);
      assert.equal(await store.compareAndSet(null, { revision: 0, data: mode }), true);
      await store.touch('same-token', 200 + index);
    }
    assert.equal((await duel.read())!.data, 'published-duel');
    assert.equal(await duel.lastSeen('same-token'), 100);
    for (const [index, mode] of FOUR_MODES.entries()) {
      const restored = new D1Store(adapter, mode);
      assert.equal((await restored.read())!.data, mode);
      assert.equal(await restored.lastSeen('same-token'), 200 + index);
    }
    await new D1Store(adapter, 'team').forget('same-token');
    assert.equal(await new D1Store(adapter, 'team').lastSeen('same-token'), null);
    assert.equal(await duel.lastSeen('same-token'), 100);
    assert.equal(await new D1Store(adapter, 'standard').lastSeen('same-token'), 200);
  } finally {
    db.close();
  }
});

test('team and challenge rooms use fixed settings and adjacent randomized teams', async () => {
  const { request, seats } = tables();
  for (const mode of ['team', 'challenge'] as const) {
    const joined = await seats(mode, { roundLength: 'east', thinkingSeconds: 20 });
    const revision = joined[3].view.room.revision;
    assert.equal(joined[3].view.room.thinkingSeconds, 60);
    assert.equal(
      (
        await request(
          mode,
          '/action',
          { revision, action: { type: 'configure', thinkingSeconds: 30 } },
          joined[0].token,
        )
      ).status,
      400,
    );
    const started = await request(
      mode,
      '/action',
      { revision, action: { type: 'start' } },
      joined[0].token,
    );
    assert.equal(started.status, 200);
    assert.equal(started.body.game.roundWind, '東');
    assert.equal(started.body.game.config.thinkingSeconds, 60);
    const order = started.body.game.seatOrder;
    for (const team of [0, 1]) {
      const members = order
        .map((seat: number, index: number) => ({ seat, index }))
        .filter(({ seat }: { seat: number }) => started.body.game.players[seat].team === team);
      assert.equal(members.length, 2);
      assert.ok([1, 3].includes(Math.abs(members[0].index - members[1].index)));
    }
  }
});

test('deadline polling commits automatic tsumogiri before rejecting a stale action', async () => {
  const { request, seats, advance, stores } = tables();
  const joined = await seats('standard');
  const started = await request(
    'standard',
    '/action',
    { revision: joined[3].view.room.revision, action: { type: 'start' } },
    joined[0].token,
  );
  const dealer = started.body.game.dealer;
  const oldRevision = started.body.room.revision;
  advance(20000);
  const late = await request(
    'standard',
    '/action',
    { revision: oldRevision, action: { type: 'discard', index: 13 } },
    joined[dealer].token,
  );
  assert.equal(late.status, 409);
  const state = await request('standard', '/state', undefined, joined[dealer].token);
  assert.equal(state.body.game.players[dealer].river.length, 1);
  assert.equal(state.body.game.players[dealer].river[0].tsumogiri, true);
  assert.ok(state.body.room.revision > oldRevision);
  const saved = await stores.standard.read();
  const illegal = await request(
    'standard',
    '/action',
    { revision: state.body.room.revision, action: { type: 'discard', index: -1 } },
    joined[dealer].token,
  );
  assert.equal(illegal.status, 400);
  assert.deepEqual(await stores.standard.read(), saved);
});

test('four-player rematch preserves completed replays and configured rules in one CAS', async () => {
  const { request, seats, stores, advance } = tables();
  const joined = await seats('standard', { roundLength: 'east', thinkingSeconds: 40 });
  await request(
    'standard',
    '/action',
    { revision: joined[3].view.room.revision, action: { type: 'start' } },
    joined[0].token,
  );
  const oldRoom = await finish(stores.standard);
  const ended = await request('standard', '/state', undefined, joined[0].token);
  const revision = ended.body.room.revision;
  const before = await stores.standard.read();
  assert.equal(
    (
      await request(
        'standard',
        '/action',
        { revision, action: { type: 'rematch' } },
        joined[1].token,
      )
    ).status,
    403,
  );
  assert.deepEqual(await stores.standard.read(), before);
  const originalCas = stores.standard.compareAndSet.bind(stores.standard);
  stores.standard.compareAndSet = async () => false;
  assert.equal(
    (
      await request(
        'standard',
        '/action',
        { revision, action: { type: 'rematch' } },
        joined[0].token,
      )
    ).status,
    409,
  );
  assert.deepEqual(
    await stores.standard.read(),
    before,
    'failed replacement cannot lose the ended game or replay',
  );
  stores.standard.compareAndSet = originalCas;
  advance(2000);
  const results = await Promise.all(
    [0, 1].map(() =>
      request('standard', '/action', { revision, action: { type: 'rematch' } }, joined[0].token),
    ),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const fresh = results.find((r) => r.status === 200)!.body;
  assert.equal(fresh.room.status, 'playing');
  assert.equal(fresh.game.phase, 'discard');
  assert.equal(fresh.game.round, 1);
  assert.deepEqual(
    fresh.game.players.map((p: any) => p.name),
    joined.map((p) => p.view.room.players[p.seat].name),
  );
  assert.deepEqual(
    fresh.game.players.map((p: any) => p.score),
    [25000, 25000, 25000, 25000],
  );
  assert.deepEqual(fresh.game.config, { roundLength: 'east', thinkingSeconds: 40 });
  const persisted = (await readRoom(stores.standard)).room;
  assert.notEqual(persisted.currentMatchId, oldRoom.currentMatchId);
  assert.deepEqual(
    persisted.players.map((p: any) => p.token),
    joined.map((p) => p.token),
  );
  const matches = (await request('standard', '/replays')).body.matches;
  assert.equal(matches.length, 1);
  assert.equal(matches[0].id, oldRoom.currentMatchId);
  assert.deepEqual(matches[0].rounds, oldRoom.game.replay);
  assert.deepEqual(
    matches[0].scores,
    oldRoom.game.names.map(
      (_: string, seat: number) =>
        oldRoom.game.core._model.defen[oldRoom.game.seatOrder.indexOf(seat)],
    ),
  );
  assert.deepEqual((await request('team', '/replays')).body.matches, []);
  const restored = createFourApi(stores.standard, 'standard', () => 1_800_000_002_000);
  const replay = await restored(new Request('https://test/api/modes/standard/replays'));
  assert.deepEqual(((await replay.json()) as any).matches, matches);
});

test('forfeit exposes completed rounds only, rejects rematch, and retains history across reset', async () => {
  const { request, seats, stores } = tables();
  const joined = await seats('team');
  await request(
    'team',
    '/action',
    { revision: joined[3].view.room.revision, action: { type: 'start' } },
    joined[0].token,
  );
  const fixture = await editRoom(stores.team, (room) => {
    const completed = structuredClone(room.game.replay[0]);
    completed.result = {
      reason: 'draw',
      message: '荒牌流局',
      wins: [],
      delta: [0, 0, 0, 0],
      tenpai: [],
    };
    room.game.replay.unshift(completed);
    room.game.replay[1].round = 2;
    room.game.round = 2;
  });
  const before = await stores.team.read();
  const originalCas = stores.team.compareAndSet.bind(stores.team);
  stores.team.compareAndSet = async () => false;
  assert.equal((await request('team', '/leave', {}, joined[2].token)).status, 409);
  assert.deepEqual(await stores.team.read(), before);
  assert.deepEqual((await request('team', '/replays')).body.matches, []);
  stores.team.compareAndSet = originalCas;
  assert.equal((await request('team', '/leave', {}, joined[2].token)).status, 200);
  const state = await request('team', '/state', undefined, joined[0].token);
  const forfeit = state.body.room.forfeit;
  assert.equal(state.body.room.status, 'aborted');
  assert.equal(forfeit.loser, 2);
  assert.equal(forfeit.losingTeam, fixture.game.teams[2]);
  assert.ok(
    forfeit.winners.every((seat: number) => fixture.game.teams[seat] !== fixture.game.teams[2]),
  );
  assert.equal(forfeit.winners.length, 2);
  const matches = (await request('team', '/replays')).body.matches;
  assert.equal(matches.length, 1);
  assert.equal(matches[0].reason, 'forfeit');
  assert.equal(matches[0].omittedRound, 2);
  assert.equal(matches[0].rounds.length, 1);
  assert.deepEqual(matches[0].rounds[0], fixture.game.replay[0]);
  const revision = state.body.room.revision;
  assert.equal(
    (await request('team', '/action', { revision, action: { type: 'rematch' } }, joined[0].token))
      .status,
    400,
  );
  const reset = await request(
    'team',
    '/action',
    { revision, action: { type: 'reset' } },
    joined[0].token,
  );
  assert.equal(reset.body.game, null);
  assert.equal(reset.body.room.status, 'waiting');
  assert.deepEqual((await request('team', '/replays')).body.matches, matches);
  for (const seat of [0, 1, 3]) await request('team', '/leave', {}, joined[seat].token);
  assert.deepEqual((await request('team', '/replays')).body.matches, matches);
});

test('only the latest five completed matches survive rematches and durable restoration', async () => {
  const { request, seats, stores } = tables();
  const joined = await seats('standard');
  await request(
    'standard',
    '/action',
    { revision: joined[3].view.room.revision, action: { type: 'start' } },
    joined[0].token,
  );
  const ids: string[] = [];
  for (let i = 0; i < 6; i++) {
    const room = await finish(stores.standard);
    ids.unshift(room.currentMatchId);
    const ended = await request('standard', '/state', undefined, joined[0].token);
    const fresh = await request(
      'standard',
      '/action',
      { revision: ended.body.room.revision, action: { type: 'rematch' } },
      joined[0].token,
    );
    assert.equal(fresh.status, 200);
  }
  const saved = (await stores.standard.read())!;
  const restored = new MemoryStore();
  await restored.compareAndSet(null, saved);
  const response = await createFourApi(
    restored,
    'standard',
    () => 1_800_000_000_000,
  )(new Request('https://test/api/modes/standard/replays'));
  const matches = ((await response.json()) as any).matches;
  assert.deepEqual(
    matches.map((match: any) => match.id),
    ids.slice(0, 5),
  );
  assert.equal(new Set(ids).size, 6);
});
