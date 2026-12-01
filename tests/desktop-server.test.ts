import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startDesktopServer } from '../src/server/desktop';

test('desktop serves bundled assets and all four APIs, and restores independent room files after restart', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'tenpai-desktop-'));
  const options = { staticDirectory: path.join(directory, 'client'), dataDirectory: path.join(directory, 'rooms') };
  await mkdir(path.join(options.staticDirectory, 'fonts'), { recursive: true });
  await writeFile(path.join(options.staticDirectory, 'index.html'), '<title>天听</title>');
  await writeFile(path.join(options.staticDirectory, 'fonts/calligraphy.ttf'), new Uint8Array([0, 1, 0, 0]));
  let server = await startDesktopServer(options);
  try {
    assert.match(await (await fetch(server.url)).text(), /天听/);
    const font = await fetch(server.url + '/fonts/calligraphy.ttf');
    assert.equal(font.headers.get('content-type'), 'font/ttf');
    assert.deepEqual([...new Uint8Array(await font.arrayBuffer())], [0, 1, 0, 0]);
    assert.equal((await fetch(server.url + '/missing.js')).status, 404);
    const head = await fetch(server.url, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
    const tokens = [];
    for (const prefix of ['', '/modes/standard', '/modes/team', '/modes/challenge']) {
      const replay = await (await fetch(server.url + '/api' + prefix + '/replays')).json() as { matches: unknown[] };
      assert.deepEqual(replay.matches, []);
      const response = await fetch(server.url + '/api' + prefix + '/join', { method: 'POST', body: JSON.stringify({ name: '桌面测试' }) });
      assert.equal(response.status, 200);
      tokens.push({ prefix, token: (await response.json() as { token: string }).token });
    }
    assert.equal((await fetch(server.url + '/api/join', { method: 'POST', body: 'x'.repeat(4097) })).status, 413);
    assert.equal((await fetch(server.url + '/api/join', { method: 'POST', headers: { Origin: 'https://other.invalid' }, body: JSON.stringify({ name: '跨站' }) })).status, 403);
    await server.close();
    server = await startDesktopServer(options);
    for (const { prefix, token } of tokens) {
      const response = await fetch(server.url + '/api' + prefix + '/state', { headers: { Authorization: 'Bearer ' + token } });
      assert.equal(response.status, 200);
      const state = await response.json() as { room: { players: { name: string }[] } };
      assert.equal(state.room.players[0].name, '桌面测试');
    }
  } finally {
    await server.close();
    const resolved = path.resolve(directory);
    if (!resolved.startsWith(path.resolve(os.tmpdir()) + path.sep)) throw new Error('Invalid test cleanup target');
    await rm(resolved, { recursive: true, force: true });
  }
});
