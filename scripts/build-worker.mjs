import { build } from 'esbuild';
import { readdir, readFile, mkdir, copyFile, access, rm } from 'node:fs/promises';
import path from 'node:path';

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
};
const assets = {};
const staticDirectory = path.resolve('dist/static');
// Only clear this generated directory, never a caller-provided path.
if (path.dirname(staticDirectory) !== path.resolve('dist'))
  throw new Error('The static output must stay directly inside dist.');
await rm(staticDirectory, { recursive: true, force: true });
await mkdir(staticDirectory, { recursive: true });
let staticCount = 0;
async function collect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) await collect(file);
    else {
      const assetPath = '/' + path.relative('dist/client', file).replaceAll('\\', '/');
      // Keep source PNGs while delivering their pixel-identical, smaller WebP.
      if (
        path.extname(file) === '.png' &&
        path.dirname(file) === path.join('dist', 'client', 'art')
      ) {
        try {
          await access(file.slice(0, -4) + '.webp');
          continue;
        } catch {
          /* No alternate encoding. */
        }
      }
      assets[assetPath] = {
        type: contentTypes[path.extname(file)] ?? 'application/octet-stream',
        data: (await readFile(file)).toString('base64'),
      };
      // Cloudflare serves the original delivery bytes separately from the code.
      // Source PNGs and art-generation notes stay in the checkout/Sites bundle.
      if (
        path.extname(file) === '.png' ||
        (assetPath.startsWith('/art/') && assetPath.endsWith('.txt'))
      )
        continue;
      const destination = path.join(staticDirectory, path.relative('dist/client', file));
      await mkdir(path.dirname(destination), { recursive: true });
      await copyFile(file, destination);
      staticCount += 1;
    }
  }
}
await collect('dist/client');
await mkdir('dist/server', { recursive: true });
async function buildWorker(outfile, embeddedAssets) {
  await build({
    entryPoints: ['src/server/worker.ts'],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    plugins: [
      {
        name: 'embedded-assets',
        setup(builder) {
          builder.onResolve({ filter: /assets\.generated$/ }, () => ({
            path: 'assets',
            namespace: 'embedded',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'embedded' }, () => ({
            contents: `export const assets = ${JSON.stringify(embeddedAssets)};`,
            loader: 'js',
          }));
        },
      },
    ],
  });
}
// Sites keeps its self-contained entry; workers.dev uses a small API Worker.
await buildWorker('dist/server/index.js', assets);
await buildWorker('dist/server/cloudflare.js', {});
await mkdir('dist/.openai', { recursive: true });
await copyFile('.openai/hosting.json', 'dist/.openai/hosting.json');
console.log(`Worker bundled with ${Object.keys(assets).length} embedded client assets.`);
console.log(`Cloudflare Worker bundled separately with ${staticCount} static delivery assets.`);
