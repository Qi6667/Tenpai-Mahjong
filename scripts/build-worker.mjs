import { build } from 'esbuild';
import { readdir, readFile, mkdir, writeFile, copyFile } from 'node:fs/promises';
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
  '.ico': 'image/x-icon',
};
const assets = {};
async function collect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) await collect(file);
    else
      assets['/' + path.relative('dist/client', file).replaceAll('\\', '/')] = {
        type: contentTypes[path.extname(file)] ?? 'application/octet-stream',
        data: (await readFile(file)).toString('base64'),
      };
  }
}
await collect('dist/client');
await mkdir('dist/server', { recursive: true });
await build({
  entryPoints: ['src/server/worker.ts'],
  outfile: 'dist/server/index.js',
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
          contents: `export const assets = ${JSON.stringify(assets)};`,
          loader: 'js',
        }));
      },
    },
  ],
});
await mkdir('dist/.openai', { recursive: true });
await copyFile('.openai/hosting.json', 'dist/.openai/hosting.json');
console.log(`Worker bundled with ${Object.keys(assets).length} embedded client assets.`);
