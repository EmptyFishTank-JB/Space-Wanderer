// The orb (hover-sphere) with its new hull, cockpit, pilots and boarding, photographed in the real game: index.html in headless Chromium (Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright),
// on the developer address (?speeder=circuit ... &craft=hover-sphere). A race is stepped by hand in the page and frozen at the moment a picture wants; the page's own frames are then taken at 3x (960x540 of
// the game's 320x180). Writes docs/orb/:
//   orb-outside.png            the orb flying, seen from outside, the pilot in the canopy, on the card
//   orb-outside-cpu.png        the same on the processor
//   orb-cockpit.png            the cockpit view (the card's full model), orb-cockpit-cpu.png (the processor's light one)
//   orb-cockpit-throttle.png   the same at full throttle and a turn: the sticks lean and steer, the hands with them
//   orb-parked-open.png        parked: the doors open, the wing tips folded, the ladders out, the chair turned round
//   orb-boarding-<n>.png       the launch's sequence at a few moments (the doors closing, the tips folding down)
//   orb-sidejet.png            steering hard: the diagonal pair fires, a short pale puff
//   orb-level-ship.png         the cockpit with the level's option (the little ship in the ring)
//
//   node tools/orb-shots.mjs [--only outside,cockpit,parked,boarding,sidejet,level] [--world luna] [--out DIR]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'orb'))), only = opt('--only', null), WORLD = opt('--world', 'luna');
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

const q = `speeder=circuit&world=${WORLD}&rivals=1&effects=0&craft=hover-sphere`;
try {
  if (want('outside')) {
    for (const [gpu, name] of [[true, 'orb-outside'], [false, 'orb-outside-cpu']]) {
      const p = await open(`${q}&view=show`, gpu);
      await p.evaluate(HELPERS); await p.evaluate(async () => { await window.__run(7); window.__S.showCam = { eye: [9.5, 7.5, 5.2], look: [0, 0, 2.4] }; await window.__run(0.2); window.__freeze(); });
      await shot(p, name); await p.close();
    }
  }
  if (want('cockpit')) {
    for (const [gpu, name] of [[true, 'orb-cockpit'], [false, 'orb-cockpit-cpu']]) {
      const p = await open(`${q}&view=cockpit`, gpu);
      await p.evaluate(HELPERS); await p.evaluate(async () => { await window.__run(8); window.__freeze(); });
      await shot(p, name); await p.close();
    }
    const p = await open(`${q}&view=cockpit`, true);
    await p.evaluate(HELPERS); await p.evaluate(async () => { await window.__run(8); await window.__run(1.2, { input: { throttle: 1, steer: 0.9 } }); window.__freeze(); });
    await shot(p, 'orb-cockpit-throttle'); await p.close();
  }
  if (want('parked')) {
    const p = await open(`${q}&view=show`, true);
    await p.evaluate(HELPERS); await p.evaluate(async () => { window.__board(0); window.__S.showCam = { eye: [8.5, 7.0, 5.0], look: [0, 0, 2.2] }; window.__freeze(); });
    await shot(p, 'orb-parked-open'); await p.close();
    const c = await open(`${q}&view=show`, true);
    await c.evaluate(HELPERS); await c.evaluate(async () => { window.__board(0); window.__S.showCam = { eye: [2.6, -3.4, 4.0], look: [0.3, 0, 2.0], close: true }; window.__freeze(); });
    await shot(c, 'orb-parked-open-inside'); await c.close();
  }
  if (want('boarding')) {
    for (const [n, u] of [[1, 1.5], [2, 4.2], [3, 6.9]]) {
      const p = await open(`${q}&view=show`, true);
      await p.evaluate(HELPERS); await p.evaluate(async (u) => { window.__board(u); window.__S.showCam = { eye: [8.5, 7.0, 5.0], look: [0, 0, 2.2] }; window.__freeze(); }, u);
      await shot(p, `orb-boarding-${n}`); await p.close();
    }
  }
  if (want('sidejet')) {
    const p = await open(`${q}&view=show`, true);
    await p.evaluate(HELPERS); await p.evaluate(async () => { await window.__run(8); await window.__run(0.7, { input: { steer: 1, throttle: 0.15 } }); window.__S.showCam = { eye: [3.2, -4.4, 3.0], look: [1.07, -1.6, 2.6] }; await window.__run(0.05, { input: { steer: 1, throttle: 0.15 } }); window.__freeze(); });
    await shot(p, 'orb-sidejet'); await p.close();
  }
  if (want('level')) {
    const p = await open(`${q}&view=cockpit`, true);
    await p.evaluate(HELPERS); await p.evaluate(async () => { window.__S.occ.level = 'ship'; await window.__run(8); window.__freeze(); });
    await shot(p, 'orb-level-ship'); await p.close();
  }
  if (args.includes('--perf')) {
    // frame times (the pilot's own perf, ms) on the software card standing in for a card: the orb in chase, cockpit and parked-open views; for scale only
    for (const view of ['chase', 'cockpit', 'show']) {
      const p = await open(`${q}&view=${view}`, true);
      await p.evaluate(HELPERS);
      const ms = await p.evaluate(async (open) => { await window.__run(8); if (open) window.__board(0); window.__freeze(); const P = window.__pilot.race, a = []; for (let i = 0; i < 7; i++) { P.perfReset(); await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); const f = P.perf(); if (f.n) a.push(f.avg); } a.sort((x, y) => x - y); return a[a.length >> 1]; }, false);
      const ms2 = await p.evaluate(async () => { window.__board(0); const P = window.__pilot.race, a = []; for (let i = 0; i < 7; i++) { P.perfReset(); await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); const f = P.perf(); if (f.n) a.push(f.avg); } a.sort((x, y) => x - y); return a[a.length >> 1]; });
      console.log(`perf ${view}: flying ${ms && ms.toFixed(1)} ms, parked-open ${ms2 && ms2.toFixed(1)} ms`);
      await p.close();
    }
  }
} finally { await browser.close(); srv.close(); }
