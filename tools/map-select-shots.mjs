// The system map's selector, locked at the middle (src/flight/mapsight.js), photographed in the real game (index.html; SwiftShader here, the
// card with --realgpu): the chart, the flat orrery, the 3D orrery and a world's view, each after a push of the left stick and after a step by the D-pad or a
// bumper, with a controller (a standard pad faked through navigator.getGamepads, so the same moves drive any checkout). Each shot's line says
// where the selector is drawn against the view's middle (px of the 320 x 180 UI).
//
//   node tools/map-select-shots.mjs [--tag before|after] [--root DIR] [--out docs/hud/map-select] [--only chart,orrery,3d,world] [--system ID] [--realgpu]
//
// --root: serve another checkout (main, for the "before" shots). Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright;
// without it, 'skipped' and exit 0.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const TAG = opt('--tag', 'after'), ROOT = path.resolve(opt('--root', HERE)), OUT = path.resolve(opt('--out', path.join(HERE, 'docs', 'hud', 'map-select')));
const ONLY = opt('--only', 'chart,orrery,3d,world').split(','), REAL = realGpu(args), SYSTEM = opt('--system', 'real:sol');
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await chromium.launch(launchOptions(REAL));
fs.mkdirSync(OUT, { recursive: true });
try {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ }
    // a standard pad, its sticks and buttons set by the tool (window.__pad)
    const pad = { id: 'tool pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
    window.__pad = pad;
    Object.defineProperty(navigator, 'getGamepads', { value: () => { pad.timestamp = performance.now(); return [pad]; }, configurable: true });
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });
  await p.goto(`${base}/?skipmenu=1&system=${SYSTEM}&renderer=gpu&gpuframe=1`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 120000 });
  await p.waitForTimeout(3000);
  const ev = (f, a) => p.evaluate(f, a);
  await ev(() => window.__pilot.takeHelm()); // (aboard on foot at first: to the helm, where the map opens)
  await p.waitForFunction(() => window.__pilot.flying === 'ship', null, { timeout: 60000 });
  const stick = (lx, ly) => ev(([x, y]) => { window.__pad.axes[0] = x; window.__pad.axes[1] = y; }, [lx, ly]);
  const button = async (i, ms = 120) => { await ev((i) => { const b = window.__pad.buttons[i]; b.pressed = true; b.value = 1; }, i); await p.waitForTimeout(ms); await ev((i) => { const b = window.__pad.buttons[i]; b.pressed = false; b.value = 0; }, i); };
  // where the selector is drawn, against the view's middle (orreryCenter: the 320 x 180 UI's map area)
  const where = () => ev(() => { const P = window.__pilot.panel, C = P && P.cur, W = 320, H = 180, ctr = [Math.round((W - 108) / 2), Math.round((H - 14) / 2) + 8]; return C && C.dx != null ? { dx: +(C.dx - ctr[0]).toFixed(1), dy: +(C.dy - ctr[1]).toFixed(1), k: +(C.k || 0).toFixed(2), pick: P.focus ? P.focus.pick : (P.items || [])[P.sel || 0] && P.items[P.sel || 0].id } : { none: true }; });
  const shot = async (name, wait = 900) => { await p.waitForTimeout(wait); const file = path.join(OUT, `${name}-${TAG}.png`); await p.screenshot({ path: file }); console.log(path.relative(HERE, file), JSON.stringify(await where())); };
  const openMap = async (view) => {
    await ev((v) => { const pl = window.__pilot; pl.profile.mapView = v; if (pl.panel) pl.press('Escape'); }, view);
    await p.waitForTimeout(300);
    await ev(() => window.__pilot.press('2'));
    await p.waitForFunction(() => window.__pilot.panel && window.__pilot.panel.kind === 'map' && (window.__pilot.panel.items || []).length > 1, null, { timeout: 60000 });
    await p.waitForTimeout(1200);
  };
  for (const view of ['chart', 'orrery', '3d']) {
    if (!ONLY.includes(view)) continue;
    await openMap(view);
    await shot(`${view}-open`, 600);
    // the left stick pushed right and a little down for 0.7 s, then let go
    await stick(0.9, 0.35); await p.waitForTimeout(700); await stick(0, 0);
    await shot(`${view}-stick`, 250);
    await shot(`${view}-stick-rest`, 900);
    // a step along by the D-pad (right), twice
    await button(15); await p.waitForTimeout(250); await button(15);
    await shot(`${view}-step`, 200);
    await shot(`${view}-step-rest`, 1200);
  }
  if (ONLY.includes('world')) {
    await openMap('chart');
    // into the world with the most moons round it (the right trigger held all the way in, as the game does: here, the key)
    await ev(() => { const pl = window.__pilot, P = pl.panel, sc = pl.session.scene, n = (it) => (it.b && it.kind === 'planet' ? sc.bodies.filter((m) => m.b && m.b.parent === it.id).length : -1); let best = 0; P.items.forEach((it, i) => { if (n(it) > n(P.items[best])) best = i; }); P.sel = best; });
    await p.waitForTimeout(400); await ev(() => window.__pilot.press(' ')); // (Space: into the pick)
    await p.waitForFunction(() => window.__pilot.panel && window.__pilot.panel.focus, null, { timeout: 60000 });
    await p.waitForTimeout(1500);
    await ev(() => { const F = window.__pilot.panel.focus; F.idle = -999; });
    await shot('world-open', 300);
    await button(5); // (the right bumper: the next thing round the world)
    await shot('world-step', 250);
    await shot('world-step-rest', 1400);
    await stick(-0.8, 0.5); await p.waitForTimeout(600); await stick(0, 0);
    await shot('world-stick', 250);
    await shot('world-stick-rest', 1200);
  }
} finally { await browser.close(); srv.close(); }
