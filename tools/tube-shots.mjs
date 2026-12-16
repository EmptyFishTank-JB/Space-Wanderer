// The tube track, photographed in the real game: index.html in headless Chromium (Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright), on the developer address
// (?speeder=tube ...), the craft put at a place on the line (the page's own __pilot handle: TubeSession.put) and its frames taken at 3x (960x540 of the game's 320x180).
// Writes docs/speeder/tube/<name>.png and the frame times (docs/speeder/tube/frame-times.txt).
//
//   node tools/tube-shots.mjs                      every picture
//   node tools/tube-shots.mjs --only floor,wall
//   node tools/tube-shots.mjs --measure [--gpu]    the frame times over a lap
//   node tools/tube-shots.mjs --seed b --world luna --craft hover-racer
//   node tools/tube-shots.mjs --drop --out docs/speeder/tube   the synthetic big drop (tests/fixtures/drop-track-fixture.mjs, laid in place of the Lava Noodle's module): the crest, halfway down, the bottom with the speed over the top
//   node tools/tube-shots.mjs --tube lava-noodle --world venus [--measure]   the Lava Noodle's pictures (docs/speeder/tube/lava-noodle/: the start grid on skids, a drop, a climb, the loop, a corkscrew, the minimap)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const TUBE_FILE = opt('--tube', ''), OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'speeder', 'tube', TUBE_FILE || ''))), only = opt('--only', null), WORLD = opt('--world', ''), SEED = opt('--seed', 'a'), CRAFT = opt('--craft', 'hover-racer'), GPU = args.includes('--gpu');
const DROP = args.includes('--drop');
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

