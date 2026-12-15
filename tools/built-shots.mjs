// The built raceway, photographed in the real game: index.html in headless Chromium (Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright), on the developer
// address (?speeder=built&day=1 ...), the speeder put at a place on the track (the page's own __pilot handle) and its frames taken at 3x (960x540 of the game's 320x180).
// Writes docs/speeder/built/<name>.png and the frame times (docs/speeder/built/frame-times.txt).
//
//   node tools/built-shots.mjs                      every picture
//   node tools/built-shots.mjs --only overview,jump
//   node tools/built-shots.mjs --measure            the frame times with five rivals (software renderer; add --gpu for the card's path)
//   node tools/built-shots.mjs --seed b --world luna
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'speeder', 'built'))), only = opt('--only', null), WORLD = opt('--world', 'luna'), SEED = opt('--seed', 'b'), GPU = args.includes('--gpu');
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
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&speeder=built&world=${WORLD}&effects=${effects}&seed=${SEED}${GPU ? '&renderer=gpu' : ''}&${query}`);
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
  const base = 'rivals=3&auto=1&craft=hover-racer&day=1';  // (const `base` is the address's part: the track's own base is T)
  let T = null;
  if (want('overview') || want('deck') || want('turn') || want('ramps') || want('jump') || want('fork') || want('bridge') || want('gates') || want('maps')) {
    const { p, ctx } = await open(base);
    T = await track(p);
    console.log(JSON.stringify({ name: T.name, len: T.len | 0, laps: T.laps, jump: T.jump, fork: T.fork, ground: T.ground, bridges: T.bridges, hazard: T.hazard, hazards: T.hz }));
    // the overview: from high over the middle of the track, looking down on all of it
    if (want('overview')) {
      await p.evaluate(() => { const R = window.__pilot.race.race, tr = R.track; let cx = 0, cy = 0; for (const q of tr.pts) { cx += q.x; cy += q.y; } cx /= tr.pts.length; cy /= tr.pts.length; const s = R.speeder, g = tr.baseGround(cx, cy); s.x = cx; s.y = cy; s.z = g + 6; s.vx = s.vy = 0; s.psi = Math.PI / 2; s.crash = 0; R.player.hold = 1e9; R.viewName = 'show'; R.showAt = [-600, 0, 1250]; R.look.yaw = 0; R.cam = null; });
      await p.waitForTimeout(1500); await shot(p, 'overview');
      await p.evaluate(() => { const R = window.__pilot.race.race; R.showAt = [-1100, 600, 700]; }); await p.waitForTimeout(700); await shot(p, 'overview-oblique');
      await p.evaluate(() => { const R = window.__pilot.race.race; R.player.hold = 0; R.viewName = 'chase'; R.showAt = null; });
    }
    // the deck at speed, boosting, on the first straight with its lamp posts and a gate ahead
    if (want('deck')) {
      const st = T.gates.find((g, k) => k > 0 && g.deck) || T.gates[1], i = Math.max(2, st.i - 14);
      await place(p, { i, speed: 150 }); await p.keyboard.down('Shift'); await p.waitForTimeout(900); await shot(p, 'deck-speed'); await p.keyboard.up('Shift');
    }
    // a banked turn: the deck tilted, the craft in its plane
    if (want('turn')) {
      const k = T.banked[Math.floor(T.banked.length / 2)] ?? T.banked[0];
      await place(p, { i: Math.max(2, k - 9), speed: 115 }); await until(p, () => { const s = window.__pilot.race.race.speeder; return Math.abs(s.bank) > 0.22 && s.onDeck; }, null, 20000).catch(() => {});
      await shot(p, 'banked-turn');
    }
    // a ramp down to the ground and back up: the ground stretch's two ramps
    if (want('ramps') && T.ground) {
      const G = T.ground;
      await place(p, { i: G.a - G.R - 6, speed: 110, view: 'chase' }); await p.waitForTimeout(1100); await shot(p, 'ramp-down');
      await place(p, { i: G.b - 6, speed: 110 }); await p.waitForTimeout(1500); await shot(p, 'ramp-up');
    }
    // a jump in flight: from the side and behind, the craft over the gap and the pit under it
    if (want('jump') && T.jump) {
      for (let tries = 0; tries < 3; tries++) {
        await place(p, { i: T.jump.ks - 6, speed: 135, view: 'show', showAt: [-30, 9, 15] }); await p.keyboard.down('Shift');
        await until(p, () => { const s = window.__pilot.race.race.speeder; return s.air && s.airT > 0.42; }, null, 12000).catch(() => {});
        await shot(p, 'jump-air'); await p.keyboard.up('Shift');
        if ((await info(p)).air) break;
      }
      await p.waitForTimeout(1500); await place(p, { i: T.jump.ks - 22, speed: 130, view: 'chase', showAt: null }); await p.waitForTimeout(900); await shot(p, 'jump-approach');
      await place(p, { i: T.jump.ks - 6, speed: 135, view: 'chase', showAt: null }); await p.keyboard.down('Shift');
      await until(p, () => { const s = window.__pilot.race.race.speeder; return s.air && s.airT > 0.55; }, null, 12000).catch(() => {});
      await shot(p, 'jump-chase'); await p.keyboard.up('Shift');
    }
    // the fork: from behind and above the split, the deck's branch and the ground shortcut going off
    if (want('fork') && T.fork) {
      await place(p, { i: T.fork.a - 5, speed: 100, view: 'chase' }); await p.waitForTimeout(700); await shot(p, 'fork-approach');
      await place(p, { i: T.fork.a + 3, speed: 70, route: 0, view: 'show', showAt: [-70, 0, 55] }); await p.waitForTimeout(800); await shot(p, 'fork');
      await place(p, { i: T.fork.j1 + 6, speed: 80, route: 1, view: 'chase' }); await p.waitForTimeout(900); await shot(p, 'fork-shortcut');
    }
    // a bridge over the pit (the chasm here)
    if (want('bridge')) {
      const br = T.bridges[0] || { a: 120 };
      await place(p, { i: br.a - 4, speed: 105, view: 'show', showAt: [-60, 18, 28] }); await p.waitForTimeout(1100); await shot(p, `bridge-${T.hazard}`);
    }
    // the two styles of gate
    if (want('gates')) {
      for (const style of ['arch', 'ring']) {
        const g = T.gates.find((q) => q.style === style && q.deck && !q.alt);
        if (!g) continue;
        await place(p, { i: g.i - 10, speed: 80, view: 'chase' }); await p.waitForTimeout(900); await shot(p, `gate-${style}`);
      }
    }
    // the minimaps: the 2D map with the branch, the 3D map at the fork and over the jump
    if (want('maps')) {
      if (T.fork) { await place(p, { i: T.fork.a - 2, speed: 100, view: 'chase' }); await p.waitForTimeout(2600); await shot(p, 'map3d-fork'); await p.evaluate(() => { window.__pilot.race.race.mapSetting = '2d'; }); await p.waitForTimeout(250); await shot(p, 'map2d-branches'); await p.evaluate(() => { window.__pilot.race.race.mapSetting = 'auto'; }); }
      if (T.jump) { await place(p, { i: T.jump.ks - 8, speed: 135 }); await p.waitForTimeout(2200); await shot(p, 'map3d-jump'); }
      if (T.ground) { await place(p, { i: T.ground.a - T.ground.R - 3, speed: 110 }); await p.waitForTimeout(2200); await shot(p, 'map3d-ramps'); }
    }
    await ctx.close();
  }
  // the chasm: the same bridge over a chasm (the developer's say: the world here is a volcanic one, lava by itself)
  if (want('chasm')) {
    const { p, ctx } = await open(`${base}&hazard=chasm`);
    const L = await track(p), br = L.bridges[0] || { a: 120 };
    await place(p, { i: br.a - 4, speed: 105, view: 'show', showAt: [-60, 18, 28] }); await p.waitForTimeout(1100); await shot(p, 'bridge-chasm');
    if (L.jump) { await place(p, { i: L.jump.ks - 14, speed: 120, view: 'chase' }); await p.waitForTimeout(1500); await shot(p, 'jump-chasm'); }
    await ctx.close();
  }
  // the lava: the same, over a lava channel (a hot world, or the developer's say)
  if (want('lava')) {
    const { p, ctx } = await open(`${base}&hazard=lava`);
    const L = await track(p), br = L.bridges[0] || { a: 120 };
    await place(p, { i: br.a - 4, speed: 105, view: 'show', showAt: [-60, 18, 28] }); await p.waitForTimeout(1100); await shot(p, 'bridge-lava');
    if (L.jump) { await place(p, { i: L.jump.ks - 14, speed: 120, view: 'chase' }); await p.waitForTimeout(1500); await shot(p, 'jump-lava'); }
    await ctx.close();
  }
  // the night: the lamps' pools on the deck, a night side site
  if (want('night')) {
    const { p, ctx } = await open('rivals=3&auto=1&craft=hover-racer&day=0&night=1');
    const N = await track(p), st = N.gates.find((g, k) => k > 0 && g.deck) || N.gates[1];
    console.log('night', JSON.stringify(await info(p)));
    await place(p, { i: Math.max(2, st.i - 16), speed: 120 }); await p.waitForTimeout(1100); await shot(p, 'night-lights');
    await place(p, { i: Math.max(2, st.i - 3), speed: 20, view: 'show', showAt: [-90, 30, 45] }); await p.waitForTimeout(900); await shot(p, 'night-overview');
    await ctx.close();
  }
  // the frame times: the player close and five rivals in view, on the deck at speed (the world's draw, the browser's own, a software renderer unless there's a card)
  if (args.includes('--measure')) {
    const { p, ctx } = await open('rivals=5&auto=1&craft=hover-racer&day=1');
    const M = await track(p);
    const rounds = [];
    for (let r = 0; r < 3; r++) {
      await place(p, { i: Math.max(2, M.gates[1 + r].i - 6), speed: 120 });
      await p.evaluate(() => window.__pilot.race.perfReset());
      await p.waitForTimeout(5000);
      rounds.push(await p.evaluate(() => { const q = window.__pilot.race.perf(), R = window.__pilot.race.race; return { ...q, chunks: R.nChunks, models: R.view().models.length, panels: R.view().models.reduce((n, m) => n + (m.poly ? m.poly.length : 0), 0) }; }));
    }
    const med = (k) => rounds.map((x) => x[k]).sort((a, b) => a - b)[1];
    const line = `built track, player close + 5 rivals (${M.name}, ${(M.len / 1000).toFixed(1)} km): world draw ${med('avg').toFixed(1)} ms average, ${med('p95').toFixed(1)} at the 95th, ${med('max').toFixed(1)} worst, medians of 3 rounds of ${rounds.map((x) => x.n).join('/')} frames; deck chunks in view ${rounds.map((x) => x.chunks).join('/')}, models ${rounds.map((x) => x.models).join('/')}, deck panels ${rounds.map((x) => x.panels).join('/')} (${GPU ? 'renderer GPU; headless Chromium, SwiftShader standing in for a card' : 'software; headless Chromium, no graphics card'})`;
    times.push(line); console.log(line);
    await ctx.close();
  }
  if (times.length) fs.appendFileSync(path.join(OUT, 'frame-times.txt'), `${times.join('\n')}\n`);
} finally { await browser.close(); srv.close(); }
