// Electron shell for Space Wanderer: opens the game's index.html (served from the repo by an app:// protocol, since
// ES modules don't load from file://), GPU acceleration on, background throttling off, no menu bar, F11 fullscreen.
// Run: cd electron && npm install && npm start     (see the README's "Desktop build (Electron)")
// Steam: off unless SW_STEAM=1, and SW_STEAM_APPID (or --steam-appid=N) names the app; steamworks.js is optional and
// its absence or failure only turns Steam off.
'use strict';
const { app, BrowserWindow, ipcMain, protocol, net, Menu, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

// packaged: the staged game files sit in resources/game (electron/build-files.mjs); in development, the repo folder
const GAME_ROOT = path.resolve(process.env.SW_GAME_ROOT || (app.isPackaged ? path.join(process.resourcesPath, 'game') : path.join(__dirname, '..')));
const SHOT = (process.argv.find((a) => a.startsWith('--screenshot=')) || '').slice(13) || process.env.SW_SCREENSHOT || '';

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

// GPU on: the game is GPU-first. (ignore-gpu-blocklist: a driver on Chromium's list still gets WebGL2.)
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
if (process.env.SW_SOFTWARE_GL) { app.commandLine.appendSwitch('use-gl', 'angle'); app.commandLine.appendSwitch('use-angle', 'swiftshader'); app.commandLine.appendSwitch('enable-unsafe-swiftshader'); }

// ── saves: one JSON file in the user data folder, held in memory, written atomically ──
let saves = null, saveFile = '', writing = false, dirty = false;
const loadSaves = () => {
  saveFile = path.join(app.getPath('userData'), 'saves.json');
  try { saves = JSON.parse(fs.readFileSync(saveFile, 'utf8')); } catch { saves = {}; }
  if (!saves || typeof saves !== 'object') saves = {};
};
const flush = () => {
  if (writing) { dirty = true; return; }
  writing = true; dirty = false;
  const tmp = saveFile + '.tmp';
  fs.writeFile(tmp, JSON.stringify(saves), (e) => {
    const done = () => { writing = false; if (dirty) flush(); };
    if (e) return done();
    fs.rename(tmp, saveFile, done);
  });
};
const flushSync = () => { try { fs.writeFileSync(saveFile + '.tmp', JSON.stringify(saves)); fs.renameSync(saveFile + '.tmp', saveFile); } catch { /* disk gone */ } };

// ── report files: the page's text files (the benchmark's report) into <user data>/reports, a plain file name only ──
const reportsDir = () => path.join(app.getPath('userData'), 'reports');
const safeName = (n) => { const b = path.basename(String(n || '')); return /^[A-Za-z0-9._-]{1,120}$/.test(b) && !b.startsWith('.') ? b : null; };

// ── Steam: soft ──
let steam = null, steamNote = 'off';
function initSteam() {
  if (process.env.SW_STEAM !== '1') return;
  const arg = (process.argv.find((a) => a.startsWith('--steam-appid=')) || '').slice(14);
  const appId = Number(process.env.SW_STEAM_APPID || arg) || undefined; // (undefined: steamworks.js reads steam_appid.txt)
  try {
    const sw = require('steamworks.js');
    steam = sw.init(appId);
    steamNote = 'on';
  } catch (e) { steam = null; steamNote = 'unavailable: ' + (e && e.message ? e.message.split('\n')[0] : e); console.warn('steam:', steamNote); }
}
const steamOk = () => !!steam;

function serve(req) {
  const u = new URL(req.url);
  const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html';
  const file = path.resolve(GAME_ROOT, rel);
  if (file !== GAME_ROOT && !file.startsWith(GAME_ROOT + path.sep)) return new Response('forbidden', { status: 403 });
  if (/(^|[\\/])(electron|\.git|node_modules)([\\/]|$)/.test(path.relative(GAME_ROOT, file))) return new Response('not found', { status: 404 });
  if (!fs.existsSync(file)) { console.warn('app://: not found', rel); return new Response('not found', { status: 404 }); }
  return net.fetch(pathToFileURL(file).href);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 720, backgroundColor: '#000000', show: !SHOT, autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: false,
    },
  });
  win.setMenuBarVisibility(false);
  // tell the page whenever the window's full screen changes (F11, the OS's own key or button), so platform.isFullscreen() stays right
  for (const [ev, on] of [['enter-full-screen', true], ['leave-full-screen', false]]) win.on(ev, () => { if (!win.isDestroyed()) win.webContents.send('sw:fs:changed', on); });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadURL('app://game/index.html');
  if (SHOT) {
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      try {
        const info = await win.webContents.executeJavaScript(`(() => { const c = document.createElement('canvas'); const gl = c.getContext('webgl2'); const d = gl && gl.getExtension('WEBGL_debug_renderer_info'); return { webgl2: !!gl, renderer: d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : null, hasAPI: !!window.electronAPI, hasRequire: typeof require !== 'undefined', title: document.title, canvases: document.querySelectorAll('canvas').length }; })()`);
        console.log('SW_INFO ' + JSON.stringify({ ...info, steam: steamNote }));
        const img = await win.webContents.capturePage();
        fs.mkdirSync(path.dirname(path.resolve(SHOT)), { recursive: true });
        fs.writeFileSync(path.resolve(SHOT), img.toPNG());
        console.log('SW_SHOT ' + path.resolve(SHOT));
      } catch (e) { console.error('screenshot failed', e); }
      app.quit();
    }, Number(process.env.SW_SHOT_DELAY) || 6000));
  }
  return win;
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  protocol.handle('app', serve);
  loadSaves();
  initSteam();
  const win = () => BrowserWindow.getAllWindows()[0];

  ipcMain.on('sw:storage:get', (e, k) => { e.returnValue = Object.prototype.hasOwnProperty.call(saves, k) ? saves[k] : null; });
  ipcMain.on('sw:storage:set', (e, k, v) => { saves[k] = v; flush(); e.returnValue = true; });
  ipcMain.on('sw:storage:remove', (e, k) => { delete saves[k]; flush(); e.returnValue = true; });
  ipcMain.on('sw:storage:key', (e, i) => { const k = Object.keys(saves)[i]; e.returnValue = k === undefined ? null : k; });
  ipcMain.on('sw:storage:length', (e) => { e.returnValue = Object.keys(saves).length; });
  ipcMain.handle('sw:fs:get', () => !!(win() && win().isFullScreen()));
  ipcMain.handle('sw:fs:set', (e, on) => { if (win()) win().setFullScreen(!!on); return !!on; });
  ipcMain.handle('sw:files:save', async (e, name, text) => {
    const n = safeName(name);
    if (!n) return { ok: false, error: 'bad name' };
    try { fs.mkdirSync(reportsDir(), { recursive: true }); const file = path.join(reportsDir(), n); await fs.promises.writeFile(file, String(text), 'utf8'); return { ok: true, path: file }; } catch (err) { return { ok: false, error: String(err && err.message || err) }; }
  });
  ipcMain.handle('sw:files:folder', async () => { try { fs.mkdirSync(reportsDir(), { recursive: true }); const bad = await shell.openPath(reportsDir()); return { ok: !bad }; } catch { return { ok: false }; } });
  ipcMain.on('sw:quit', () => app.quit());
  // the developer pages ship only in development or a build staged with SW_DEV_PAGES=1 (build-files.mjs): a packaged build hides the DEVELOPER menu
  ipcMain.on('sw:devpages', (e) => { e.returnValue = !app.isPackaged || process.env.SW_DEV_PAGES === '1'; });
  ipcMain.handle('sw:steam:status', () => ({ available: steamOk(), note: steamNote }));
  ipcMain.handle('sw:steam:achievement', (e, id) => { try { return steamOk() ? !!steam.achievement.activate(id) : false; } catch { return false; } });
  ipcMain.handle('sw:steam:cloud-write', (e, name, text) => { try { return steamOk() ? !!steam.cloud.writeFile(name, text) : false; } catch { return false; } });
  ipcMain.handle('sw:steam:cloud-read', (e, name) => { try { return steamOk() && steam.cloud.isEnabledForApp() ? steam.cloud.readFile(name) : null; } catch { return null; } });

  createWindow();
});
app.on('before-quit', () => { if (saves) flushSync(); });
app.on('window-all-closed', () => app.quit());
