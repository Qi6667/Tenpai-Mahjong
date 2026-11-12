import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../src/server/api';
import { MemoryStore } from '../src/server/store';

function table() {
  let now = 1_800_000_000_000;
  const store = new MemoryStore();
  const api = createApi(store, () => now);
  async function request(path: string, body?: unknown, token?: string) {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await api(
      new Request(`http://test${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    return { status: response.status, body: (await response.json()) as any };
  }
  return {
    request,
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

test('disconnected lobby seats expire; active matches abort and can be reset', async () => {
  const { request, advance } = table();
  const a = await request('/api/join', { name: 'a' });
  advance(91_000);
  assert.equal((await request('/api/lobby')).body.occupied, 0);
  const b = await request('/api/join', { name: 'b' });
  const c = await request('/api/join', { name: 'c' });
  await request(
    '/api/action',
    { revision: c.body.view.room.revision, action: { type: 'start' } },
    b.body.token,
  );
  advance(301_000);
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
