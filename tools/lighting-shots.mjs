// Lighting, photographed in the real game: a speeder race at night on the built raceway (the lamp posts' pools on the deck, the
// halos on the lamps, the headlight and the hover glows), index.html in headless Chromium (Playwright from $PLAYWRIGHT or
// /opt/node-tools/node_modules/playwright), the frames taken at 3x (960x540 of the game's 320x180). Run it from the tree to be photographed
// (it serves its own tree), so the same script makes the "before" and the "after".
//
//   node tools/lighting-shots.mjs --out DIR [--world luna] [--seed b] [--gpu]
//   -> DIR/race-night-deck.png, race-night-posts.png, race-night-turn.png
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'lighting'))), only = opt('--only', null), WORLD = opt('--world', 'luna'), SEED = opt('--seed', 'b'), GPU = args.includes('--gpu');
const want = (n) => (only ? only.split(',').includes(n) : !args.includes('--measure'));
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
const times = [];

/** A fresh page on a built track; query: the address's parts. */
async function open(query, effects = 1) {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript((fx) => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ speedFx: fx, camLag: 1 })); } catch { /* fine */ } }, effects);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&speeder=built&world=${WORLD}&effects=${effects}&night=1&day=0&seed=${SEED}${GPU ? '&renderer=gpu' : ''}&${query}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.race && window.__pilot.race.active(), null, { timeout: 90000 });
  await p.waitForFunction(() => window.__pilot.race.race.race.phase === 'run', null, { timeout: 30000 });
  return { p, ctx };
}
const shot = async (p, name) => { const file = path.join(OUT, `${name}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file)); };
/** Put the player's speeder on a route's point i (lat m off its middle), at a speed, on the deck (or the ground), facing along; the boost topped up. */
const place = (p, a) => p.evaluate((q) => {
  const R = window.__pilot.race.race, s = R.speeder, tr = R.track, P = tr.routes[q.route || 0], pt = P[((q.i % P.length) + P.length) % P.length], hd = q.psi ?? pt.hd, lat = q.lat || 0;
  s.x = pt.x - Math.sin(pt.hd) * lat; s.y = pt.y + Math.cos(pt.hd) * lat; s.psi = hd;
  s.z = tr.surface(s.x, s.y, pt.z + 3) + (s.hover || 1.6); s.vx = Math.cos(hd) * (q.speed ?? 100); s.vy = Math.sin(hd) * (q.speed ?? 100); s.vz = 0; s.air = false; s.fell = null; s.crash = 0; s.crashed = false; s.offT = 0; s.deckZ = pt.deck ? pt.z : null; s.boost = 1; s.hull = 1;
  R.player.hold = 0; R.player.graceT = 3; R.lag.q = null; if (q.view) R.viewName = q.view; R.showAt = q.showAt || null;
  return { z: s.z, deck: pt.deck, kind: pt.kind };
}, a);
const info = (p) => p.evaluate(() => { const R = window.__pilot.race.race, s = R.speeder, tr = R.track; return { speed: s.speed, air: s.air, bank: s.bank, onDeck: s.onDeck, fell: s.fell, z: s.z, kind: tr.pts[R.hint] && tr.pts[R.hint].kind, hint: R.hint, night: R.night, chunks: R.nChunks, map: R.view().hud.map.view }; });
const until = (p, fn, arg, ms = 30000) => p.waitForFunction(fn, arg, { timeout: ms, polling: 30 });
const track = (p) => p.evaluate(() => { const tr = window.__pilot.race.race.track; const J = tr.jumps[0], B = tr.branches[0], G = tr.groundRun; return { n: tr.pts.length, jump: J && { i0: J.i0, ks: J.ks, kl: J.kl, ls: J.ls, le: J.le }, fork: B && { a: B.a, b: B.b, j1: B.j1, j2: B.j2, R: B.R, len: B.pts.length }, ground: G && { a: G.a, b: G.b, R: G.R }, bridges: tr.bridges, hazard: tr.hazardKind, name: tr.name, gates: tr.gates.map((g) => ({ k: g.k, i: g.i, style: g.style, deck: g.deck, alt: !!g.alt })), banked: tr.pts.map((q, i) => ({ i, b: q.bank, d: q.deck, k: q.kind, r: q.rail })).filter((q) => q.d && q.k === 'deck' && Math.abs(q.b) > 0.28).map((q) => q.i), pts: tr.pts.length, hz: tr.hazards.map((h) => ({ kind: h.kind, why: h.why, i0: h.i0, i1: h.i1 })), len: tr.length, laps: tr.laps }; });

try {
  const { p } = await open('rivals=3&auto=1&craft=hover-racer');
  const T = await track(p);
  const st = T.gates.find((g, k) => k > 0 && g.deck) || T.gates[1];
  await place(p, { i: Math.max(2, st.i - 14), speed: 60, view: 'chase' }); await p.waitForTimeout(1200); await shot(p, 'race-night-deck');
  await place(p, { i: Math.max(2, st.i - 30), speed: 35, view: 'show', showAt: [-40, 12, 9] }); await p.waitForTimeout(1200); await shot(p, 'race-night-posts');
  const k = T.banked[Math.floor(T.banked.length / 2)] ?? T.banked[0];
  await place(p, { i: Math.max(2, k - 9), speed: 70, view: 'chase' }); await p.waitForTimeout(1500); await shot(p, 'race-night-turn');
} finally { await browser.close(); srv.close(); }
