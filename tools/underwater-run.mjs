// The submersible racer's test drive in the real game: index.html in headless Chromium (Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright) on the card's path
// (SwiftShader here; the machine's own card with --realgpu, tools/browser-launch.mjs), on the developer address ?underwater=racer (src/flight/divedev.js: Damian 1020's shelf, by day),
// driven ONLY by keys through the game's control layer (the speeder's: W throttle, Q and E the dive planes, F and G the ballast heavier and lighter (G held: the emergency blow), Shift the
// jet burst, A and D steer, N the next mark). The dive runs on a fixed step of its own each frame (?step=), so a run goes the same way however slow the card; its clock is held still for
// each picture (the dive's own step set to nothing for the shot), the world's is not. Nothing is read back from the card by the tool (the game's own counter is reported: zero expected).
//
//   node tools/underwater-run.mjs [--realgpu] [--out docs/oceans/underwater-nav] [--step 0.1] [--w 960 --h 540]
//
// The drive: afloat at the start; flood the ballast, nose down and drive under; pictures at 20, 80 and 200 m going down; level off over the floor and cruise along it past the wreck and the
// vents (pictures at each, one from the glass nose); a turn; the emergency blow, nose up and the jet burst to the surface; the breach and the splash back down (pictures of both); afloat
// again at the end. Each step's numbers (sim time, depth, speed, vertical speed, the seabed under it, pitch, ballast, the hull, the warning) and the frames' times over it go to
// <out>/run.json and <out>/run.txt.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const REAL = realGpu(args), OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'oceans', 'underwater-nav'))), STEP = +opt('--step', 0.1), VW = +opt('--w', 960), VH = +opt('--h', 540);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.wasm': 'application/wasm', '.bin': 'application/octet-stream' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));
fs.mkdirSync(OUT, { recursive: true });
const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => {
  try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.filmGrain', '0'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ speedFx: 1, camLag: 1 })); } catch { /* fine */ }
  let s = 0x2545f491; Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; // (no random encounters on the way)
});
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.type() === 'error' || /terrarium: no dive/.test(m.text())) console.log('console:', m.text().slice(0, 240)); });
const T0 = Date.now();
await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&underwater=racer&step=${STEP}&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gputrack=1${REAL ? '' : '&gpureal=1'}`);
await p.waitForFunction(() => window.__pilot && window.__pilot.race && window.__pilot.race.active() && window.__pilot.race.race.isDive, null, { timeout: 180000, polling: 200 });
await p.mouse.click(VW / 2, VH / 2).catch(() => {}); // (the page's focus, for the keys)
console.log(`on the dive site after ${((Date.now() - T0) / 1000).toFixed(0)} s`);

const S = () => p.evaluate(() => { const rs = window.__pilot.race.race, s = rs.sub, st = window.__pilot.renderer && window.__pilot.renderer.stats; return { t: rs.t, depth: s.depth, z: s.z, speed: s.speed, vz: s.vz, alt: s.alt, pitch: s.pitch, psi: s.psi, mode: s.mode, ballast: s.ballast, hull: s.hull, warn: s.warn, wet: s.wet, out: s.out, msg: rs.msgs.length ? rs.msgs[rs.msgs.length - 1].text : '', msgT: rs.msgs.length ? rs.msgs[rs.msgs.length - 1].t : -1, mark: rs.target, readbacks: st && st.gpuFrame ? st.gpuFrame.readbacks : null }; });
const until = (fn, arg, ms = 600000) => p.waitForFunction(fn, arg, { timeout: ms, polling: 40 });
const down = (k) => p.keyboard.down(k), up = (k) => p.keyboard.up(k), tap = async (k) => { await p.keyboard.down(k); await p.waitForTimeout(60); await p.keyboard.up(k); await p.waitForTimeout(150); };
const steps = [];
let segAt = Date.now();
await p.evaluate(() => window.__pilot.race.perfReset());
/** A picture with the dive held still: its step set to nothing, two frames drawn, the picture, its step back. Records the numbers and the frames since the last. */
async function shot(name, note = '') {
  await p.evaluate(() => { const rs = window.__pilot.race.race; rs.__keep = rs.fixedDt; rs.fixedDt = 0; });
  await p.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
  const st = await S();
  const perf = await p.evaluate(() => window.__pilot.race.perf());
  const file = path.join(OUT, `${name}.png`);
  await p.screenshot({ path: file });
  await p.evaluate(() => { const rs = window.__pilot.race.race; rs.fixedDt = rs.__keep; window.__pilot.race.perfReset(); });
  const wall = (Date.now() - segAt) / 1000; segAt = Date.now();
  const row = { name, note, ...st, frames: perf.n, avgMs: +perf.avg.toFixed(2), p95Ms: +perf.p95.toFixed(2), maxMs: +perf.max.toFixed(2), wallS: +wall.toFixed(1) };
  steps.push(row);
  console.log(`${name.padEnd(14)} t ${st.t.toFixed(1).padStart(6)} s  depth ${st.depth.toFixed(1).padStart(6)} m  speed ${st.speed.toFixed(1).padStart(5)} m/s  vz ${st.vz.toFixed(1).padStart(5)}  seabed ${st.alt == null ? '-' : st.alt.toFixed(1).padStart(5)} m  pitch ${(st.pitch * 57.3).toFixed(0).padStart(4)}  ${st.mode.padEnd(7)} hull ${(st.hull * 100).toFixed(0)}%  frames ${perf.n} avg ${perf.avg.toFixed(1)} ms p95 ${perf.p95.toFixed(1)} ms  readbacks ${st.readbacks}  ${path.relative(ROOT, file)}`);
  return st;
}

try {
  // ── afloat at the start
  await until(() => window.__pilot.race.race.t > 2);
  await shot('01-afloat', 'afloat at the start, tanks blown');
  // ── down: the ballast to DIVE (two steps heavier), nose down, the jets on
  await tap('f'); await tap('f');
  await down('w'); await down('q');
  await until(() => window.__pilot.race.race.sub.depth >= 20); await shot('02-depth-20', 'going down: 20 m');
  await until(() => window.__pilot.race.race.sub.depth >= 80); await shot('03-depth-80', 'going down: 80 m');
  await until(() => window.__pilot.race.race.sub.depth >= 200); await shot('04-depth-200', 'going down: 200 m (CAUTION past 80% of the rating)');
  // ── level off over the floor: the planes up until level, the ballast to NEUTRAL
  await up('q'); await down('e');
  await until(() => window.__pilot.race.race.sub.pitch > -0.05);
  await up('e'); await tap('g');
  // ── cruise along the seabed toward the marks: the keys hold the floor about 8 m under the hull and the heading on the mark (a simple pilot of the tool's own, by keys alone)
  const cruise = async (secs, stopAt = null) => {
    const t1 = (await S()).t + secs;
    for (;;) {
      const s = await p.evaluate(() => { const rs = window.__pilot.race.race, h = rs.hudData().dive; return { t: rs.t, alt: rs.sub.alt, pitch: rs.sub.pitch, b: h.mark.bearing, dist: h.mark.dist, i: h.mark.i }; });
      if (s.t >= t1 || (stopAt && stopAt(s))) break;
      const wantP = Math.max(-0.35, Math.min(0.35, (s.alt - 8) * -0.04));
      if (s.pitch < wantP - 0.04) { await up('q'); await down('e'); } else if (s.pitch > wantP + 0.04) { await up('e'); await down('q'); } else { await up('q'); await up('e'); }
      if (s.b > 0.06) { await up('d'); await down('a'); } else if (s.b < -0.06) { await up('a'); await down('d'); } else { await up('a'); await up('d'); }
      await p.waitForTimeout(40);
    }
    for (const k of ['q', 'e', 'a', 'd']) await up(k);
  };
  await cruise(80, (s) => s.dist < 40);
  await shot('05-wreck', 'cruising over the floor at the wreck');
  await tap('v'); await tap('v'); // (the camera button: chase, close, nose)
  await until(() => window.__pilot.race.race.viewName === 'nose');
  await until((t) => window.__pilot.race.race.t > t + 0.4, (await S()).t);
  await shot('06-wreck-nose', 'the same from the glass nose');
  await tap('v');
  await until(() => window.__pilot.race.race.viewName === 'chase');
  await tap('n');
  await cruise(90, (s) => s.dist < 60);
  await shot('07-vents', 'the vent field');
  // ── a turn
  await down('d');
  const tTurn = (await S()).t;
  await until((t) => window.__pilot.race.race.t > t + 6, tTurn);
  await shot('08-turn', 'turning to starboard along the floor');
  await up('d');
  // ── up: the emergency blow (G held), nose up, the jet burst
  await down('g'); await down('e'); await down('Shift');
  await until(() => window.__pilot.race.race.sub.emergency || window.__pilot.race.race.sub.mode === 'surface');
  await up('g');
  await until(() => window.__pilot.race.race.sub.depth < 40); await shot('09-ascent-40', 'coming up: 40 m');
  await until(() => window.__pilot.race.race.sub.depth < 6); await shot('10-near-surface', 'just under the surface');
  await until(() => window.__pilot.race.race.sub.out && window.__pilot.race.race.sub.z > 0.5); await shot('11-breach', 'the breach');
  await up('e'); await up('Shift'); await up('w');
  await until(() => !window.__pilot.race.race.sub.out); await shot('12-splash', 'the splash back down');
  await until((t) => window.__pilot.race.race.t > t + 15, (await S()).t);
  await shot('13-afloat-end', 'afloat again');
} catch (e) {
  console.log('run failed:', e.message.split('\n')[0]);
  try { await p.screenshot({ path: path.join(OUT, 'failed.png') }); console.log('state:', JSON.stringify(await S())); } catch { /* gone */ }
  process.exitCode = 1;
} finally {
  const lines = [`underwater test drive (${REAL ? 'the machine\'s own card' : 'SwiftShader: frame times are the software card\'s'}), step ${STEP} s a frame, ${VW}x${VH}`, 'step            sim s   depth m  speed m/s  vz m/s  seabed m  pitch  ballast  hull  frames  avg ms  p95 ms  readbacks', ...steps.map((r) => `${r.name.padEnd(14)} ${r.t.toFixed(1).padStart(6)}  ${r.depth.toFixed(1).padStart(7)}  ${r.speed.toFixed(1).padStart(9)}  ${r.vz.toFixed(1).padStart(6)}  ${r.alt == null ? '       -' : r.alt.toFixed(1).padStart(8)}  ${(r.pitch * 57.3).toFixed(0).padStart(5)}  ${r.mode.padEnd(7)}  ${(r.hull * 100).toFixed(0).padStart(3)}%  ${String(r.frames).padStart(6)}  ${r.avgMs.toFixed(1).padStart(6)}  ${r.p95Ms.toFixed(1).padStart(6)}  ${String(r.readbacks).padStart(9)}`)];
  fs.writeFileSync(path.join(OUT, REAL ? 'run-realgpu.txt' : 'run.txt'), lines.join('\n') + '\n');
  fs.writeFileSync(path.join(OUT, REAL ? 'run-realgpu.json' : 'run.json'), JSON.stringify({ real: REAL, step: STEP, steps }, null, 1));
  console.log(`wrote ${path.relative(ROOT, path.join(OUT, REAL ? 'run-realgpu.txt' : 'run.txt'))} (${((Date.now() - T0) / 1000).toFixed(0)} s)`);
  await browser.close(); srv.close();
}