const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ speedFx: 1, camLag: 1 })); } catch { /* none */ } });
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });
let dropInfo = null;
if (DROP) { // (the big drop's line served as the Lava Noodle's module: the game loads it by name, ?tube=lava-noodle)
  const { dropTrack } = await import(pathToFileURL(path.join(ROOT, 'tests', 'fixtures', 'drop-track-fixture.mjs')).href), J = dropTrack(); dropInfo = J.info;
  const TRACK = { id: 'lava-noodle', name: 'Big Drop', line: { points: J.points, length: J.length }, markers: Object.entries(J.markers).map(([name, q]) => ({ name, p: q })) };
  await p.route('**/src/tracks/data/lava-noodle.js', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: `export const TRACK = ${JSON.stringify(TRACK)};` }));
}
await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&speeder=tube${WORLD ? `&world=${WORLD}` : ''}&effects=1&seed=${SEED}&craft=${CRAFT}&view=chase&day=1${TUBE_FILE || DROP ? `&tube=${TUBE_FILE || 'lava-noodle'}` : ''}${GPU ? '&renderer=gpu' : ''}`);
await p.waitForFunction(() => window.__pilot && window.__pilot.race && window.__pilot.race.active(), null, { timeout: 120000 });
const shot = async (name) => { const file = path.join(OUT, `${name}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file)); };
// the start grid: the craft sitting on its skids, before the lights (the clock set back a little: the countdown is a real-time one)
if (TUBE_FILE || args.includes('--grid')) { await p.evaluate(() => { const r = window.__pilot.race.race.race; if (r.phase === 'grid') r.t = Math.min(r.t, -3.7); }); await p.waitForTimeout(250); await shot('grid-skids'); await p.evaluate(() => { window.__pilot.race.race.viewName = 'show'; }); await p.waitForTimeout(300); await shot('grid-skids-model'); await p.evaluate(() => { window.__pilot.race.race.viewName = 'chase'; }); }
await p.waitForFunction(() => window.__pilot.race.race.race.phase === 'run', null, { timeout: 30000 });
await p.waitForFunction(() => window.__pilot.race.race.race.t > 2.6, null, { timeout: 30000 }); // (the GO is gone from the middle of the picture)
const put = (a) => p.evaluate((q) => { const R = window.__pilot.race.race; return R.put(q.s, q.th || 0, q.speed ?? 150, q); }, a);
if (DROP) {
  const I = dropInfo, speedNow = () => p.evaluate(() => { const c = window.__pilot.race.race.speeder; return { s: c.s, v: c.v, top: c.P.top, air: c.air }; });
  await p.evaluate(() => { for (const q of window.__pilot.race.race.race.power) q.back = 1e9; });
  await put({ s: I.s0 - 250, th: 0, speed: 154, view: 'chase' }); await p.keyboard.down('w');
  const until = async (pred, ms = 20000) => { const t0 = Date.now(); for (;;) { const c = await speedNow(); if (pred(c) || Date.now() - t0 > ms) return c; await p.waitForTimeout(40); } };
  let c = await until((q) => q.s >= I.s0 + 20); await shot('big-drop-crest'); console.log(JSON.stringify(c));
  c = await until((q) => q.s >= I.s1 + 60); await shot('big-drop-mid'); console.log(JSON.stringify(c));
  c = await until((q) => q.s >= I.s3 - 12); await shot('big-drop-bottom'); console.log(JSON.stringify(c), `${(c.v / c.top).toFixed(2)} x top`);
  await p.keyboard.up('w'); await browser.close(); srv.close(); process.exit(0);
}
/** The track's own story, for choosing places: pieces and open zones and pickups. */
const info = await p.evaluate(() => {
  const R = window.__pilot.race.race, T = R.tube, tr = R.track;
  return { L: T.L, name: tr.name, pieces: T.pieces.map((q) => ({ type: q.type, s0: q.s0, s1: q.s1, look: q.look, open: q.open || null })), pickups: tr.pickups.map((q) => ({ kind: q.kind, s: q.s, th: q.th })), gates: tr.gates.map((g) => g.s), laps: tr.laps };
});
console.log(JSON.stringify({ name: info.name, L: info.L | 0, laps: info.laps, pieces: info.pieces.map((q) => `${q.type}${q.open ? '(' + q.open + ')' : ''}:${q.look}:${q.s0 | 0}-${q.s1 | 0}`).join(' ') }));
if (TUBE_FILE) {
  // a named track: the places worth a picture, found from the line itself (the biggest drop and climb over 300 m, the loop where it stands the craft on its head, the corkscrew where the frame rolls most about the line)
  const at = await p.evaluate(() => {
    const T = window.__pilot.race.race.tube, L = T.L, out = {}, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    // the drop: the most height lost over 300 m of line that is not a tight bend; the climb and the loop: the steepest place (the loop's rising leg), and where the frame is most upside down after it
    let drop = { v: 0, s: 0 }, steep = { v: -1, s: 0 };
    for (let s = 0; s < L; s += 8) {
      const z0 = T.tubeAt(s).center[2], z1 = T.tubeAt(s + 300).center[2]; let tight = 0; for (let d = 0; d <= 300; d += 30) tight = Math.max(tight, Math.hypot(...T.tubeAt(s + d).curvature));
      if (tight < 1 / 200 && z0 - z1 > drop.v) drop = { v: z0 - z1, s };
      const tz = T.tubeAt(s).tangent[2]; if (tz > steep.v) steep = { v: tz, s };
    }
    let top = { v: 2, s: steep.s }; for (let d = 0; d < 500; d += 4) { const nz = T.tubeAt(steep.s + d).normal[2]; if (nz < top.v) top = { v: nz, s: steep.s + d }; }
    out.drop = drop; out.climb = { v: steep.v, s: steep.s - 150 }; out.loop = { s0: top.s - 200, s1: top.s };
    let ck = { v: 0, s: 0 };
    for (let s = 0; s < L; s += 12) {
      let roll = 0;
      for (let d = 0; d < 120; d += 12) { const a = T.tubeAt(s + d), b = T.tubeAt(s + d + 12), ax = [a.tangent[1] * b.tangent[2] - a.tangent[2] * b.tangent[1], a.tangent[2] * b.tangent[0] - a.tangent[0] * b.tangent[2], a.tangent[0] * b.tangent[1] - a.tangent[1] * b.tangent[0]], l = Math.hypot(...ax) || 1, k = ax.map((v) => v / l), ang = Math.asin(Math.min(1, l)), c = Math.cos(ang), sn = Math.sin(ang), u = a.normal, kd = dot(k, u), kx = [k[1] * u[2] - k[2] * u[1], k[2] * u[0] - k[0] * u[2], k[0] * u[1] - k[1] * u[0]], ut = [u[0] * c + kx[0] * sn + k[0] * kd * (1 - c), u[1] * c + kx[1] * sn + k[1] * kd * (1 - c), u[2] * c + kx[2] * sn + k[2] * kd * (1 - c)], cr = [ut[1] * b.normal[2] - ut[2] * b.normal[1], ut[2] * b.normal[0] - ut[0] * b.normal[2], ut[0] * b.normal[1] - ut[1] * b.normal[0]]; roll += Math.asin(Math.max(-1, Math.min(1, dot(cr, b.tangent)))) * 1; }
      if (Math.abs(roll) > ck.v) ck = { v: Math.abs(roll), s };
    }
    out.corkscrew = ck; out.L = L;
    return out;
  });
  console.log(JSON.stringify(at));
  await p.evaluate(() => { for (const q of window.__pilot.race.race.race.power) q.back = 1e9; }); // (no power-up in the way of the pictures of the slopes)
  const hold = async (keys, ms, name) => { if (!want(name)) return; for (const k of keys) await p.keyboard.down(k); await p.waitForTimeout(ms); await shot(name); for (const k of keys) await p.keyboard.up(k); };
  await put({ s: at.drop.s + 20, th: 0, speed: 152, view: 'chase' }); await hold(['w'], 1000, 'drop');
  await put({ s: at.drop.s + 20, th: 0, speed: 152, view: 'chase' }); await hold(['w'], 2100, 'drop-fast'); // (further down it: the speed at its highest)
  await put({ s: at.drop.s + 20, th: 0, speed: 152, view: 'chase', boost: 1 }); await hold(['w', 'Shift'], 1700, 'drop-boost'); // (the same drop on the boost: the highest speed)
  await put({ s: at.climb.s, th: 0, speed: 150, view: 'chase' }); await hold(['w'], 1500, 'climb');
  await put({ s: at.loop.s0, th: 0, speed: 150, view: 'chase' }); await hold(['w'], 900, 'loop'); await put({ s: at.loop.s1 - 60, th: 0, speed: 150, view: 'chase' }); await hold(['w'], 300, 'loop-top');
  await put({ s: at.corkscrew.s + 20, th: 0, speed: 150, view: 'chase' }); await hold(['w'], 700, 'corkscrew');
  if (want('minimap')) { await put({ s: at.L * 0.45, th: 0, speed: 150, view: 'chase' }); await p.waitForTimeout(900); await shot('minimap-3d'); await p.screenshot({ path: path.join(OUT, 'minimap-3d-crop.png'), clip: { x: 8, y: 106, width: 196, height: 196 } }); await p.keyboard.press('n'); await p.waitForTimeout(300); await shot('minimap-2d'); await p.keyboard.press('n'); }
}
const mid = (q) => (q.s0 + q.s1) / 2;
const pick = (f) => info.pieces.find(f);
const settle = async (ms = 900) => { await p.waitForTimeout(ms); };
const closedStraight = pick((q) => q.type === 'straight' && !q.role && q.s1 - q.s0 > 100 && !q.open) || pick((q) => q.type === 'sweeper' && !q.open);
const glass = info.pieces.find((q) => !q.open && q.look !== 'opaque' && (q.type === 'sweeper' || q.type === 'straight' || q.type === 'hill') && q.s1 - q.s0 > 200);
const frames = [];

