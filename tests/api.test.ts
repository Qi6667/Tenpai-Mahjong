import { test } from 'node:test';
import assert from 'node:assert/strict';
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
  assert.deepEqual(active.body.game.players[0].hand, start.body.game.players[0].hand);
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
