import assert from 'node:assert/strict';
import test from 'node:test';
import { act, advanceDiscardTimeout, createMatch, publicView } from '../src/game/engine';
import type { GameState } from '../src/game/types';
import { createApi } from '../src/server/api';
import { MemoryStore } from '../src/server/store';

const NOW = 1_800_000_000_000;
const tiles = (notation: string) =>
  [...notation.matchAll(/([mpsz])(\d+)/g)].flatMap(([, suit, digits]) =>
    [...digits!].map((digit) => suit! + digit),
  );

function fixture(draw = 'z4') {
  const state = createMatch(['甲', '乙'], 30, NOW);
  state.firstCycle = false;
  state.players[0].hand = [...tiles('m123p123s123789z1'), draw];
  state.players[0].drawnIndex = 13;
  state.players[1].hand = tiles('m123p2344s678z222');
  state.players[1].drawnIndex = null;
  return state;
}

function attack(wall = ['m9', 'p9', 's9']) {
  let state = fixture();
  state = act(state, 0, { type: 'discard', index: 13, declare: 'tenpai' }, NOW + 1);
  state = act(state, 1, { type: 'guess', tile: 'm9' }, NOW + 2);
  state = act(state, 1, { type: 'guess', tile: 'p9' }, NOW + 3);
  state.wall = wall;
  return state;
}

test('discard clock starts at the configured limit and polls do not renew it', () => {
  for (const seconds of [20, 30, 40, 60]) {
    const state = createMatch(['甲', '乙'], 30, NOW, { discardTimeoutSeconds: seconds });
    assert.equal(state.discardDeadline, NOW + seconds * 1000);
    assert.equal(publicView(state, 1).discardTimeoutSeconds, seconds);
    assert.equal(publicView(state, 1).discardDeadline, state.discardDeadline);
    assert.equal(advanceDiscardTimeout(state, NOW + seconds * 1000 - 1), state);
  }
  for (const seconds of [0, 19, 21, 50, 61, NaN])
    assert.throws(
      () => createMatch(['甲', '乙'], 30, NOW, { discardTimeoutSeconds: seconds }),
      /出牌时间/,
    );
});

test('at the exact race deadline the drawn tile is discarded without declaring, then the real next draw gets a fresh clock', () => {
  const state = fixture();
  const before = structuredClone(state);
  assert.equal(publicView(state, 0).actions.tenpaiIndices.includes(13), true);
  assert.throws(
    () => act(state, 0, { type: 'discard', index: 13, declare: 'tenpai' }, NOW + 20_000),
    /时间已到/,
  );
  const next = advanceDiscardTimeout(state, NOW + 20_000);
  assert.deepEqual(state, before);
  assert.equal(next.players[0].river[0]!.tile, 'z4');
  assert.equal(next.players[0].river[0]!.tsumogiri, true);
  assert.equal(next.players[0].declared, null);
  assert.equal(next.attacker, null);
  assert.equal(next.players[1].hand.length, 14);
  assert.equal(next.players[1].drawnIndex, 13);
  assert.equal(next.discardDeadline, NOW + 40_000);
  assert.equal(advanceDiscardTimeout(next, NOW + 20_001), next);
  assert.deepEqual(
    next.replay![0]!.events.map((event) => event.type),
    ['discard', 'draw'],
  );
  assert.deepEqual(next.replay![0]!.events[0]!.action, { type: 'discard', index: 13 });
});

test('response has no clock; chi and pon start one and timeout chooses the last legal hand tile without kuikae', () => {
  for (const [tile, kind] of [
    ['p1', 'chi'],
    ['p4', 'pon'],
  ] as const) {
    let state = fixture(tile);
    state = act(state, 0, { type: 'discard', index: 13 }, NOW + 1);
    assert.equal(state.phase, 'response');
    assert.equal(state.discardDeadline, null);
    assert.equal(advanceDiscardTimeout(state, NOW + 100_000), state);
    const chi = publicView(state, 1).actions.calls.find(
      (choice) => choice.type === kind && (kind !== 'chi' || choice.notation === 'p1-23'),
    )!;
    state = act(state, 1, { type: 'call', option: chi.id }, NOW + 100_001);
    assert.equal(state.players[1].drawnIndex, null);
    assert.equal(state.discardDeadline, NOW + 120_001);
    const choices = publicView(state, 1).actions.discardIndices;
    const index = choices.at(-1)!;
    const discarded = state.players[1].hand[index];
    const next = advanceDiscardTimeout(state, NOW + 120_001);
    assert.equal(next.players[1].river[0]!.fromIndex, index);
    assert.equal(next.players[1].river[0]!.tile, discarded);
    assert.equal(next.players[1].river[0]!.tsumogiri, false);
    assert.equal(next.players[1].declared, null);
  }
});

