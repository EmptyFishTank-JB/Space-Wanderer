// The hover racer (the tile) on the starting grid, photographed in the real game on the card path (headless Chromium, Playwright, developer address): its canopy is parked open during the countdown,
// closes after the go (the launch's sequence: the tip comes down 0.4-2.4 s, the lift 2.4-3.0 s), and the rivals' do the same. Writes docs/racer/:
//   grid-0..4.png        a ground race's grid seen from outside: countdown (open), the go, the canopy closing, nearly shut, closed and flying
//   tube-grid-0..2.png   the same on a tube race grid (open, closing, closed)
//   close-up-open.png / close-up-closing.png   the player's craft close, to see the canopy's parts move together and clear the pilot
//   cockpit-closing.png  the player's own cockpit view while the canopy closes
//
//   node tools/racer-shots.mjs [--only grid,tube,close,cockpit] [--out DIR]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'racer'))), only = opt('--only', null), WORLD = opt('--world', 'luna');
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


const q = (kind) => `speeder=${kind}&world=luna&rivals=5&effects=0&craft=hover-racer`;
try {
  if (want('grid')) {
    const p = await open(`${q('circuit')}&view=show`, true);
    await p.evaluate(HELPERS);
    // the launch's clock runs from the first moment of the countdown, faster than real time (BOARD.launchRate): the canopy is open at 0, tips down by ~1.1 s, lifts down by ~1.4 s, shut well before the go (4.2 s)
    await p.evaluate(() => { window.__S.showCam = { eye: [8.5, 7.0, 5.0], look: [0, 0, 2.2] }; window.__freeze(); });
    await shot(p, 'grid-0');
    for (const [n, t] of [[1, 0.5], [2, 0.5], [3, 0.5], [4, 3.0]]) { await p.evaluate(async (t) => { await window.__run(t); window.__freeze(); }, t); console.log('t', n, 'player boarding u =', await p.evaluate(() => window.__S.skids.get(window.__S.race.player.id).u), 'race t', await p.evaluate(() => window.__S.race.t)); await shot(p, `grid-${n}`); }
    // the rivals beside it, on the same grid at the go
    await p.evaluate(() => { window.__S.showCam = { eye: [-16, 14, 8], look: [4, -3, 1.5] }; });
    await shot(p, 'grid-rivals-go');
    await p.close();
  }
  if (want('tube')) {
    // the tube race: the session stepped by hand (TubeSession.step, 1/60 s), the launch's clock as on the ground grid
    const p = await open(`${q('tube')}&view=show&seed=a`, true);
    await p.evaluate(() => {
      const S = window.__pilot.race.race, R = S.race, orig = S.step.bind(S); window.__S = S;
      window.__freeze = () => { S.step = () => []; };
      window.__run = (secs) => { S.step = orig; for (let i = 0; i < Math.round(secs * 60); i++) orig(1 / 60, { steer: 0, throttle: 1, brake: 0, boost: false, drift: false }); };
      window.__u = () => { const k = S.skids && S.skids.get(R.player.id); return k && k.u; };
    });
    await p.evaluate(() => { window.__S.showCam = { eye: [8.5, 7.0, 5.0], look: [0, 0, 2.2] }; window.__freeze(); });
    await shot(p, 'tube-grid-0');
    for (const [n, t] of [[1, 0.45], [2, 0.5], [3, 4.0]]) { await p.evaluate((t) => { window.__run(t); window.__freeze(); }, t); console.log('tube', n, 'u =', await p.evaluate(() => window.__u()), 't', await p.evaluate(() => window.__S.race.t)); await shot(p, `tube-grid-${n}`); }
    await p.close();
  }
  if (want('close')) {
    for (const [name, u] of [['close-up-open', 0], ['close-up-closing', 1.4], ['close-up-closed', 3.0]]) {
      const p = await open(`${q('circuit')}&view=show`, true);
      await p.evaluate(HELPERS); await p.evaluate(async (u) => { window.__board(u); window.__S.showCam = { eye: [7.5, 6.5, 4.6], look: [0, 0, 1.9] }; window.__freeze(); }, u);
      await shot(p, name); await p.close();
    }
  }
  if (want('cockpit')) {
    // the player's own view while the canopy closes: the launch's clock set to 0 (open), 1.4 (the tip coming down), 2.6 (the lift coming down) and closed
    const p = await open(`${q('circuit')}&view=cockpit`, true);
    await p.evaluate(HELPERS);
    for (const [name, u] of [['cockpit-open', 0], ['cockpit-closing', 1.4], ['cockpit-closing-2', 2.6], ['cockpit-closed', 4]]) { await p.evaluate((u) => { window.__board(u); window.__freeze(); }, u); await shot(p, name); }
    await p.close();
  }
} finally { await browser.close(); srv.close(); }
