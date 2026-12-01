import { build } from 'esbuild';
import { build as packageElectron, Platform, Arch } from 'electron-builder';
import { cp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const root = path.resolve('.');
const staging = path.resolve('dist/desktop-app');
if (path.dirname(staging) !== path.join(root, 'dist')) throw new Error('Invalid desktop staging path');
await rm(staging, { recursive: true, force: true });
await mkdir(staging, { recursive: true });
const manifest = JSON.parse(await readFile('package.json', 'utf8'));
await writeFile(path.join(staging, 'package.json'), JSON.stringify({
  name: 'tenpai-duel-desktop', productName: '天听·友人麻将', version: manifest.version,
  description: '天听 · 友人麻将', private: true, license: 'UNLICENSED', main: 'main.cjs', dependencies: {},
}, null, 2));
await cp('dist/static', path.join(staging, 'client'), { recursive: true });
await build({ entryPoints: ['desktop/main.ts'], outfile: path.join(staging, 'main.cjs'),
  bundle: true, format: 'cjs', platform: 'node', target: 'node22', external: ['electron'], minify: true });
await cp('docs/DESKTOP.md', path.join(staging, '使用说明.md'));
await cp('desktop/icon.ico', path.join(staging, 'icon.ico'));
if (!process.argv.includes('--package')) { console.log('Desktop app staged at ' + staging); process.exit(0); }
const files = await packageElectron({ targets: Platform.WINDOWS.createTarget(['portable'], Arch.x64), config: {
  appId: 'site.tenpai-duel.desktop', productName: '天听·友人麻将',
  directories: { app: staging, output: 'release' },
  electronVersion: manifest.devDependencies.electron, electronDist: path.resolve('node_modules/electron/dist'),
  asar: true, npmRebuild: false, compression: 'normal', files: ['**/*'],
  artifactName: 'Tenpai-Mahjong-${version}-win-x64.exe',
  win: { target: ['portable'], signExecutable: false, icon: path.resolve('desktop/icon.ico') },
} });
for (const file of files.filter((file) => file.endsWith('.exe'))) {
  const hash = createHash('sha256').update(await readFile(file)).digest('hex');
  await writeFile(file + '.sha256', `${hash}  ${path.basename(file)}\n`);
  console.log('EXE: ' + file + '\nSHA256: ' + hash);
}