try {
  if (!TUBE_FILE) {
  if (want('floor')) { await put({ s: mid(closedStraight) - 60, th: 0, speed: 150, view: 'chase' }); await settle(); await shot('floor'); }
  if (want('wall')) { await put({ s: mid(closedStraight) - 60, th: 1.45, speed: 150, view: 'chase' }); await settle(1300); await shot('wall'); }
  if (want('ceiling')) { await put({ s: mid(closedStraight) - 60, th: 3.0, speed: 150, view: 'chase' }); await settle(1500); await shot('ceiling'); }
  const ck = pick((q) => q.type === 'corkscrew');
  if (want('corkscrew') && ck) { await put({ s: ck.s0 + (ck.s1 - ck.s0) * 0.42, th: 0, speed: 160, view: 'chase' }); await settle(500); await shot('corkscrew'); await settle(700); await shot('corkscrew-2'); }
  const hp = pick((q) => q.open === 'half');
  if (want('halfpipe') && hp) { await put({ s: mid(hp) - 40, th: 0.9, speed: 140, view: 'chase' }); await settle(1100); await shot('halfpipe'); }
  const tg = pick((q) => q.open === 'trough');
  if (want('trough') && tg) { await put({ s: mid(tg) - 40, th: 0.2, speed: 140, view: 'chase' }); await settle(1100); await shot('trough'); }
  if (want('glass') && glass) { await put({ s: mid(glass) - 60, th: 0, speed: 130, view: 'chase' }); await settle(1000); await shot(`glass-${glass.look}`); }
  for (const look of ['clear', 'framed', 'opaque']) {
    const q = info.pieces.find((x) => !x.open && x.look === look && (x.type === 'sweeper' || x.type === 'straight') && x.s1 - x.s0 > 200);
    if (want('looks') && q) { await put({ s: mid(q) - 60, th: 0, speed: 130, view: 'chase' }); await settle(1000); await shot(`look-${look}`); }
  }
  if (want('powerup') && info.pickups.length) { const k = info.pickups.find((x) => x.kind === 'over') || info.pickups[0]; await put({ s: k.s - 90, th: k.th, speed: 120, view: 'chase' }); await settle(250); await shot(`powerup-${k.kind}`); }
  if (want('overcharge')) { const k = info.pickups.find((x) => x.kind === 'over') || info.pickups[0]; await put({ s: k.s - 40, th: k.th, speed: 170, view: 'chase', ov: 4.5 }); await p.keyboard.down('w'); await settle(1500); await shot('overcharge'); await p.keyboard.up('w'); }
  if (want('minimap')) { await put({ s: info.L * 0.3, th: 0, speed: 150, view: 'chase' }); await settle(900); await shot('minimap-3d'); await p.keyboard.press('n'); await settle(300); await shot('minimap-2d'); await p.keyboard.press('n'); }
  if (want('loop')) { const lp = pick((q) => q.type === 'loop'); if (lp) { await put({ s: lp.s0 + (lp.s1 - lp.s0) * 0.5, th: 0, speed: 170, view: 'chase' }); await settle(500); await shot('loop-top'); } }
  }
  if (args.includes('--measure')) {
    // a lap on the driver: the frame times of the world's draw, and the polygons handed over
    await p.evaluate(() => { const R = window.__pilot.race.race; R.auto = true; R.put(R.track.start.s, R.track.start.theta, 0, { view: 'chase' }); window.__pilot.race.perfReset(); });
    const t0 = Date.now(), got = [];
    while (Date.now() - t0 < 60000) { await p.waitForTimeout(1500); got.push(await p.evaluate(() => { const R = window.__pilot.race.race, f = window.__pilot.race.perf(); return { s: R.speeder.s | 0, v: R.speeder.speed | 0, avg: f.avg, p95: f.p95, max: f.max, polys: R.polys, chunks: R.nChunks, phase: R.race.phase }; })); }
    const last = got[got.length - 1], avgs = got.map((g) => g.avg).filter(Boolean), polys = got.map((g) => g.polys);
    const txt = `tube time trial, ${GPU ? 'GPU' : 'CPU'} path, software renderer, craft ${CRAFT}, world ${WORLD}\nworld draw ms: avg ${last.avg.toFixed(1)}, p95 ${last.p95.toFixed(1)}, max ${last.max.toFixed(1)} (over ${got.length * 1.5} s of driving)\npolygons handed to the renderer: avg ${(polys.reduce((a, b) => a + b, 0) / polys.length) | 0}, max ${Math.max(...polys)}\nsamples: ${got.map((g) => `${g.avg.toFixed(0)}ms@${g.s}`).join(' ')}\n`;
    fs.writeFileSync(path.join(OUT, `frame-times${GPU ? '-gpu' : ''}.txt`), txt); console.log(txt);
  }
} finally { await browser.close(); srv.close(); }
void frames;
