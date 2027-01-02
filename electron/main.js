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

// (codeCache: V8 keeps the compiled code of the game's scripts in the user data folder, so a start after the first compiles almost nothing: a custom scheme has no code cache without it)
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: process.env.SW_CODE_CACHE_OFF !== '1' } }]); // (SW_CODE_CACHE_OFF=1 only for measuring: tools/startup-perf.mjs)

// GPU on: the game is GPU-first. (ignore-gpu-blocklist: a driver on Chromium's list still gets WebGL2.)
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
// The ANGLE backend is chosen below (electron/backend.js, once the log helpers exist): OpenGL by default on Windows, with a recorded fallback. Chromium keeps the programs it built in its GPU cache in the user data
// folder between runs, so only the first start on a card pays for them: nothing here turns that cache off (no disable-gpu-shader-disk-cache), and SW_GPU_CACHE_OFF=1 is only for measuring a cold start.
if (process.env.SW_GPU_CACHE_OFF === '1') app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');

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

// ── the graphics process's troubles, in <user data>/reports/gpu-events.log (the page's GPU DIAGNOSTICS file says the rest) ──
const gpuLog = (text) => {
  try { fs.mkdirSync(reportsDir(), { recursive: true }); fs.appendFileSync(path.join(reportsDir(), 'gpu-events.log'), `${new Date().toISOString()} ${text}\n`); } catch { /* no disk */ }
  console.warn('gpu:', text);
};

// ── the ANGLE backend (electron/backend.js): chosen now, before app.ready, from env, the --angle launch option and <user data>/gpu-backend.json ──
const B = require('./backend.js');
const START_AT = Date.now();
const RELAUNCHED = process.argv.includes('--sw-relaunched');
const backendFile = B.fileOf(path, app.getPath('userData'));
let backendState = B.loadState(fs, backendFile);
const choice = B.chooseBackend({ platform: process.platform, env: process.env, argv: process.argv, state: backendState });
for (const [k, v] of B.switchesFor(choice.backend)) { if (v === null) app.commandLine.appendSwitch(k); else app.commandLine.appendSwitch(k, v); }
let gpuVendor = backendState.vendor, backendDone = false, relaunching = false, failedThisRun = false;
const chainOn = process.platform === 'win32' && choice.auto; // (only the chain's own choice is moved by a failure; an override, a pick and the other systems are left as they are)
if (choice.backend && chainOn && !SHOT) { backendState = B.recordStart(backendState, choice.backend, new Date().toISOString()); B.saveState(fs, backendFile, backendState); }
gpuLog(`backend decision: ${choice.backend || 'ANGLE default'} (${choice.source})${RELAUNCHED ? ', after a relaunch' : ''}${backendState.lastFailure ? `; last failure: ${backendState.lastFailure.backend} (${backendState.lastFailure.reason})` : ''}`);

