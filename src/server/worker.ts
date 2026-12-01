import { createApi } from './api';
import { createFourApi, fourModeFromPath } from './four-api';
import { D1Store, type Database } from './store';
import { assets } from './assets.generated';

export default {
  async fetch(
    request: Request,
    env: { DB?: Database; ASSETS?: { fetch(request: Request): Promise<Response> } },
  ) {
    const path = new URL(request.url).pathname;
    if (path.startsWith('/api/')) {
      if (!env.DB)
        return new Response(JSON.stringify({ error: '牌桌存储尚未连接。' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      const mode = fourModeFromPath(path);
      return mode
        ? createFourApi(new D1Store(env.DB, mode), mode)(request)
        : createApi(new D1Store(env.DB))(request);
    }
    const assetHeaders = {
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': path.startsWith('/assets/')
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
      'Referrer-Policy': 'same-origin',
    };
    if (env.ASSETS) {
      const fetchAsset = (assetPath: string) => {
        const url = new URL(request.url);
        url.pathname = assetPath;
        return env.ASSETS!.fetch(new Request(url, request));
      };
      let response = await fetchAsset(path);
      if (response.status === 404 && path.endsWith('.png'))
        response = await fetchAsset(path.slice(0, -4) + '.webp');
      if (response.status === 404 && !path.includes('.'))
        response = await fetchAsset('/index.html');
      if (response.status === 404) return new Response('Not found', { status: 404 });
      const served = new Response(request.method === 'HEAD' ? null : response.body, response);
      for (const [name, value] of Object.entries(assetHeaders)) served.headers.set(name, value);
      return served;
    }
    const asset =
      assets[path] ??
      (path.endsWith('.png') ? assets[path.slice(0, -4) + '.webp'] : null) ??
      (path.includes('.') ? null : assets['/index.html']);
    if (!asset) return new Response('Not found', { status: 404 });
    const bytes = Uint8Array.from(atob(asset.data), (c) => c.charCodeAt(0));
    return new Response(request.method === 'HEAD' ? null : bytes, {
      headers: {
        'Content-Type': asset.type,
        ...assetHeaders,
      },
    });
  },
};
