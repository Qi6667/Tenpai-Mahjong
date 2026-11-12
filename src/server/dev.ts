import { createServer } from 'node:http';
import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { createApi } from './api';
import { MemoryStore, type StoredRoom } from './store';

class LocalStore extends MemoryStore {
  async restore() {
    try {
      const saved = JSON.parse(await readFile('.local/room.json', 'utf8')) as StoredRoom;
      await super.compareAndSet(null, saved);
    } catch {
      /* A fresh local installation has no saved table. */
    }
  }
  override async compareAndSet(expected: number | null, next: StoredRoom) {
    if (!(await super.compareAndSet(expected, next))) return false;
    // Serialize disk writes: concurrent joins must never overwrite a newer snapshot.
    this.pending = this.pending
      .catch(() => {})
      .then(async () => {
        await mkdir('.local', { recursive: true });
        await writeFile('.local/room.json.tmp', JSON.stringify(next));
        await rename('.local/room.json.tmp', '.local/room.json');
      });
    await this.pending;
    return true;
  }
  private pending: Promise<void> = Promise.resolve();
}
const store = new LocalStore();
await store.restore();
const api = createApi(store);
const production = process.argv.includes('--production');
const vite = production
  ? null
  : await (await import('vite')).createServer({ server: { middlewareMode: true }, appType: 'spa' });
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
};
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  if (url.pathname.startsWith('/api/')) {
    try {
      const parts: Buffer[] = [];
      let size = 0;
      for await (const part of req) {
        size += part.length;
        if (size > 4096) {
          res.writeHead(413).end();
          return;
        }
        parts.push(part);
      }
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers))
        if (value) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
      const response = await api(
        new Request(url, {
          method: req.method,
          headers,
          body: req.method === 'POST' ? Buffer.concat(parts) : undefined,
        }),
      );
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      console.error(error);
      res.writeHead(500).end('Server error');
    }
    return;
  }
  if (vite) {
    vite.middlewares(req, res, () => {
      res.writeHead(404).end();
    });
    return;
  }
  try {
    const base = path.resolve('dist/client');
    const resolved = path.resolve(base, '.' + decodeURIComponent(url.pathname));
    if (!resolved.startsWith(base + path.sep) && resolved !== base) {
      res.writeHead(403).end();
      return;
    }
    const file = path.extname(resolved) ? resolved : path.join(base, 'index.html');
    res.setHeader('Content-Type', types[path.extname(file)] ?? 'application/octet-stream');
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
const port = Number(process.env.PORT ?? 5173);
server.listen(port, '0.0.0.0', () => console.log(`Local: http://localhost:${port}`));
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.on(signal, () => {
    server.close();
    void vite?.close().then(() => process.exit(0));
  });
