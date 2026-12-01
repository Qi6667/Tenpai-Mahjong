import { app, BrowserWindow, Menu, dialog, shell } from 'electron';
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { startDesktopServer } from '../src/server/desktop';

const ONLINE = 'https://tenpai-duel.tenpai-duel.workers.dev';
const smokeReport = process.argv.find((arg) => arg.startsWith('--desktop-smoke-report='))?.split('=').slice(1).join('=');
if (smokeReport) app.setPath('userData', path.join(path.dirname(path.resolve(smokeReport)), 'desktop-smoke-profile'));
let window: BrowserWindow | null = null;
let local: Awaited<ReturnType<typeof startDesktopServer>> | undefined;
let closing = false;
let mode: 'online' | 'local' = 'online';
let smokeDone = false;
app.setName('天听 · 友人麻将');
app.setAppUserModelId('site.tenpai-duel.desktop');

async function reportSmoke(success: boolean, details: Record<string, unknown>) {
  if (!smokeReport || smokeDone) return;
  smokeDone = true;
  await mkdir(path.dirname(path.resolve(smokeReport)), { recursive: true });
  await writeFile(smokeReport, JSON.stringify({ success, version: app.getVersion(), electron: process.versions.electron, packaged: app.isPackaged, ...details }, null, 2));
  app.exit(success ? 0 : 1);
}
async function loadMode(next: 'online' | 'local') {
  if (!window) return;
  mode = next;
  try {
    if (next === 'local' && !local) {
      const options = { staticDirectory: path.join(app.getAppPath(), 'client'), dataDirectory: path.join(app.getPath('userData'), 'rooms') };
      try { local = await startDesktopServer({ ...options, port: 19883 }); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
        local = await startDesktopServer(options);
      }
    }
    await window.loadURL(next === 'online' ? ONLINE : local!.url);
  } catch (error) {
    if (next === 'online') { await loadMode('local'); return; }
    await reportSmoke(false, { error: String(error) });
    dialog.showErrorBox('无法打开本机牌桌', String(error));
  }
}
function allowed(url: string) {
  try { const origin = new URL(url).origin; return origin === ONLINE || origin === local?.url; }
  catch { return false; }
}
function createWindow() {
  window = new BrowserWindow({
    width: 1440, height: 940, minWidth: 850, minHeight: 580,
    title: '天听 · 友人麻将', backgroundColor: '#123c32', show: false,
    icon: path.join(app.getAppPath(), 'icon.ico'),
    autoHideMenuBar: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, spellcheck: false, webSecurity: true },
  });
  window.once('ready-to-show', () => { if (!smokeReport) window?.show(); });
  window.webContents.session.setPermissionRequestHandler((_contents, permission, callback) => callback(permission === 'clipboard-sanitized-write'));
  window.webContents.session.setPermissionCheckHandler((_contents, permission) => permission === 'clipboard-sanitized-write');
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => { if (!allowed(url)) event.preventDefault(); });
  window.webContents.on('will-redirect', (event, url) => { if (!allowed(url)) event.preventDefault(); });
  window.webContents.on('page-title-updated', (event) => {
    event.preventDefault();
    window?.setTitle(`天听 · 友人麻将${mode === 'local' ? ' · 本机牌桌' : ''}`);
  });
  window.webContents.on('render-process-gone', (_event, details) => void reportSmoke(false, { error: 'renderer exited', ...details }));
  window.webContents.on('did-finish-load', () => {
    if (smokeReport) void (async () => {
      try {
        const endpoints = await Promise.all(['', '/modes/standard', '/modes/team', '/modes/challenge'].map(async (prefix) => {
          const response = await fetch(local!.url + '/api' + prefix + '/replays');
          const body = await response.json() as { matches?: unknown[] };
          if (!response.ok || !Array.isArray(body.matches)) throw new Error('Invalid API response: ' + prefix);
          return prefix || 'duel';
        }));
        await reportSmoke(true, { url: window?.webContents.getURL(), endpoints });
      } catch (error) { await reportSmoke(false, { error: String(error) }); }
    })();
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: '牌桌', submenu: [
      { label: '线上大厅', click: () => void loadMode('online') },
      { label: '本机牌桌', click: () => void loadMode('local') },
      { type: 'separator' }, { role: 'quit', label: '退出' },
    ] },
    { label: '编辑', submenu: [{ role: 'undo', label: '撤销' }, { role: 'redo', label: '重做' }, { type: 'separator' },
      { role: 'cut', label: '剪切' }, { role: 'copy', label: '复制' }, { role: 'paste', label: '粘贴' }, { role: 'selectAll', label: '全选' }] },
    { label: '视图', submenu: [{ role: 'reload', label: '刷新' }, { role: 'resetZoom', label: '实际大小' },
      { role: 'zoomIn', label: '放大' }, { role: 'zoomOut', label: '缩小' }, { type: 'separator' }, { role: 'togglefullscreen', label: '全屏' }] },
  ]));
  void loadMode(process.argv.includes('--local') || smokeReport ? 'local' : 'online');
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (window?.isMinimized()) window.restore(); window?.show(); window?.focus(); });
  app.whenReady().then(createWindow).catch((error) => { void reportSmoke(false, { error: String(error) }); dialog.showErrorBox('启动失败', String(error)); app.quit(); });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (event) => {
    if (!local || closing) return;
    event.preventDefault(); closing = true;
    void local.close().finally(() => app.quit());
  });
  if (smokeReport) setTimeout(() => void reportSmoke(false, { error: 'Startup timed out' }), 30000).unref();
}