test('kan replacement resets the discard clock even though the seat stays the same', () => {
  const state = fixture('m1');
  state.players[0].hand = [...tiles('m111p123s123789z1'), 'm1'];
  const kan = publicView(state, 0).actions.kans.find((choice) => choice.type === 'ankan')!;
  const next = act(state, 0, { type: 'kan', option: kan.id }, NOW + 15_000);
  assert.equal(next.turn, 0);
  assert.equal(next.discardDeadline, NOW + 35_000);
  assert.equal(advanceDiscardTimeout(next, NOW + 20_000), next);
});

test('guess and waiting-for-draw attack states have no deadline; an attack draw times out into the existing manual draw flow', () => {
  const waiting = attack();
  assert.equal(waiting.discardDeadline, null);
  assert.equal(advanceDiscardTimeout(waiting, NOW + 200_000), waiting);
  const drawn = act(waiting, 0, { type: 'draw' }, NOW + 200_001);
  assert.equal(drawn.discardDeadline, NOW + 220_001);
  const next = advanceDiscardTimeout(drawn, NOW + 220_001);
  assert.equal(next.players[0].river.at(-1)!.tile, 'm9');
  assert.equal(next.discardDeadline, null);
  assert.equal(publicView(next, 0).actions.canDraw, true);
  assert.equal(next.attackDrawsLeft, 4);
  let guessing = fixture();
  guessing = act(guessing, 0, { type: 'discard', index: 13, declare: 'tenpai' }, NOW + 1);
  assert.equal(guessing.discardDeadline, null);
  assert.equal(advanceDiscardTimeout(guessing, NOW + 500_000), guessing);
});

test('timed-out winning attack tiles remain concealed from the opponent and never auto-tsumo', () => {
  let state = attack(['z1', 'm9']);
  state = act(state, 0, { type: 'draw' }, NOW + 4);
  assert.equal(publicView(state, 0).actions.canTsumo, true);
  const next = advanceDiscardTimeout(state, state.discardDeadline!);
  assert.equal(next.players[0].score, 0);
  assert.equal(next.players[0].river.at(-1)!.hidden, true);
  assert.equal(publicView(next, 1).players[0].river.at(-1)!.tile, 'back');
  assert.equal(publicView(next, 1).players[0].hand, null);
  assert.equal(next.replay![0]!.events.at(-1)!.tile, 'z1');
});

test('legacy games initialize a fresh default clock once rather than expiring from an invented past timestamp', () => {
  const state = fixture();
  delete state.discardDeadline;
  delete state.discardTimeoutSeconds;
  const now = NOW + 3_600_000;
  const initialized = advanceDiscardTimeout(state, now);
  assert.equal(initialized.discardTimeoutSeconds, 20);
  assert.equal(initialized.discardDeadline, now + 20_000);
  assert.equal(initialized.eventId, state.eventId);
  assert.deepEqual(initialized.players, state.players);
  assert.equal(state.discardDeadline, undefined);
  assert.equal(advanceDiscardTimeout(initialized, now + 10_000), initialized);
  assert.equal(advanceDiscardTimeout(initialized, now + 20_000).players[0].river.length, 1);
});

