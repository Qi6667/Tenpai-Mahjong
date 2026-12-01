import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { D1Store, type Database } from '../src/server/store';

test('D1 statements run against the actual migration and enforce compare-and-set', async () => {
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
  const store = new D1Store(adapter);
  assert.equal(await store.read(), null);
  assert.equal(await store.compareAndSet(null, { revision: 0, data: 'first' }), true);
  assert.equal(await store.compareAndSet(null, { revision: 0, data: 'overwrite' }), false);
  assert.equal(await store.compareAndSet(0, { revision: 1, data: 'second' }), true);
  assert.equal(await store.compareAndSet(0, { revision: 1, data: 'stale' }), false);
  assert.equal((await store.read())?.data, 'second');
  await store.touch('seat', 100);
  await store.touch('seat', 200);
  assert.equal(await store.lastSeen('seat'), 200);
  assert.equal((await store.read())?.revision, 1);
  await store.forget('seat');
  assert.equal(await store.lastSeen('seat'), null);
  const archived = JSON.stringify({
    players: [null, null],
    archives: Array.from({ length: 5 }, (_, index) => ({
      id: `finished-match-${index}`, compressed: `opaque-gzip-base64-${index}`,
    })),
  });
  assert.equal(await store.compareAndSet(1, { revision: 2, data: archived }), true);
  const restored = new D1Store(adapter);
  assert.deepEqual({ ...(await restored.read()) }, { revision: 2, data: archived });
  assert.equal(JSON.parse((await restored.read())!.data).archives.length, 5);
  assert.equal(
    await restored.compareAndSet(1, { revision: 2, data: 'stale-without-replay' }),
    false,
  );
  assert.equal(
    (await restored.read())!.data,
    archived,
    'a stale room writer cannot lose committed archives',
  );
  db.close();
});
