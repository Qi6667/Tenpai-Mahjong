import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const fixtures: Record<string, { type: string; body: string }> = {
  '/index.html': { type: 'text/html; charset=utf-8', body: '<html>牌桌</html>' },
  '/assets/app.js': { type: 'text/javascript; charset=utf-8', body: 'console.log("牌桌")' },
  '/art/illustration.webp': { type: 'image/webp', body: 'unchanged-image-bytes' },
};
const embedded = Object.fromEntries(
  Object.entries(fixtures).map(([name, asset]) => [
    name,
    { type: asset.type, data: Buffer.from(asset.body).toString('base64') },
  ]),
);
// Exercise the real Worker entry without requiring generated production files.
const bundle = await build({
  entryPoints: ['src/server/worker.ts'],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  write: false,
  plugins: [
    {
      name: 'routing-fixtures',
      setup(builder) {
        builder.onResolve({ filter: /assets\.generated$/ }, () => ({
          path: 'assets',
          namespace: 'fixtures',
        }));
        builder.onLoad({ filter: /.*/, namespace: 'fixtures' }, () => ({
          contents: `export const assets = ${JSON.stringify(embedded)};`,
          loader: 'js',
        }));
      },
    },
  ],
});
const worker = (
  await import(
    `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0]!.contents).toString('base64')}`
  )
).default as {
  fetch(
    request: Request,
    env: { ASSETS?: { fetch(request: Request): Promise<Response> } },
  ): Promise<Response>;
};

function staticBinding() {
  const requests: Request[] = [];
  return {
    requests,
    async fetch(request: Request) {
      requests.push(request);
      const asset = fixtures[new URL(request.url).pathname];
      return asset
        ? new Response(request.method === 'HEAD' ? null : asset.body, {
            headers: { 'Content-Type': asset.type, ETag: 'original-asset-etag' },
          })
        : new Response('Missing static asset', { status: 404 });
    },
  };
}
const request = (path: string, method = 'GET') =>
  new Request(`https://table.test${path}`, { method });

test('Sites embedded assets retain HTML fallback, PNG alias and HEAD behavior', async () => {
  const page = await worker.fetch(request('/room?mode=team'), {});
  assert.equal(page.status, 200);
  assert.equal(await page.text(), fixtures['/index.html']!.body);
  assert.equal(page.headers.get('Cache-Control'), 'no-cache');
  const image = await worker.fetch(request('/art/illustration.png'), {});
  assert.equal(image.headers.get('Content-Type'), 'image/webp');
  assert.equal(await image.text(), fixtures['/art/illustration.webp']!.body);
  const head = await worker.fetch(request('/assets/app.js', 'HEAD'), {});
  assert.equal(await head.text(), '');
  assert.equal(head.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');
  assert.equal((await worker.fetch(request('/missing.js'), {})).status, 404);
});

test('Cloudflare static binding keeps asset bytes, MIME, caching and security headers', async () => {
  const assets = staticBinding();
  const result = await worker.fetch(request('/art/illustration.webp'), { ASSETS: assets });
  assert.equal(result.status, 200);
  assert.equal(await result.text(), fixtures['/art/illustration.webp']!.body);
  assert.equal(result.headers.get('Content-Type'), 'image/webp');
  assert.equal(result.headers.get('ETag'), 'original-asset-etag');
  assert.equal(result.headers.get('Cache-Control'), 'no-cache');
  assert.equal(result.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(result.headers.get('Referrer-Policy'), 'same-origin');
  const head = await worker.fetch(request('/assets/app.js', 'HEAD'), { ASSETS: assets });
  assert.equal(await head.text(), '');
  assert.equal(head.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');
  assert.equal(assets.requests.at(-1)!.method, 'HEAD');
});

test('Cloudflare binding uses the existing PNG and extensionless fallbacks but never masks missing scripts', async () => {
  const assets = staticBinding();
  const image = await worker.fetch(request('/art/illustration.png'), { ASSETS: assets });
  assert.equal(image.headers.get('Content-Type'), 'image/webp');
  assert.equal(await image.text(), fixtures['/art/illustration.webp']!.body);
  assert.deepEqual(
    assets.requests.map((item) => new URL(item.url).pathname),
    ['/art/illustration.png', '/art/illustration.webp'],
  );
  const page = await worker.fetch(request('/room?mode=team'), { ASSETS: assets });
  assert.equal(await page.text(), fixtures['/index.html']!.body);
  assert.equal(new URL(assets.requests.at(-1)!.url).search, '?mode=team');
  const missing = await worker.fetch(request('/missing.js'), { ASSETS: assets });
  assert.equal(missing.status, 404);
  assert.equal(await missing.text(), 'Not found');
});

test('API paths always run API handling before static assets, including every four-player mode', async () => {
  const assets = staticBinding();
  for (const path of [
    '/api/lobby',
    '/api/modes/standard/lobby',
    '/api/modes/team/lobby',
    '/api/modes/challenge/lobby',
  ]) {
    const result = await worker.fetch(request(path), { ASSETS: assets });
    assert.equal(result.status, 503);
    assert.deepEqual(await result.json(), { error: '牌桌存储尚未连接。' });
  }
  assert.equal(assets.requests.length, 0);
});