/** A failed start or a bad measure on the chain's backend: record it, log it, and relaunch once (restart: a crash at startup) on the next backend. */
function backendFailed(reason, restart) {
  if (backendDone || failedThisRun || !choice.backend) return; // (one failure a run: a crash and the page's report of it are one event)
  failedThisRun = true;
  if (!chainOn && choice.source !== 'pinned') { gpuLog(`backend ${choice.backend} failed (${reason}); kept (${choice.source}: not moved)`); return; }
  const r = B.recordFailure(backendState, choice.backend, reason, new Date().toISOString(), chainOn);
  backendState = r.state; B.saveState(fs, backendFile, backendState);
  gpuLog(`backend ${choice.backend} failed (${reason}); ${chainOn ? (r.next ? `next start uses ${r.next}` : 'nothing left to try') : `kept (${choice.source}: not moved${choice.source === 'pinned' ? `; ${B.PIN_LIMIT} failures and the pick is ignored` : ''})`}`);
  if (restart && chainOn && !SHOT && !relaunching && B.shouldRelaunch({ now: Date.now(), startedAt: START_AT, relaunched: RELAUNCHED, next: r.next })) {
    relaunching = true; gpuLog(`relaunching on ${r.next}`);
    app.relaunch({ args: process.argv.slice(1).concat('--sw-relaunched') }); app.exit(0);
  }
}
/** What the DEVELOPER page shows: the backend in use, where it came from, the player's pick (applied on the next start). */
const backendStatus = () => ({
  current: choice.backend || 'default', source: choice.source, applies: process.platform === 'win32', vendor: gpuVendor, pinned: backendState.pinned || null,
  next: backendState.pinned || backendState.backend || (process.platform === 'win32' ? B.DEFAULT_BACKEND : null), options: ['auto', ...B.CHOICES],
});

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
  return fs.promises.readFile(file).then((buf) => new Response(buf, { status: 200, headers: { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', ...isolation(rel) } }),
    () => { console.warn('app://: not found', rel); return new Response('not found', { status: 404 }); });
}
// The game's page cross-origin isolated (COOP same-origin, COEP require-corp: it loads nothing from other sites), so its job workers share a SharedArrayBuffer
// (src/jobs/pool.js: a job's cancel flag read at each step); every other file says it may be used by this origin's isolated pages (CORP) and carries the
// embedder policy (the job workers' scripts must, to start under an isolated page). The developer pages, which load other sites' files, stay as they were.
// SW_NO_COI=1 leaves the headers off (to measure the difference).
const COI = process.env.SW_NO_COI !== '1';
function isolation(rel) {
  if (!COI) return {};
  if (rel === 'index.html') return { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' };
  return /\.html?$/i.test(rel) ? {} : { 'cross-origin-resource-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' };
}
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.bin': 'application/octet-stream', '.glb': 'model/gltf-binary', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.txt': 'text/plain', '.md': 'text/markdown', '.frag': 'text/plain', '.vert': 'text/plain', '.glsl': 'text/plain' };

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
  // A page that stops answering (a shader build or a card that hangs while the game waits for it) is given 45 s; then it is stopped and the game starts again on SOFTWARE (the page's ?renderer=software wins over
  // the saved setting; the GPU guard in src/render/graphics.js keeps the next start on SOFTWARE too). Once only: a second hang is left to the player.
  let hangTimer = null, rescued = false, rescueAt = 0;
  win.on('unresponsive', () => {
    gpuLog('the window stopped responding');
    if (hangTimer || rescued || SHOT) return;
    hangTimer = setTimeout(() => {
      hangTimer = null; rescued = true; rescueAt = Date.now(); gpuLog('still not responding after 45 s: restarting the page on SOFTWARE'); backendFailed('hang', false);
      try { win.webContents.forcefullyCrashRenderer(); } catch { /* gone already */ }
      setTimeout(() => { try { if (!win.isDestroyed()) win.loadURL('app://game/index.html?renderer=software&gpurescue=1'); } catch { /* closing */ } }, 600);
    }, 45000);
  });
  win.on('responsive', () => { if (hangTimer) { clearTimeout(hangTimer); hangTimer = null; } gpuLog('the window answers again'); });
  // The page's process gone (out of memory, or crashed: docs/crash-memory/README.md): the game is loaded again, so the player is back at the menu with the last save rather than
  // at a dead window, and told why (src/main.js reads ?pagecrash=). Not more than once in two minutes: a page that dies again at once is left on its error so it can't loop.
  let lastReload = 0;
  win.webContents.on('render-process-gone', (e, d) => {
    const why = (d && d.reason) || 'gone', act = B.pageGoneAction(why, lastReload, Date.now(), { hang: !!hangTimer || (rescued && Date.now() - rescueAt < 5000), shot: !!SHOT });
    if (!act.reload || win.isDestroyed()) { if (why !== 'clean-exit') gpuLog(`the page's process is gone (${why}): not loaded again (${act.why})`); return; }
    lastReload = Date.now();
    gpuLog(`the page's process is gone (${why}): loading the game again`);
    setTimeout(() => { try { if (!win.isDestroyed()) win.loadURL(act.url); } catch { /* closing */ } }, 400);
  });
  // (SW_HOLD_LOAD=1: a measuring tool loads the page itself once its probes are in, tools/startup-perf.mjs; never set for players)
  win.loadURL(process.env.SW_HOLD_LOAD === '1' ? 'about:blank' : 'app://game/index.html');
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

  ipcMain.handle('sw:gpu:backend', () => backendStatus());
  ipcMain.handle('sw:gpu:set', (e, name) => {
    const s = B.pick(backendState, name);
    if (!s) return { ok: false, ...backendStatus() };
    backendState = s; B.saveState(fs, backendFile, backendState); gpuLog(`backend pick: ${name} (applies on the next start)`);
    return { ok: true, ...backendStatus() };
  });
  // the page's reports: { kind: 'no-webgl2' | 'context-error' (the card would not be made), 'warm' (the warm-up ended: { ms, skipped, software }) }
  ipcMain.on('sw:gpu:report', (e, rep) => {
    const r = rep && typeof rep === 'object' ? rep : {}, kind = String(r.kind || '').slice(0, 24);
    gpuLog(`page report: ${kind} ${JSON.stringify(r.detail === undefined ? null : r.detail).slice(0, 200)}`);
    if (kind === 'no-webgl2' || kind === 'context-error') backendFailed(kind, true);
    else if (kind === 'warm' && choice.backend && !backendDone) {
      const j = B.judgeWarm(r.detail, gpuVendor);
      if (j.bad && chainOn && ((r.detail && r.detail.software && choice.backend !== 'swiftshader') || (choice.backend === 'gl' && B.glOnTrial(backendState, gpuVendor)))) backendFailed(j.reason, false);
      else if (!j.bad) { backendDone = true; backendState = B.recordSuccess(backendState, choice.backend, new Date().toISOString(), true); if (chainOn) B.saveState(fs, backendFile, backendState); gpuLog(`backend ${choice.backend} ran well (${JSON.stringify(r.detail)})`); }
    }
  });
  // the card's vendor, to apply the vendor rule (OpenGL is kept for NVIDIA; another card's first run on it is a trial)
  app.getGPUInfo('basic').then((info) => {
    gpuVendor = B.vendorOf(info) || gpuVendor;
    if (gpuVendor && gpuVendor !== backendState.vendor) { backendState.vendor = gpuVendor; if (chainOn) B.saveState(fs, backendFile, backendState); }
    gpuLog(`GPU vendor: ${gpuVendor || 'unknown'}${choice.backend === 'gl' && B.glOnTrial(backendState, gpuVendor) ? ' (OpenGL on trial: a failure or a slow warm-up moves to d3d11)' : ''}`);
  }).catch(() => { /* the info would not come */ });

  createWindow();
});
app.on('child-process-gone', (e, d) => {
  // (the GPU process dying within the first 90 s is a failed start of this backend: the chain moves on and the app relaunches once)
  if (d && d.type === 'GPU' && d.reason !== 'clean-exit' && Date.now() - START_AT < B.STARTUP_MS) backendFailed(`gpu-crash: ${d.reason}${d.exitCode !== undefined ? ` (exit ${d.exitCode})` : ''}`, true);
  if (d && (d.type === 'GPU' || d.reason !== 'clean-exit')) gpuLog(`${d.type || 'child'} process gone: ${d.reason}${d.exitCode !== undefined ? ` (exit ${d.exitCode})` : ''}${d.name ? ` ${d.name}` : ''}`);
});
app.on('render-process-gone', (e, wc, d) => { gpuLog(`the page's process is gone: ${d && d.reason}`); });
app.on('before-quit', () => { if (saves) flushSync(); });
app.on('window-all-closed', () => app.quit());
