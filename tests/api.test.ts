import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createApi } from '../src/server/api';
import { MemoryStore } from '../src/server/store';

function table() {
  let now = 1_800_000_000_000;
  const store = new MemoryStore();
  const api = createApi(store, () => now);
  async function request(
    path: string,
    body?: unknown,
    token?: string,
    options: { cookie?: string; secure?: boolean } = {},
  ) {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (options.cookie) headers.Cookie = options.cookie;
    const response = await api(
      new Request(`${options.secure ? 'https' : 'http'}://test${path}`, {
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
  return {
    request,
    store,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

test('two independent seats, full-room rejection, host settings and hidden information', async () => {
  const { request } = table();
  const a = await request('/api/join', { name: '天', durationMinutes: 45 });
  const b = await request('/api/join', { name: '赤木', durationMinutes: 10 });
  assert.equal(a.status, 200);
  assert.equal(b.body.view.room.durationMinutes, 45);
  assert.notEqual(a.body.token, b.body.token);
  assert.equal((await request('/api/join', { name: '第三人' })).status, 409);
  const revision = b.body.view.room.revision;
  assert.equal(
    (await request('/api/action', { revision, action: { type: 'start' } }, b.body.token)).status,
    403,
  );
  const start = await request('/api/action', { revision, action: { type: 'start' } }, a.body.token);
  assert.equal(start.status, 200);
  assert.equal(start.body.game.players[1].hand, null);
  assert.equal(start.body.game.wall, undefined);
  assert.equal(start.body.game.frozenWaits, undefined);
  assert.equal(JSON.stringify(start.body).includes(b.body.token), false);
  const defense = await request('/api/state', undefined, b.body.token);
  assert.equal(defense.body.game.players[0].hand, null);
  assert.ok(defense.body.game.players[1].hand.length >= 13);
  assert.equal((await request('/api/state')).status, 401);
});

test('simultaneous seat claims cannot overwrite an occupied seat', async () => {
  const { request } = table();
  const results = await Promise.all(['a', 'b', 'c'].map((name) => request('/api/join', { name })));
  const accepted = results.filter((r) => r.status === 200);
  // CAS may reject a concurrent request rather than silently overwriting a seat.
  assert.ok(accepted.length >= 1 && accepted.length <= 2);
  const lobby = await request('/api/lobby');
  assert.equal(lobby.body.occupied, accepted.length);
  assert.equal(new Set(lobby.body.players.map((p: any) => p.seat)).size, accepted.length);
});

test('stale actions are rejected and illegal moves preserve revision', async () => {
  const { request } = table();
  const a = await request('/api/join', { name: 'a' });
  const b = await request('/api/join', { name: 'b' });
  const start = await request(
    '/api/action',
    { revision: b.body.view.room.revision, action: { type: 'start' } },
    a.body.token,
  );
  const revision = start.body.room.revision;
  assert.equal(
    (
      await request(
        '/api/action',
        { revision: revision - 1, action: { type: 'discard', index: 0 } },
        a.body.token,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await request(
        '/api/action',
        { revision, action: { type: 'guess', tile: 'm1' } },
        a.body.token,
      )
    ).status,
    400,
  );
  assert.equal((await request('/api/state', undefined, a.body.token)).body.room.revision, revision);
});

test('resumable seats expire after the longer leases; abandoned active matches can be reset', async () => {
  const { request, advance } = table();
  const a = await request('/api/join', { name: 'a' });
  advance(30 * 60_000 + 1);
  assert.equal((await request('/api/lobby')).body.occupied, 0);
  const b = await request('/api/join', { name: 'b' });
  const c = await request('/api/join', { name: 'c' });
  await request(
    '/api/action',
    { revision: c.body.view.room.revision, action: { type: 'start' } },
    b.body.token,
  );
  advance(24 * 60 * 60_000 + 1);
  const state = await request('/api/state', undefined, b.body.token);
  assert.equal(state.body.room.status, 'aborted');
  assert.equal(state.body.room.players.length, 1);
  const reset = await request(
    '/api/action',
    { revision: state.body.room.revision, action: { type: 'reset' } },
    b.body.token,
  );
  assert.equal(reset.body.game, null);
  assert.equal(reset.body.room.status, 'waiting');
  assert.equal((await request('/api/state', undefined, a.body.token)).status, 401);
});

test('name validation, bounded duration and same-origin mutations', async () => {
  const { request } = table();
  assert.equal((await request('/api/join', { name: '  ' })).status, 400);
  assert.equal((await request('/api/join', { name: 'a', durationMinutes: 0 })).status, 400);
  const api = createApi(new MemoryStore());
  const result = await api(
    new Request('http://test/api/join', {
      method: 'POST',
      headers: { Origin: 'http://elsewhere' },
      body: JSON.stringify({ name: 'a' }),
    }),
  );
  assert.equal(result.status, 403);
});

test('cookie session restores the same full-room seat after reopening without a bearer token', async () => {
  const { request, advance } = table();
  const a = await request('/api/join', { name: 'a' }, undefined, { secure: true });
  const cookieHeader = a.headers.get('Set-Cookie')!;
  const cookie = cookieHeader.split(';')[0]!;
  assert.match(cookieHeader, /^tenpai_session=/);
  for (const attribute of ['HttpOnly', 'SameSite=Lax', 'Path=/', 'Max-Age=2592000', 'Secure'])
    assert.ok(cookieHeader.includes(attribute), attribute);
  const b = await request('/api/join', { name: 'b' });
  advance(5 * 60_000);
  const restored = await request('/api/state', undefined, undefined, { cookie, secure: true });
  assert.equal(restored.status, 200);
  assert.equal(restored.body.room.seat, a.body.seat);
  assert.equal(restored.body.room.players.length, 2);
  assert.equal(
    restored.body.room.players.find((p: any) => p.seat === b.body.seat).connected,
    false,
  );
  assert.equal(restored.headers.get('Set-Cookie'), cookieHeader, 'refreshes the persistent cookie');
  const rejoin = await request('/api/join', {}, undefined, { cookie });
  assert.equal(rejoin.status, 200, 'a full room does not reject its existing member');
  assert.equal(rejoin.body.token, a.body.token);
  assert.equal(rejoin.body.seat, a.body.seat);
  const lobby = await request('/api/lobby');
  assert.equal(lobby.body.occupied, 2);
  assert.equal(JSON.stringify(lobby.body).includes(a.body.token), false);
  assert.equal(JSON.stringify(lobby.body).includes('persistent'), false);
  const start = await request(
    '/api/action',
    {
      revision: restored.body.room.revision,
      action: { type: 'start' },
    },
    undefined,
    { cookie },
  );
  assert.equal(start.status, 200);
  advance(20 * 60_000);
  const active = await request('/api/state', undefined, undefined, { cookie });
  assert.equal(active.status, 200);
  assert.equal(active.body.room.status, 'playing');
  assert.deepEqual(active.body.game.players[0].hand, start.body.game.players[0].hand.slice(0, 13));
  assert.equal(
    active.body.game.players[0].river.length,
    1,
    'seat restoration also settles its expired discard',
  );
  assert.equal(active.body.game.players[0].river[0].tile, start.body.game.players[0].hand[13]);
});

test('explicit leave expires the cookie and immediately frees the waiting seat', async () => {
  const { request } = table();
  const a = await request('/api/join', { name: 'a' });
  assert.equal(a.headers.get('Set-Cookie')!.includes('Secure'), false, 'local HTTP remains usable');
  const cookie = a.headers.get('Set-Cookie')!.split(';')[0]!;
  const left = await request('/api/leave', {}, undefined, { cookie });
  assert.equal(left.status, 200);
  assert.match(left.headers.get('Set-Cookie')!, /tenpai_session=;/);
  assert.match(left.headers.get('Set-Cookie')!, /Max-Age=0/);
  assert.equal((await request('/api/lobby')).body.occupied, 0);
  assert.equal((await request('/api/state', undefined, undefined, { cookie })).status, 401);
  const duplicateLeave = await request('/api/leave', {}, undefined, { cookie });
  assert.equal(duplicateLeave.status, 200);
  assert.match(duplicateLeave.headers.get('Set-Cookie')!, /Max-Age=0/);
});

test('legacy occupied rooms keep their original expiry until authenticated recovery upgrades them', async () => {
  const { request, advance, store } = table();
  const a = await request('/api/join', { name: 'a' });
  const b = await request('/api/join', { name: 'b' });
  const saved = (await store.read())!;
  const legacy = JSON.parse(saved.data);
  delete legacy.redFives;
  legacy.players.forEach((p: any) => delete p.persistent);
  assert.equal(
    await store.compareAndSet(saved.revision, {
      revision: saved.revision + 1,
      data: JSON.stringify(legacy),
    }),
    true,
  );
  const recovered = await request('/api/state', undefined, a.body.token);
  assert.equal(recovered.status, 200);
  assert.equal(recovered.body.room.redFives, true);
  const upgraded = JSON.parse((await store.read())!.data);
  assert.equal(upgraded.players[a.body.seat].persistent, true);
  assert.equal(upgraded.players[b.body.seat].persistent, undefined);
  advance(91_000);
  const lobby = await request('/api/lobby');
  assert.equal(lobby.body.occupied, 1, 'only the unrecovered legacy ghost is released');
  assert.equal((await request('/api/state', undefined, a.body.token)).status, 200);
});

test('host independently configures red fives and duration before starting; second join preserves settings', async () => {
  const { request } = table();
  const a = await request('/api/join', { name: 'a', redFives: false, durationMinutes: 45 });
  assert.equal(a.body.view.room.redFives, false);
  assert.equal((await request('/api/lobby')).body.redFives, false);
  const b = await request('/api/join', { name: 'b', redFives: true, durationMinutes: 5 });
  assert.equal(b.body.view.room.redFives, false);
  assert.equal(b.body.view.room.durationMinutes, 45);
  let revision = b.body.view.room.revision;
  const duration = await request(
    '/api/action',
    {
      revision,
      action: { type: 'configure', durationMinutes: 60 },
    },
    a.body.token,
  );
  assert.equal(duration.status, 200);
  assert.equal(duration.body.room.durationMinutes, 60);
  assert.equal(duration.body.room.redFives, false);
  revision = duration.body.room.revision;
  const red = await request(
    '/api/action',
    {
      revision,
      action: { type: 'configure', redFives: true },
    },
    a.body.token,
  );
  assert.equal(red.status, 200);
  assert.equal(red.body.room.durationMinutes, 60);
  assert.equal(red.body.room.redFives, true);
  revision = red.body.room.revision;
  assert.equal(
    (
      await request(
        '/api/action',
        {
          revision,
          action: { type: 'configure', redFives: 'false' },
        },
        a.body.token,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await request(
        '/api/action',
        {
          revision,
          action: { type: 'configure', redFives: false },
        },
        b.body.token,
      )
    ).status,
    403,
  );
  const noReds = await request(
    '/api/action',
    {
      revision,
      action: { type: 'configure', redFives: false },
    },
    a.body.token,
  );
  const start = await request(
    '/api/action',
    {
      revision: noReds.body.room.revision,
      action: { type: 'start' },
    },
    a.body.token,
  );
  assert.equal(start.status, 200);
  assert.equal(start.body.game.redFives, false);
  assert.equal(
    (
      await request(
        '/api/action',
        {
          revision: start.body.room.revision,
          action: { type: 'configure', redFives: true },
        },
        a.body.token,
      )
    ).status,
    403,
  );
});

test('API rejects forged yakuless tenpai declarations without committing a move', async () => {
  const { request, store } = table();
  const a = await request('/api/join', { name: 'a' });
  const b = await request('/api/join', { name: 'b' });
  await request(
    '/api/action',
    {
      revision: b.body.view.room.revision,
      action: { type: 'start' },
    },
    a.body.token,
  );
  const saved = (await store.read())!;
  const room = JSON.parse(saved.data);
  room.game.firstCycle = false;
  room.game.dora = ['p4'];
  room.game.players[0].hand = ['p1', 'p2', 'p3', 'p0', 'p5', 's4', 's5', 's6', 's6', 's7', 'z2'];
  room.game.players[0].drawnIndex = 10;
  room.game.players[0].melds = [
    {
      type: 'chi',
      tiles: ['m1', 'm2', 'm3'],
      from: 1,
      calledTile: 'm1',
      notation: 'm1-23',
    },
  ];
  const revision = saved.revision + 1;
  assert.equal(
    await store.compareAndSet(saved.revision, { revision, data: JSON.stringify(room) }),
    true,
  );
  const view = await request('/api/state', undefined, a.body.token);
  assert.equal(view.body.game.actions.tenpaiIndices.includes(10), false);
  const rejected = await request(
    '/api/action',
    {
      revision,
      action: { type: 'discard', index: 10, declare: 'tenpai' },
    },
    a.body.token,
  );
  assert.equal(rejected.status, 400);
  assert.match(rejected.body.error, /有效役/);
  assert.equal((await store.read())!.revision, revision);
  assert.deepEqual(JSON.parse((await store.read())!.data).game, room.game);
  const ordinary = await request(
    '/api/action',
    {
      revision,
      action: { type: 'discard', index: 10 },
    },
    a.body.token,
  );
  assert.equal(ordinary.status, 200);
});

test('only the following dealer may start a round through the API after draws and either winner', async () => {
  for (const winner of [null, 0, 1]) {
    const { request, store } = table();
    const a = await request('/api/join', { name: 'a' });
    const b = await request('/api/join', { name: 'b' });
    const tokens = [a.body.token, b.body.token];
    await request(
      '/api/action',
      {
        revision: b.body.view.room.revision,
        action: { type: 'start' },
      },
      a.body.token,
    );
    const saved = (await store.read())!;
    const room = JSON.parse(saved.data);
    room.game.phase = 'roundEnd';
    room.game.discardDeadline = null;
    room.game.result = {
      reason: winner === null ? 'guess' : 'tsumo',
      winner,
      message: '本局结束',
      score: null,
      winningTile: null,
      waits: [],
    };
    const revision = saved.revision + 1;
    assert.equal(
      await store.compareAndSet(saved.revision, { revision, data: JSON.stringify(room) }),
      true,
    );
    const expectedDealer = winner ?? 0;
    const other = 1 - expectedDealer;
    for (const seat of [0, 1]) {
      const view = await request('/api/state', undefined, tokens[seat]);
      assert.equal(view.body.game.nextDealer, expectedDealer);
      assert.equal(view.body.game.actions.canNext, seat === expectedDealer);
    }
    const rejected = await request(
      '/api/action',
      {
        revision,
        action: { type: 'next' },
      },
      tokens[other],
    );
    assert.equal(rejected.status, 400);
    assert.match(rejected.body.error, /下一局庄家/);
    assert.equal((await store.read())!.revision, revision);
    const started = await request(
      '/api/action',
      {
        revision,
        action: { type: 'next' },
      },
      tokens[expectedDealer],
    );
    assert.equal(started.status, 200);
    assert.equal(started.body.game.dealer, expectedDealer);
    assert.equal(started.body.game.turn, expectedDealer);
    assert.equal(started.body.game.round, room.game.round + 1);
  }
});

test('host target score is bounded, independent of duration, and fixed during play', async () => {
  const { request } = table();
  assert.equal((await request('/api/join', { name: 'x', targetScore: 999 })).status, 400);
  assert.equal((await request('/api/join', { name: 'x', targetScore: null })).status, 400);
  const a = await request('/api/join', { name: 'a', durationMinutes: 45, targetScore: 42000 });
  const b = await request('/api/join', { name: 'b', targetScore: 8000 });
  assert.equal(b.body.view.room.targetScore, 42000);
  const configure = await request(
    '/api/action',
    {
      revision: b.body.view.room.revision,
      action: { type: 'configure', targetScore: 50000 },
    },
    a.body.token,
  );
  assert.equal(configure.body.room.targetScore, 50000);
  assert.equal(configure.body.room.durationMinutes, 45);
  for (const targetScore of [1000.5, 1000001, '30000', null]) {
    const invalid = await request(
      '/api/action',
      {
        revision: configure.body.room.revision,
        action: { type: 'configure', targetScore },
      },
      a.body.token,
    );
    assert.equal(invalid.status, 400);
  }
  const started = await request(
    '/api/action',
    {
      revision: configure.body.room.revision,
      action: { type: 'start' },
    },
    a.body.token,
  );
  assert.equal(started.body.game.targetScore, 50000);
  assert.equal(
    (
      await request(
        '/api/action',
        {
          revision: started.body.room.revision,
          action: { type: 'configure', targetScore: 1000 },
        },
        a.body.token,
      )
    ).status,
    403,
  );
});

test('active replay secrets stay private; completed matches atomically retain full compressed replays', async () => {
  const { request, store, advance } = table();
  const a = await request('/api/join', { name: 'a' });
  const b = await request('/api/join', { name: 'b' });
  const started = await request(
    '/api/action',
    {
      revision: b.body.view.room.revision,
      action: { type: 'start' },
    },
    a.body.token,
  );
  assert.deepEqual((await request('/api/replays')).body.matches, []);
  const state = (await request('/api/state', undefined, b.body.token)).body;
  for (const key of ['archives', 'compressed', 'replay', 'wallOrder', 'dealOrder', 'deadWall'])
    assert.equal(JSON.stringify(state).includes(`"${key}"`), false);
  const saved = (await store.read())!;
  const room = JSON.parse(saved.data);
  const initial = structuredClone(room.game.replay[0].initial);
  room.game.players.forEach((player: any) => {
    player.draws = 18;
  });
  assert.equal(
    await store.compareAndSet(saved.revision, {
      revision: saved.revision + 1,
      data: JSON.stringify(room),
    }),
    true,
  );
  advance(31 * 60_000);
  const lateAction = await request(
    '/api/action',
    {
      revision: saved.revision + 1,
      action: { type: 'discard', index: started.body.game.players[0].drawnIndex },
    },
    a.body.token,
  );
  assert.equal(
    lateAction.status,
    409,
    'the expired discard is committed before the old action is rejected',
  );
  const ended = await request('/api/state', undefined, a.body.token);
  assert.equal(ended.status, 200);
  assert.equal(ended.body.game.phase, 'matchEnd');
  const persisted = JSON.parse((await store.read())!.data);
  assert.equal(persisted.archives.length, 1);
  assert.equal(typeof persisted.archives[0].compressed, 'string');
  assert.equal('rounds' in persisted.archives[0], false);
  const matches = (await request('/api/replays')).body.matches;
  assert.equal(matches.length, 1);
  const match = matches[0];
  assert.equal(match.reason, 'time');
  assert.equal(match.incomplete, false);
  assert.deepEqual(match.rounds[0].initial, initial);
  assert.equal(match.rounds[0].wallOrder.length, 136);
  assert.equal(match.rounds[0].dealOrder.length, 27);
  assert.ok(match.rounds[0].events.some((event: any) => event.type === 'discard' && event.tile));
  assert.equal(match.rounds[0].events.at(-1).type, 'result');
  assert.deepEqual(match.rounds[0].final.players, persisted.game.players);
  // Recreate the API process around the same durable record; archives are not process memory.
  const restoredApi = createApi(store, () => 1_800_000_000_000 + 31 * 60_000);
  const restored = await restoredApi(new Request('http://test/api/replays'));
  assert.deepEqual(((await restored.json()) as any).matches, matches);
});

test('forfeit keeps completed rounds, omits the unfinished round and survives both departures and reentry', async () => {
  const { request, store } = table();
  const a = await request('/api/join', { name: 'a' });
  const b = await request('/api/join', { name: 'b' });
  await request(
    '/api/action',
    { revision: b.body.view.room.revision, action: { type: 'start' } },
    a.body.token,
  );
  const saved = (await store.read())!;
  const room = JSON.parse(saved.data);
  room.game.players.forEach((player: any) => {
    player.draws = 18;
  });
  await store.compareAndSet(saved.revision, {
    revision: saved.revision + 1,
    data: JSON.stringify(room),
  });
  const roundEnd = await request(
    '/api/action',
    {
      revision: saved.revision + 1,
      action: { type: 'discard', index: 13 },
    },
    a.body.token,
  );
  assert.equal(roundEnd.body.game.phase, 'roundEnd');
  // Even a completed round remains unpublished until its containing match ends.
  assert.deepEqual((await request('/api/replays')).body.matches, []);
  const next = await request(
    '/api/action',
    {
      revision: roundEnd.body.room.revision,
      action: { type: 'next' },
    },
    a.body.token,
  );
  assert.equal(next.body.game.round, 2);
  await request('/api/leave', {}, b.body.token);
  const remaining = await request('/api/state', undefined, a.body.token);
  assert.deepEqual(remaining.body.room.forfeit, { loser: 1, winner: 0 });
  const matches = (await request('/api/replays')).body.matches;
  assert.equal(matches.length, 1);
  assert.equal(matches[0].reason, 'forfeit');
  assert.equal(matches[0].winner, 0);
  assert.equal(matches[0].loser, 1);
  assert.equal(matches[0].omittedRound, 2);
  assert.equal(matches[0].rounds.length, 1);
  assert.equal(matches[0].incomplete, false);
  await request('/api/leave', {}, a.body.token);
  assert.deepEqual((await request('/api/replays')).body.matches, matches);
  const newcomer = await request('/api/join', { name: 'c' });
  assert.equal(newcomer.status, 200);
  assert.deepEqual((await request('/api/replays')).body.matches, matches);
});

test('only the last five matches remain across reloads; older three-match archives remain compatible', async () => {
  const { request, store } = table();
  const ids: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = await request('/api/join', { name: `a${i}` });
    const b = await request('/api/join', { name: `b${i}` });
    await request(
      '/api/action',
      { revision: b.body.view.room.revision, action: { type: 'start' } },
      a.body.token,
    );
    if (i === 5) {
      const saved = (await store.read())!;
      const room = JSON.parse(saved.data);
      delete room.game.replay;
      await store.compareAndSet(saved.revision, {
        revision: saved.revision + 1,
        data: JSON.stringify(room),
      });
    }
    await request('/api/leave', {}, a.body.token);
    const matches = (await request('/api/replays')).body.matches;
    ids.unshift(matches[0].id);
    await request('/api/leave', {}, b.body.token);
    assert.ok(matches.every((match: any) => match.mode === 'duel'));
    if (i === 2) {
      // The previous release retained three archives without mode metadata.
      const saved = (await store.read())!;
      const room = JSON.parse(saved.data);
      assert.equal(room.archives.length, 3);
      room.archives = room.archives.map((item: any) => {
        const legacy = JSON.parse(gunzipSync(Buffer.from(item.compressed, 'base64')).toString());
        delete legacy.mode;
        return { id: item.id, compressed: gzipSync(JSON.stringify(legacy)).toString('base64') };
      });
      await store.compareAndSet(saved.revision, {
        revision: saved.revision + 1,
        data: JSON.stringify(room),
      });
      const beforeRead = await store.read();
      const legacyMatches = (await request('/api/replays')).body.matches;
      assert.deepEqual(
        legacyMatches.map((match: any) => match.id),
        ids,
      );
      assert.ok(legacyMatches.every((match: any) => match.mode === 'duel'));
      assert.deepEqual(
        await store.read(),
        beforeRead,
        'reading old modes does not rewrite archives',
      );
    }
  }
  const matches = (await request('/api/replays')).body.matches;
  assert.deepEqual(
    matches.map((match: any) => match.id),
    ids.slice(0, 5),
  );
  assert.equal(new Set(ids).size, 6);
  assert.equal(JSON.parse((await store.read())!.data).archives.length, 5);
  assert.equal(matches[0].incomplete, true);
  assert.deepEqual(matches[0].rounds, []);
  assert.equal(matches[0].omittedRound, 1);
  const restoredStore = new MemoryStore();
  await restoredStore.compareAndSet(null, (await store.read())!);
  const restoredApi = createApi(restoredStore, () => 1_800_000_000_000);
  const restored = await restoredApi(new Request('http://test/api/replays'));
  assert.deepEqual(((await restored.json()) as any).matches, matches);
});

test('expired seats forfeit once and a failed archive CAS cannot publish an uncommitted departure', async () => {
  const { request, store, advance } = table();
  const a = await request('/api/join', { name: 'a' });
  const b = await request('/api/join', { name: 'b' });
  await request(
    '/api/action',
    { revision: b.body.view.room.revision, action: { type: 'start' } },
    a.body.token,
  );
  const persisted = (await store.read())!;
  const originalCas = store.compareAndSet.bind(store);
  store.compareAndSet = async () => false;
  const rejected = await request('/api/leave', {}, b.body.token);
  assert.equal(rejected.status, 409);
  assert.deepEqual(await store.read(), persisted);
  assert.deepEqual((await request('/api/replays')).body.matches, []);
  store.compareAndSet = originalCas;
  advance(24 * 60 * 60_000 + 1);
  const survivor = await request('/api/state', undefined, a.body.token);
  assert.equal(survivor.body.room.status, 'aborted');
  assert.deepEqual(survivor.body.room.forfeit, { loser: 1, winner: 0 });
  const matches = (await request('/api/replays')).body.matches;
  assert.equal(matches.length, 1);
  assert.equal(matches[0].reason, 'forfeit');
  await request('/api/leave', {}, a.body.token);
  assert.equal((await request('/api/replays')).body.matches.length, 1);
});

test('reset archives an older ended match atomically even when expiry archiving loses a CAS race', async () => {
  const { request, store } = table();
  const a = await request('/api/join', { name: 'a' });
  const b = await request('/api/join', { name: 'b' });
  await request(
    '/api/action',
    { revision: b.body.view.room.revision, action: { type: 'start' } },
    a.body.token,
  );
  const saved = (await store.read())!;
  const room = JSON.parse(saved.data);
  room.game.phase = 'matchEnd';
  room.game.discardDeadline = null;
  room.game.result = {
    reason: 'exhaustive',
    winner: null,
    score: null,
    winningTile: null,
    waits: [],
    message: '流局',
  };
  delete room.game.replay;
  const revision = saved.revision + 1;
  const data = JSON.stringify(room);
  await store.compareAndSet(saved.revision, { revision, data });
  const originalCas = store.compareAndSet.bind(store);
  let raced = false;
  store.compareAndSet = async (expected, next) => {
    if (!raced) {
      raced = true;
      assert.equal(await originalCas(expected, { revision: revision + 1, data }), true);
      return false;
    }
    return originalCas(expected, next);
  };
  const reset = await request(
    '/api/action',
    {
      revision: revision + 1,
      action: { type: 'reset' },
    },
    a.body.token,
  );
  assert.equal(reset.status, 200);
  assert.equal(reset.body.game, null);
  assert.equal(raced, true);
  const matches = (await request('/api/replays')).body.matches;
  assert.equal(matches.length, 1);
  assert.equal(matches[0].id, room.currentMatchId);
  assert.equal(matches[0].incomplete, true);
});

test('duel rematch is host-only, preserves the finished replay and settings, and starts atomically', async () => {
  const { request, store, advance } = table();
  const a = await request('/api/join', {
    name: '东家',
    durationMinutes: 45,
    targetScore: 45000,
    discardTimeoutSeconds: 40,
    redFives: false,
  });
  const b = await request('/api/join', { name: '西家' });
  const started = await request(
    '/api/action',
    {
      revision: b.body.view.room.revision,
      action: { type: 'start' },
    },
    a.body.token,
  );
  assert.equal(
    (
      await request(
        '/api/action',
        {
          revision: started.body.room.revision,
          action: { type: 'rematch' },
        },
        a.body.token,
      )
    ).status,
    400,
    'a live match cannot be replaced',
  );

  // Supply an already settled durable snapshot: this test exercises room
  // replacement/archival, independently of the engine's settlement rules.
  const saved = (await store.read())!;
  const room = JSON.parse(saved.data);
  room.game.phase = 'matchEnd';
  room.game.discardDeadline = null;
  room.game.players[0].score = 46000;
  room.game.players[1].score = 14000;
  room.game.result = {
    reason: 'exhaustive',
    winner: null,
    score: null,
    winningTile: null,
    waits: [],
    message: '流局',
  };
  const round = room.game.replay[0];
  round.endedAt = room.game.startedAt + 1000;
  round.result = room.game.result;
  round.final = {
    ...structuredClone(round.initial),
    players: room.game.players,
    phase: 'matchEnd',
    result: room.game.result,
  };
  await store.compareAndSet(saved.revision, {
    revision: saved.revision + 1,
    data: JSON.stringify(room),
  });
  const ended = await request('/api/state', undefined, a.body.token);
  const revision = ended.body.room.revision;
  const before = await store.read();
  assert.equal(
    (await request('/api/action', { revision, action: { type: 'rematch' } }, b.body.token)).status,
    403,
  );
  assert.deepEqual(await store.read(), before);

  const originalCas = store.compareAndSet.bind(store);
  store.compareAndSet = async () => false;
  assert.equal(
    (await request('/api/action', { revision, action: { type: 'rematch' } }, a.body.token)).status,
    409,
  );
  assert.deepEqual(
    await store.read(),
    before,
    'a failed CAS cannot clear or replace the finished game',
  );
  store.compareAndSet = originalCas;
  advance(2000);
  const results = await Promise.all(
    [0, 1].map(() =>
      request('/api/action', { revision, action: { type: 'rematch' } }, a.body.token),
    ),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const fresh = results.find((r) => r.status === 200)!.body;
  assert.equal(fresh.game.phase, 'race');
  assert.equal(fresh.game.round, 1);
  assert.deepEqual(
    fresh.game.players.map((p: any) => p.name),
    ['东家', '西家'],
  );
  assert.deepEqual(
    fresh.game.players.map((p: any) => p.score),
    [0, 0],
  );
  assert.equal(fresh.game.redFives, false);
  assert.equal(fresh.game.targetScore, 45000);
  assert.equal(fresh.game.discardTimeoutSeconds, 40);
  assert.equal(fresh.room.durationMinutes, 45);
  const persisted = JSON.parse((await store.read())!.data);
  assert.notEqual(persisted.currentMatchId, room.currentMatchId);
  const matches = (await request('/api/replays')).body.matches;
  assert.equal(matches.length, 1);
  assert.equal(matches[0].id, room.currentMatchId);
  assert.deepEqual(matches[0].scores, [46000, 14000]);
  assert.deepEqual(matches[0].rounds[0], round);
  assert.deepEqual(
    persisted.players.map((p: any) => p.token),
    [a.body.token, b.body.token],
  );
});

test('duel rematch rejects an abandoned table while reset still returns the survivor to waiting', async () => {
  const { request } = table();
  const a = await request('/api/join', { name: 'a' });
  const b = await request('/api/join', { name: 'b' });
  await request(
    '/api/action',
    { revision: b.body.view.room.revision, action: { type: 'start' } },
    a.body.token,
  );
  await request('/api/leave', {}, b.body.token);
  const abandoned = await request('/api/state', undefined, a.body.token);
  const revision = abandoned.body.room.revision;
  assert.equal(
    (await request('/api/action', { revision, action: { type: 'rematch' } }, a.body.token)).status,
    400,
  );
  const reset = await request('/api/action', { revision, action: { type: 'reset' } }, a.body.token);
  assert.equal(reset.status, 200);
  assert.equal(reset.body.room.status, 'waiting');
  assert.equal(reset.body.game, null);
  assert.equal((await request('/api/replays')).body.matches.length, 1);
});
