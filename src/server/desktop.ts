import { createServer } from 'node:http';
import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { createApi } from './api';
import { createFourApi, FOUR_MODES, fourModeFromPath } from './four-api';
import { MemoryStore, type StoredRoom } from './store';

/** Each desktop profile owns its room files; bundled application files stay read-only. */
class DesktopStore extends MemoryStore {
  private pending = Promise.resolve();
  constructor(private file: string) { super(); }
  async restore() {
    try { await super.compareAndSet(null, JSON.parse(await readFile(this.file, 'utf8'))); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  }
  override async compareAndSet(expected: number | null, next: StoredRoom) {
    if (!(await super.compareAndSet(expected, next))) return false;
    this.pending = this.pending.catch(() => {}).then(async () => {
      await mkdir(path.dirname(this.file), { recursive: true });
      await writeFile(this.file + '.tmp', JSON.stringify(next));
      await rename(this.file + '.tmp', this.file);
    });
    await this.pending;
    return true;
  }
}
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.png': 'image/png', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.woff2': 'font/woff2',
  '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.txt': 'text/plain; charset=utf-8',
};
export async function startDesktopServer(options: { staticDirectory: string; dataDirectory: string; port?: number }) {
  const base = path.resolve(options.staticDirectory);
  const stores = await Promise.all(['duel', ...FOUR_MODES].map(async (mode) => {
    const store = new DesktopStore(path.join(options.dataDirectory, `${mode}-room.json`));
    await store.restore();
    return store;
  }));
  const duel = createApi(stores[0]);
  const four = Object.fromEntries(FOUR_MODES.map((mode, i) => [mode, createFourApi(stores[i + 1], mode)]));
  const server = createServer(async (req, res) => {
    try {
      const host = req.headers.host ?? '';
      if (!/^127\.0\.0\.1:\d+$/.test(host)) { res.writeHead(403).end(); return; }
      const url = new URL(req.url ?? '/', `http://${host}`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'same-origin');
      if (url.pathname.startsWith('/api/')) {
        const parts: Buffer[] = [];
        let size = 0;
        for await (const part of req) {
          size += part.length;
          if (size > 4096) { res.writeHead(413).end(); return; }
          parts.push(part);
        }
        const headers = new Headers();
        for (const [key, value] of Object.entries(req.headers))
          if (value) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
        const mode = fourModeFromPath(url.pathname);
        const response = await (mode ? four[mode] : duel)(new Request(url, {
          method: req.method, headers,
          body: req.method === 'POST' ? Buffer.concat(parts) : undefined,
        }));
        res.writeHead(response.status, Object.fromEntries(response.headers));
        res.end(Buffer.from(await response.arrayBuffer()));
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
      let pathname: string;
      try { pathname = decodeURIComponent(url.pathname); }
      catch { res.writeHead(400).end(); return; }
      const resolved = path.resolve(base, '.' + pathname);
      if (!resolved.startsWith(base + path.sep) && resolved !== base) { res.writeHead(403).end(); return; }
      const file = path.extname(resolved) ? resolved : path.join(base, 'index.html');
      let content: Buffer;
      try { content = await readFile(file); }
      catch (error) {
        if (['ENOENT', 'EISDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) { res.writeHead(404).end(); return; }
        throw error;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Content-Length': content.length });
      res.end(req.method === 'HEAD' ? undefined : content);
    } catch (error) {
      console.error(error);
      if (!res.headersSent) res.writeHead(500);
      res.end('Server error');
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, '127.0.0.1', () => { server.off('error', reject); resolve(); });
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Local server did not start');
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
      server.closeAllConnections();
    }),
  };
}