function table() {
  let now = NOW;
  const store = new MemoryStore();
  const api = createApi(store, () => now);
  const request = async (path: string, token?: string, body?: unknown) => {
    const response = await api(
      new Request(`http://test/api/${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    return { status: response.status, body: (await response.json()) as any };
  };
  const start = async (seconds = 20) => {
    const a = await request('join', undefined, { name: '甲', discardTimeoutSeconds: seconds });
    const b = await request('join', undefined, { name: '乙' });
    const started = await request('action', a.body.token, {
      revision: b.body.view.room.revision,
      action: { type: 'start' },
    });
    assert.equal(started.status, 200);
    return { a: a.body.token as string, b: b.body.token as string, snapshot: started.body };
  };
  const installFixture = async () => {
    const saved = (await store.read())!;
    const room = JSON.parse(saved.data);
    room.game = fixture();
    const revision = saved.revision + 1;
    assert.equal(
      await store.compareAndSet(saved.revision, { revision, data: JSON.stringify(room) }),
      true,
    );
    return { room, revision };
  };
  return {
    api,
    request,
    store,
    start,
    installFixture,
    advance: (milliseconds: number) => {
      now += milliseconds;
    },
  };
}

test('API validates host timer settings, preserves them when the other player joins, and fixes them at start', async () => {
  const { request } = table();
  for (const seconds of [null, '20', 0, 19, 21, 50, 61])
    assert.equal(
      (await request('join', undefined, { name: '甲', discardTimeoutSeconds: seconds })).status,
      400,
    );
  const a = await request('join', undefined, { name: '甲', discardTimeoutSeconds: 40 });
  const b = await request('join', undefined, { name: '乙', discardTimeoutSeconds: 60 });
  assert.equal(b.body.view.room.discardTimeoutSeconds, 40);
  assert.equal((await request('lobby')).body.discardTimeoutSeconds, 40);
  let revision = b.body.view.room.revision;
  assert.equal(
    (
      await request('action', b.body.token, {
        revision,
        action: { type: 'configure', discardTimeoutSeconds: 20 },
      })
    ).status,
    403,
  );
  for (const seconds of [20, 30, 40, 60]) {
    const configured = await request('action', a.body.token, {
      revision,
      action: { type: 'configure', discardTimeoutSeconds: seconds },
    });
    assert.equal(configured.status, 200);
    assert.equal(configured.body.room.discardTimeoutSeconds, seconds);
    revision = configured.body.room.revision;
  }
  for (const seconds of [null, '30', 25, 0])
    assert.equal(
      (
        await request('action', a.body.token, {
          revision,
          action: { type: 'configure', discardTimeoutSeconds: seconds },
        })
      ).status,
      400,
    );
  const started = await request('action', a.body.token, { revision, action: { type: 'start' } });
  assert.equal(started.body.game.discardTimeoutSeconds, 60);
  assert.equal(started.body.game.discardDeadline, NOW + 60_000);
  const rejected = await request('action', a.body.token, {
    revision: started.body.room.revision,
    action: { type: 'configure', discardTimeoutSeconds: 20 },
  });
  assert.equal(rejected.status, 403);
  const unchanged = await request('state', a.body.token);
  assert.equal(unchanged.body.room.revision, started.body.room.revision);
  assert.equal(unchanged.body.game.discardDeadline, NOW + 60_000);
});

test('GET settles an expired discard once and later polls keep its successor deadline and revision', async () => {
  const { request, start, installFixture, advance, store } = table();
  const { a, b } = await start();
  const installed = await installFixture();
  advance(19_999);
  const early = await request('state', a);
  assert.equal(early.body.room.revision, installed.revision);
  assert.equal(early.body.game.discardDeadline, NOW + 20_000);
  advance(1);
  const expired = await request('state', b);
  assert.equal(expired.status, 200);
  assert.equal(expired.body.room.revision, installed.revision + 1);
  assert.equal(expired.body.game.players[0].river.length, 1);
  assert.equal(expired.body.game.discardDeadline, NOW + 40_000);
  advance(1000);
  for (let index = 0; index < 3; index++) {
    const polled = await request('state', a);
    assert.equal(polled.body.room.revision, expired.body.room.revision);
    assert.equal(polled.body.game.discardDeadline, NOW + 40_000);
  }
  const game = JSON.parse((await store.read())!.data).game as GameState;
  assert.deepEqual(
    game.replay![0]!.events.map((event) => event.type),
    ['discard', 'draw'],
  );
  assert.equal('replay' in expired.body.game, false);
  assert.equal(expired.body.game.players[0].hand, null);
});

test('a late declaration is rejected after timeout settlement even when the client predicts the next revision', async () => {
  const { request, start, installFixture, advance, store } = table();
  const { a } = await start();
  const installed = await installFixture();
  advance(20_000);
  const response = await request('action', a, {
    revision: installed.revision + 1,
    action: { type: 'discard', index: 13, declare: 'tenpai' },
  });
  assert.equal(response.status, 409);
  assert.match(response.body.error, /时间已到/);
  const game = JSON.parse((await store.read())!.data).game as GameState;
  assert.equal(game.players[0].river.length, 1);
  assert.equal(game.players[0].declared, null);
  assert.equal(game.attacker, null);
});

test('a POST body that finishes after the deadline cannot use the pre-body state to sneak in a declaration', async () => {
  const { api, start, installFixture, advance, store } = table();
  const { a } = await start();
  const installed = await installFixture();
  let finish!: () => void;
  let reading!: () => void;
  const bodyRead = new Promise<void>((resolve) => {
    reading = resolve;
  });
  let pulls = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (pulls++ === 0) controller.enqueue(new TextEncoder().encode('{'));
      else {
        reading();
        return new Promise<void>((resolve) => {
          finish = () => {
            controller.enqueue(
              new TextEncoder().encode(
                `"revision":${installed.revision},"action":{"type":"discard","index":13,"declare":"tenpai"}}`,
              ),
            );
            controller.close();
            resolve();
          };
        });
      }
    },
  });
  const response = api(
    new Request('http://test/api/action', {
      method: 'POST',
      headers: { Authorization: `Bearer ${a}` },
      body: stream,
      duplex: 'half',
    } as RequestInit),
  );
  await bodyRead;
  advance(20_000);
  finish();
  assert.equal((await response).status, 409);
  const game = JSON.parse((await store.read())!.data).game as GameState;
  assert.equal(game.players[0].declared, null);
  assert.equal(game.players[0].river.length, 1);
});

test('simultaneous polls and a late action commit only one timed discard and one following draw', async () => {
  const { request, start, installFixture, advance, store } = table();
  const { a, b } = await start();
  const installed = await installFixture();
  advance(20_000);
  const responses = await Promise.all([
    request('state', a),
    request('state', b),
    request('action', a, { revision: installed.revision, action: { type: 'discard', index: 0 } }),
  ]);
  assert.equal(responses[0]!.status, 200);
  assert.equal(responses[1]!.status, 200);
  assert.equal(responses[2]!.status, 409);
  const saved = (await store.read())!;
  assert.equal(saved.revision, installed.revision + 1);
  const game = JSON.parse(saved.data).game as GameState;
  assert.equal(game.players[0].river.length, 1);
  assert.equal(game.players[1].hand.length, 14);
  assert.equal(game.wall.length, installed.room.game.wall.length - 1);
  assert.deepEqual(
    game.replay![0]!.events.map((event) => event.type),
    ['discard', 'draw'],
  );
});

test('a failed timeout CAS publishes nothing, and a retry settles the original deadline exactly once', async () => {
  const { request, start, installFixture, advance, store } = table();
  const { a } = await start();
  await installFixture();
  advance(20_000);
  const before = await store.read();
  const original = store.compareAndSet.bind(store);
  store.compareAndSet = async () => false;
  assert.equal((await request('state', a)).status, 409);
  assert.deepEqual(await store.read(), before);
  store.compareAndSet = original;
  const settled = await request('state', a);
  assert.equal(settled.status, 200);
  assert.equal(settled.body.game.players[0].river.length, 1);
  assert.equal((await store.read())!.revision, before!.revision + 1);
});

test('a timeout poll losing CAS to an earlier manual discard never overwrites the winner or refreshes its timer', async () => {
  const { request, start, installFixture, advance, store } = table();
  const { a } = await start();
  const installed = await installFixture();
  advance(20_000);
  const original = store.compareAndSet.bind(store);
  let raced = false;
  store.compareAndSet = async (expected, next) => {
    if (!raced) {
      raced = true;
      const winningRoom = structuredClone(installed.room);
      winningRoom.game = act(winningRoom.game, 0, { type: 'discard', index: 6 }, NOW + 19_999);
      assert.equal(
        await original(expected, {
          revision: installed.revision + 1,
          data: JSON.stringify(winningRoom),
        }),
        true,
      );
      return false;
    }
    return original(expected, next);
  };
  const response = await request('state', a);
  assert.equal(response.status, 200);
  assert.equal(response.body.game.players[0].river.length, 1);
  assert.equal(response.body.game.players[0].river[0].fromIndex, 6);
  assert.equal(response.body.game.discardDeadline, NOW + 39_999);
  assert.equal((await store.read())!.revision, installed.revision + 1);
});

test('API upgrades old game clocks once without retroactive discards and preserves the default in public room views', async () => {
  const { request, start, advance, store } = table();
  const { a } = await start();
  const saved = (await store.read())!;
  const room = JSON.parse(saved.data);
  delete room.discardTimeoutSeconds;
  delete room.game.discardTimeoutSeconds;
  delete room.game.discardDeadline;
  await store.compareAndSet(saved.revision, {
    revision: saved.revision + 1,
    data: JSON.stringify(room),
  });
  advance(60_000);
  const upgraded = await request('state', a);
  assert.equal(upgraded.body.room.discardTimeoutSeconds, 20);
  assert.equal(upgraded.body.game.discardTimeoutSeconds, 20);
  assert.equal(upgraded.body.game.discardDeadline, NOW + 80_000);
  assert.equal(upgraded.body.game.players[0].river.length, 0);
  advance(5000);
  const polled = await request('state', a);
  assert.equal(polled.body.room.revision, upgraded.body.room.revision);
  assert.equal(polled.body.game.discardDeadline, NOW + 80_000);
});
