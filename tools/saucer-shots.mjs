// The saucer (hover-saucer) with its new hull, side thrusters, opening canopy, cockpit and two pilots, photographed in the real game on the graphics card: index.html in headless Chromium (Playwright from $PLAYWRIGHT or
// /opt/node-tools/node_modules/playwright), on the developer address (?speeder=circuit ... &craft=hover-saucer). A race is stepped by hand in the page and frozen at the moment a picture wants; the page's own frames are
// then taken at 3x (960x540 of the game's 320x180). Writes docs/saucer/:
//   saucer-outside.png        the saucer flying, seen from outside, the pilot in the canopy
//   saucer-canopy-open.png    parked: the canopy lifted and tipped ahead; saucer-canopy-open-inside.png from beside, the cockpit and the pilot under it
//   saucer-canopy-<n>.png     the launch's sequence at a few moments (the canopy tipping down, then lowering)
//   saucer-cockpit.png        the cockpit view (the card's full model); saucer-cockpit-throttle.png at full throttle and a turn (the wheel, the ring)
//   saucer-drift.png          drifting, from beside: the right hand on the hand brake, the lever pulled
//   saucer-sidejet.png        steering hard: the diagonal pair fires, a short pale puff
//
//   node tools/saucer-shots.mjs [--only outside,canopy,cockpit,drift,sidejet] [--world luna] [--out DIR]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'saucer'))), only = opt('--only', null), WORLD = opt('--world', 'luna');
const want = (n) => !only || only.split(',').includes(n);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
fs.mkdirSync(OUT, { recursive: true });
const PORT = srv.address().port;

async function open(query, gpu = true, ready = () => window.__pilot && window.__pilot.race && window.__pilot.race.active()) {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ speedFx: 0, camLag: 0 })); } catch { /* none */ } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('console error:', m.text().slice(0, 200)); });
  await p.goto(`http://127.0.0.1:${PORT}/?skipmenu=1&${query}${gpu ? '&renderer=gpu' : ''}`);
  await p.waitForFunction(ready, null, { timeout: 120000 });
  await p.waitForTimeout(500);
  return p;
}
const shot = async (p, name, wait = 700) => { await p.waitForTimeout(wait); const file = path.join(OUT, `${name}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file)); };

/** The page's helpers: the race stepped by hand (the player on the driver) and frozen; the boarding clock set by hand for the pictures of the launch. */
function HELPERS() {
  const S = window.__pilot.race.race, R = S.race, orig = S.step.bind(S);
  window.__S = S;
  window.__freeze = () => { S.step = () => []; };
  window.__run = async (secs, o = {}) => {
    const { rivalInput } = await import('/src/flight/race.js');
    S.step = orig;
    const n = Math.round(secs * 60);
    for (let i = 0; i < n; i++) {
      let inp = rivalInput(R, R.player, 1 / 60);
      if (o.input) inp = { ...inp, ...o.input };
      orig(1 / 60, inp, { x: 0, y: 0, behind: false });
    }
  };
  // the player's boarding clock to u (s into the launch), the doors and the chair as that second has them
  window.__board = (u) => { const k = S.skids.get(R.player.id); k.u = u; };
}

const q = `speeder=circuit&world=${WORLD}&rivals=1&effects=0&craft=hover-saucer`;
try {
  if (want('outside')) {
    const p = await open(`${q}&view=show`, true);
    await p.evaluate(HELPERS); await p.evaluate(async () => { await window.__run(7); window.__S.showCam = { eye: [9, 7.5, 3.4], look: [0.5, 0, 1.4] }; await window.__run(0.2); window.__freeze(); });
    await shot(p, 'saucer-outside'); await p.close();
  }
  if (want('canopy')) {
    const p = await open(`${q}&view=show`, true);
    await p.evaluate(HELPERS); await p.evaluate(async () => { window.__board(0); window.__S.showCam = { eye: [12, 9, 6.0], look: [1, 0, 2.0] }; window.__freeze(); });
    await shot(p, 'saucer-canopy-open'); await p.close();
    const c = await open(`${q}&view=show`, true);
    await c.evaluate(HELPERS); await c.evaluate(async () => { window.__board(0); window.__S.showCam = { eye: [3.4, -2.6, 3.6], look: [3.0, 0, 1.9], close: true }; window.__freeze(); });
    await shot(c, 'saucer-canopy-open-inside'); await c.close();
    for (const [n, u] of [[1, 1.4], [2, 2.7]]) {
      const b = await open(`${q}&view=show`, true);
      await b.evaluate(HELPERS); await b.evaluate(async (u) => { window.__board(u); window.__S.showCam = { eye: [12, 9, 6.0], look: [1, 0, 2.0] }; window.__freeze(); }, u);
      await shot(b, `saucer-canopy-${n}`); await b.close();
    }
  }
  if (want('cockpit')) {
    const p = await open(`${q}&view=cockpit`, true);
    await p.evaluate(HELPERS); await p.evaluate(async () => { await window.__run(8); window.__freeze(); });
    await shot(p, 'saucer-cockpit'); await p.close();
    const t = await open(`${q}&view=cockpit`, true);
    await t.evaluate(HELPERS); await t.evaluate(async () => { await window.__run(8); await window.__run(1.2, { input: { throttle: 1, steer: 0.9 } }); window.__freeze(); });
    await shot(t, 'saucer-cockpit-throttle'); await t.close();
  }
  if (want('drift')) {
    const p = await open(`${q}&view=show`, true);
    await p.evaluate(HELPERS); await p.evaluate(async () => { await window.__run(8); await window.__run(1.0, { input: { steer: 0.9, throttle: 1, drift: true } }); window.__S.showCam = { eye: [2.5, 1.45, 3.15], look: [2.95, 0.3, 1.6], close: true }; await window.__run(0.05, { input: { steer: 0.9, throttle: 1, drift: true } }); window.__board(0); window.__freeze(); }); // (the canopy opened for the picture: the hand on the lever is seen from above and to starboard)
    await shot(p, 'saucer-drift'); await p.close();
  }
  if (want('sidejet')) {
    const p = await open(`${q}&view=show`, true);
    await p.evaluate(HELPERS); await p.evaluate(async () => { await window.__run(8); await window.__run(0.7, { input: { steer: 1, throttle: 0.15 } }); window.__S.showCam = { eye: [5.5, 7.4, 3.6], look: [2.6, 4.2, 1.6] }; await window.__run(0.05, { input: { steer: 1, throttle: 0.15 } }); window.__freeze(); });
    await shot(p, 'saucer-sidejet'); await p.close();
  }
} finally { await browser.close(); srv.close(); }
