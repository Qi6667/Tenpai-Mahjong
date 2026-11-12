import { createApi } from './api';
import { D1Store, type Database } from './store';
import { assets } from './assets.generated';

export default {
  async fetch(request: Request, env: { DB: Database }) {
    const path = new URL(request.url).pathname;
    if (path.startsWith('/api/')) {
      if (!env.DB)
        return new Response(JSON.stringify({ error: '牌桌存储尚未连接。' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      return createApi(new D1Store(env.DB))(request);
    }
    const asset = assets[path] ?? (path.includes('.') ? null : assets['/index.html']);
    if (!asset) return new Response('Not found', { status: 404 });
    const bytes = Uint8Array.from(atob(asset.data), (c) => c.charCodeAt(0));
    return new Response(request.method === 'HEAD' ? null : bytes, {
      headers: {
        'Content-Type': asset.type,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': path.startsWith('/assets/')
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
        'Referrer-Policy': 'same-origin',
      },
    });
  },
};
