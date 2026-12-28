// GAS GIANT CLOUD RACING in the real game (docs/cloud-racing/): index.html in Chromium (SwiftShader here; --realgpu for the installed Chrome on a real card,
// tools/browser-launch.mjs), the card's frame at 1X on the HIGH preset. The developer's address ?cloudrace=sagan|huygens sets the ship down on the
// aerostat's pad and enters the race; with &auto=1 a stand-in flies the ship round the racing line (src/flight/cloudrace.js newGhost: the ship moved along
// the line kinematically, not flown by its drive). The scripted lap: the stand-in put at points of the lap in turn (the start box with the field, the
// platforms' ring, the funnel gate, the dive, the stream, the gate in the deck with a strike, the upwind leg, the finish card), a few frames each, a
// picture each; the racing hub's EVENTS page at the spire; the Huygens Carrier's start. Prints the frame times (SwiftShader's here: not the card's).
//   node tools/cloud-race-shots.mjs [--out DIR] [--only name,name] [--scale 3] [--frames N] [--realgpu]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchOptions, realGpu, loadChromium } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'cloud-racing'))), ONLY = opt('--only', '').split(',').filter(Boolean);
const K = Number(opt('--scale', 3)), FRAMES = Number(opt('--frames', 6)), SYSTEM = 'mw1:-1.0.0.11';
const want = (n) => !ONLY.length || ONLY.includes(n);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const REAL = realGpu();
const browser = await chromium.launch(REAL ? launchOptions(true) : { args: ['--use-gl=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
fs.mkdirSync(OUT, { recursive: true });
const times = [];

async function open(query) {
  const ctx = await browser.newContext({ viewport: { width: 320 * K, height: 180 * K } });
  await ctx.addInitScript((c3) => {
    try {
      localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.renderScale', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic');
      localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu', tone: 'filmic', bakedLight: true, renderScale: 1, aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: c3, dof: true }));
    } catch { /* fine */ }
  }, REAL ? 'high' : 'off');
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error' || /cloud|terrarium/i.test(m.text())) console.log('console', m.type(), m.text().slice(0, 240)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${SYSTEM}&${query}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session, null, { timeout: 120000 });
  await p.evaluate(async () => { const { SpaceRenderer } = await import('/src/flight/render.js'), P = SpaceRenderer.prototype; if (!P.__count) { P.__count = true; window.__frames = 0; window.__ms = []; const f0 = P.render; P.render = function (...a) { const t0 = performance.now(); const r = f0.apply(this, a); window.__ms.push(performance.now() - t0); window.__frames++; return r; }; } });
  return { p, ctx };
}
const frames = (p, n) => p.evaluate(async (n) => { const goal = window.__frames + n; await new Promise((ok) => { const t = () => (window.__frames >= goal ? ok() : setTimeout(t, 40)); t(); }); }, n);
const msOf = (p) => p.evaluate(() => { const a = window.__ms.slice(-6).sort((x, y) => x - y); window.__ms.length = 0; return a.length ? +a[Math.floor(a.length / 2)].toFixed(1) : null; });
async function shot(p, name, info = {}, n = FRAMES) {
  await frames(p, n);
  const ms = await msOf(p);
  const file = path.join(OUT, `${name}.png`);
  await p.screenshot({ path: file });
  times.push(`${name}: ${ms} ms a frame (median of the last frames; ${REAL ? 'the real card' : 'SwiftShader'})${Object.keys(info).length ? ` ${JSON.stringify(info)}` : ''}`);
  console.log(path.relative(ROOT, file), ms, 'ms', JSON.stringify(info));
}
/** The stand-in (and the race) put on the lap: d m short of gate k, the race's clock at t, the field round it (ahead and behind by `spread` m), held there; view: chase | cockpit. */
const place = (p, q) => p.evaluate((q) => {
  const C = window.__pilot.cloud, R = C.race, g = C.ghost, G = R.track.gates, gate = G[q.k % G.length];
  R.phase = 'run'; R.t = q.t ?? 20 + q.k * 12; R.player.gatesDone = q.k; R.player.si = -1; R.player.lap = 0; R.freeze = q.freeze ?? true;
  g.s = gate.s - q.d; g.v = q.v ?? 230; g.hold = true; g.boostT = 0;
  const spread = q.spread ?? [-260, 320, 700, -650, 1100];
  R.racers.filter((r) => !r.player).forEach((r, i) => { r.s = g.s + (spread[i] ?? 0); r.v = 230; r.gatesDone = q.k; });
  window.__pilot.session.views.ship = q.view || 'chase';
  if (window.__pilot.session.look) window.__pilot.session.look = null;
  return { gate: gate.k, hang: gate.hang, lane: gate.lane, alt: +gate.alt.toFixed(2) };
}, q);
/** The sun put up over the aerostat (the mission clock moved on by part of a turn of the world: morning light, the sun some 40 degrees up). */
const daylight = (p, want = 0.65) => p.evaluate(async (want) => {
  const W = await import('/src/flight/world3d.js'), v3 = W.v3, S = window.__pilot.session, C = window.__pilot.cloud, R = C.race, sc = S.scene, b = sc.byId[R.track.bodyId];
  const ap = (await import('/src/flight/aerostat.js')).aerostatById(sc, R.track.apId), n0 = v3.norm(ap.P), sun = v3.norm(v3.mul(b.c, -1));
  let best = 0, bd = 9;
  for (let i = 0; i < 192; i++) { const dt = (i / 192) * b.period, up = W.rotate(n0, b.axis, b.spin + (Math.PI * 2 * dt) / b.period), up2 = W.rotate(n0, b.axis, b.spin + (Math.PI * 2 * (dt + b.period / 192)) / b.period), d = v3.dot(up, sun), rising = v3.dot(up2, sun) > d; if (rising && Math.abs(d - want) < bd) { bd = Math.abs(d - want); best = dt; } }
  S.mt0 += best;
  return { moved: Math.round(best), sun: +(want).toFixed(2) };
}, want);
/** A strike forced at cell i: the race's clock set to just before its stroke (it charges, then strikes in the next frames). */
const strikeAt = (p, i, lead = 0.05, freeze = true) => p.evaluate(([i, lead, freeze]) => { const R = window.__pilot.cloud.race, c = R.track.cells[i]; const n = Math.ceil((R.t - c.phase) / c.period) + 1; R.t = c.phase + n * c.period - lead; R.freeze = freeze; return { cell: i, near: c.near }; }, [i, lead, freeze]);

try {
  if (want('hub')) {
    const { p, ctx } = await open('cloudrace=sagan&mode=hub');
    await p.waitForFunction(() => window.__pilot.hubPanel, null, { timeout: 60000 });
    await frames(p, 30); // (the hub lays its courses out a frame at a time)
    await shot(p, 'hub-events');
    await p.evaluate(() => { const ui = window.__pilot.hubPanel; ui.page = 4; ui.sels[4] = 2; }); await shot(p, 'hub-disciplines');
    await ctx.close();
  }
  if (['box', 'ring', 'funnel', 'dive', 'stream', 'cloud', 'upwind', 'finish'].some(want)) {
    const { p, ctx } = await open('cloudrace=sagan&rivals=4&auto=1&seed=shots');
    await p.waitForFunction(() => window.__pilot.cloud && window.__pilot.cloud.race, null, { timeout: 60000 });
    console.log('daylight', JSON.stringify(await daylight(p)));
    if (want('box')) {
      // in the box, the lights coming: the field abreast, the start gate hung between the platforms ahead
      await p.waitForFunction(() => window.__pilot.cloud.race.phase !== 'stage', null, { timeout: 60000 });
      await p.evaluate(() => { const R = window.__pilot.cloud.race; R.phase = 'grid'; R.t = -2.4; window.__pilot.session.views.ship = 'chase'; });
      await shot(p, 'start-box', { phase: 'grid' });
    }
    if (want('ring')) { const i = await place(p, { k: 1, d: 520 }); await shot(p, 'platform-ring', i); }
    if (want('funnel')) { const i = await place(p, { k: 3, d: 600 }); await shot(p, 'funnel-gate', i); }
    if (want('dive')) { const i = await place(p, { k: 5, d: 1400 }); await shot(p, 'dive', i); }
    if (want('stream')) { const i = await place(p, { k: 7, d: 1800 }); await shot(p, 'stream-tailwind', i); }
    if (want('cloud')) {
      // (the stand-in 550 m short of the near cell by gate 8, along the line: the cell ahead and a little to the side)
      const c = await p.evaluate(() => window.__pilot.cloud.race.track.cells.findIndex((x) => x.k === 8 && x.near));
      const d = await p.evaluate((c) => { const T = window.__pilot.cloud.race.track, C = T.cells[c], g = T.gates[8]; let best = null; for (const q of T.pts) { if (q.z < C.z0 || q.z > C.z1) continue; const e = Math.hypot(q.x - C.x, q.y - C.y); if (!best || e < best.e) best = { e, s: q.s }; } return g.s - best.s + 550; }, c);
      const i = await place(p, { k: 8, d });
      await strikeAt(p, c, 0.5); await shot(p, 'cloud-charge', { ...i, cell: c });
      // (the bolt's return stroke lasts 0.08 s, less than a SwiftShader frame: for the picture its phase is pinned at the stroke, render.js stepBolts wrapped here)
      await p.evaluate(async () => { const { SpaceRenderer } = await import('/src/flight/render.js'), P = SpaceRenderer.prototype; if (!P.__pin) { P.__pin = true; const f0 = P.stepBolts; P.stepBolts = function (t) { const r = f0.call(this, t); for (const q of this.bolts || []) if (q.cloudRace && window.__pinBolt) { q.ph = { reach: 1, leader: 0.7, stroke: 1, flash: 0.9 }; q.over = false; } return window.__pinBolt ? Math.max(r, 0.9) : r; }; } window.__pinBolt = true; });
      await strikeAt(p, c, 0.01, false); await frames(p, 1); await p.evaluate(() => { window.__pilot.cloud.race.freeze = true; }); await shot(p, 'cloud-strike', { ...i, cell: c }, 2);
      await p.evaluate(() => { window.__pinBolt = false; });
    }
    if (want('cockpit')) { const i = await place(p, { k: 6, d: 1500, view: 'cockpit' }); await shot(p, 'cockpit-dive', { ...i, view: 'cockpit' }); await p.evaluate(() => { window.__pilot.session.views.ship = 'chase'; }); } // (the race's column steps over the pitch markers' band where the cockpit puts the nose)
    if (want('upwind')) { const i = await place(p, { k: 11, d: 2000 }); await shot(p, 'upwind-headwind', i); }
    if (want('finish')) {
      // the last gate (the start gate again) just ahead; the stand-in let go through it
      await place(p, { k: 0, d: 300, t: 176 });
      await p.evaluate(() => { const C = window.__pilot.cloud, R = C.race, G = R.track.gates; R.player.gatesDone = G.length; R.player.splits = G.map((_, i) => 10 + i * 11); C.ghost.s += R.track.length; C.ghost.hold = false; R.freeze = false; });
      await p.waitForFunction(() => window.__pilot.cloud.race && window.__pilot.cloud.race.player.finished != null, null, { timeout: 60000 });
      await shot(p, 'finish-card', await p.evaluate(() => window.__pilot.cloud.race.result));
    }
    await ctx.close();
  }
  if (want('huygens')) {
    const { p, ctx } = await open('cloudrace=huygens&rivals=4&auto=1&seed=shots');
    await p.waitForFunction(() => window.__pilot.cloud && window.__pilot.cloud.race, null, { timeout: 60000 });
    console.log('daylight', JSON.stringify(await daylight(p)));
    const i = await place(p, { k: 1, d: 700 }); await shot(p, 'huygens-deck', i);
    const j = await place(p, { k: 4, d: 600 }); await shot(p, 'huygens-pods', j);
    await ctx.close();
  }
} finally {
  if (times.length) {
    // (a run of some of the pictures keeps the other pictures' lines)
    const file = path.join(OUT, `frame-times${REAL ? '-realgpu' : ''}.txt`), was = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : [], mine = new Set(times.map((l) => l.split(':')[0]));
    fs.writeFileSync(file, `${[...was.filter((l) => !mine.has(l.split(':')[0])), ...times].join('\n')}\n`);
  }
  await browser.close(); srv.close();
}
