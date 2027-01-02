// Frame pacing in and around the gas and ice giants (the smoothness push, 2026-12-30; docs/engine/giant-perf.md): dev/giant-shots.html's views run frame after frame with the
// clock going (1/60 s a frame), and lightning grown live by the renderer as in flight (a flash born at the first frame: its leader, its strokes; or the storm's own strikes).
// For each view: the frame's time (render plus the wait for the card, as the shots measure it) as median, p90, p99, worst and the count over 16.7 ms; render's own processor ms;
// and the frame cut into parts (tools/drive-profile-parts.mjs's, plus the air's setup, the lightning's growth and its passes): each part's processor ms and, on a card with timer
// queries (a real one), its card ms. Readbacks and syncs as the game counts them.
//
//   node tools/giant-perf.mjs [--realgpu] [--frames 40] [--only air|light|orbit|NAMES] [--out DIR] [--diff DIR] [--cpuprofile] [--json FILE]
//     --only air      the views inside and just over the air (Mavis 1102, the ice giant, the generated giant)
//     --only light    the lightning: flashes grown live (a bolt, a superbolt, a megaflash's walk, the ice giant's far deep flashes), and the storm's own strikes for 600 frames
//     --only orbit    the giants from orbit and high up, the rings, the rings' shadow
//     NAMES           any views by name, comma-separated (giant:view, or giant:view+flash where flash is one of FLASHES' names)
//   --q '&outpack=1': more of the page's address (docs/engine/d3d-outputs.md: the packed passes forced on SwiftShader).
//   --out DIR: each view's picture (its last frame; a flash's at a fixed frame) and run.json. --diff DIR: each picture against DIR's of the same name (levels of 255).
//   --cpuprofile: V8's sampling profile of each view, its top functions by self time.
//   --realgpu (or SW_REAL_GPU=1): the machine's own card (tools/browser-launch.mjs); else SwiftShader, whose frame times say only how the work is spread.
// One full run (no --only) is about 3 minutes on the RTX, under 8 on SwiftShader with --frames 20.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, decodePng } from './png.mjs';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const outDir = path.resolve(opt('--out', path.join(os.tmpdir(), `giant-perf-${process.pid}`))), frames = +opt('--frames', 40), only = opt('--only', null), diffDir = opt('--diff', null), jsonOut = opt('--json', null);
const cpuProfile = args.includes('--cpuprofile'), finish = opt('--finish', null); // (--finish 'air march,overlays,...': SwiftShader's card split by waits)

/** The flashes a view can carry (grown live from the first frame): [kind, dist km, seed, tle, the frame whose picture is kept]. */
export const FLASHES = {
  bolt: { kind: 'down', dist: 18, seed: 5, shotAt: 12 },
  intra: { kind: 'intra', dist: 3, seed: 3, shotAt: 12 },
  super: { kind: 'super', dist: 22, seed: 4, tle: 'none', shotAt: 14 },
  mega: { kind: 'mega', dist: 60, seed: 3, shotAt: 30 },
  spider: { kind: 'spider', dist: 20, seed: 6, shotAt: 30 },
  deepfar: { kind: 'deep', dist: 220, seed: 9, shotAt: 12 },
  gap: { kind: 'gap', dist: 60, seed: 4, shotAt: 12 },
  sprite: { kind: 'super', dist: 700, seed: 21, tle: 'sprite', shotAt: 20 },
};
export const SETS = {
  air: ['mavis:inside', 'mavis:deep', 'mavis:gap', 'mavis:tops25', 'mavis:alt80', 'mavis:speed', 'mavis:between', 'mavis:water', 'ice:inside', 'ice:deep', 'ice:tops25', 'gen:inside', 'gen:tops25'],
  light: ['mavis:nbetween+bolt', 'mavis:ninside+intra', 'mavis:nbetween+super', 'mavis:nbetween+mega', 'mavis:ntops+spider', 'ice:nbelow+deepfar', 'ice:ngap+gap', 'mavis:nhigh150+sprite', 'mavis:nbetween+storm', 'ice:nbelow+storm'],
  orbit: ['mavis:orbit', 'mavis:alt600', 'mavis:alt250', 'mavis:archhigh', 'mavis:arch', 'mavis:rshadowgap', 'ice:orbit', 'ice:alt250', 'gen:orbit'],
};
const list = only ? (SETS[only] || only.split(',')) : [...SETS.air, ...SETS.light, ...SETS.orbit];

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(buf);
  });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const chromium = await loadChromium(), real = realGpu(args), browser = await chromium.launch(launchOptions(real));
const p = await (await browser.newContext({ viewport: { width: 1000, height: 600 } })).newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await p.goto(`http://127.0.0.1:${srv.address().port}/dev/giant-shots.html?gpu=1${opt('--q', '')}`);
await p.waitForFunction(() => window.giantShotsReady, null, { timeout: 240000 });

// the parts: drive-profile-parts.mjs's, and this area's own (the air's setup on the processor, the lightning grown and laid out, its passes, the rings over the air)
const timerOn = await p.evaluate(async () => {
  const { createSectionTimer } = await import('/src/bench/section-timer.js');
  const { PART_METHODS } = await import('/tools/drive-profile-parts.mjs');
  const { gpuDevice } = await import('/src/render/gpu/context.js');
  const extra = [
    ['/src/flight/haze.js', 'GiantAir', ['prepare'], 'air setup'],
    ['/src/flight/render.js', 'SpaceRenderer', ['stepBolts', 'placeFlashes', 'storm'], 'lightning cpu'],
    ['/src/flight/render-post.js', 'GraphicsRenderer', ['drawBolts'], 'lightning'],
    ['/src/flight/render-post.js', 'GraphicsRenderer', ['airRings'], 'rings in air'],
    ['/src/flight/render-post.js', 'GraphicsRenderer', ['airMarch'], 'air march cpu'],
    // (the end of the frame, gpuTail, which drive-profile-parts.mjs counts as 'post': its pieces apart)
    ['/src/flight/gpu-overlays-draw.js', 'GpuOverlays', ['overlays'], 'overlays'],
    ['/src/flight/render-post.js', 'GraphicsRenderer', ['overlays'], 'overlays cpu'],
    ['/src/render/gpu/frame.js', 'GpuFrame', ['upload'], 'upload'],
    ['/src/flight/render-post.js', 'GraphicsRenderer', ['postOnCard'], 'post passes'],
  ];
  // (one renderer's page: its context made on the first shot, so the timer is made then)
  const T = (window.gperf = { timer: null, frames: [], rows: [] });
  const make = async () => {
    const dev = gpuDevice();
    if (!dev) return false;
    T.timer = createSectionTimer({ gl: dev.gl });
    for (const [url, cls, methods, part, absorb] of [...PART_METHODS, ...extra]) {
      let C = null;
      try { C = (await import(url))[cls]; } catch { C = null; }
      if (!C || !C.prototype) continue;
      for (const m of methods) T.timer.wrap(C.prototype, m, part, !!absorb);
    }
    const { GraphicsRenderer } = await import('/src/flight/render-post.js');
    T.timer.wrap(GraphicsRenderer.prototype, 'render', 'render');
    // (the card's picture put on the page's canvas (render-post.js gpuTail's drawImage): its own part, so a wait there is not taken for the frame's end passes)
    for (const C of [window.CanvasRenderingContext2D, window.OffscreenCanvasRenderingContext2D]) if (C) T.timer.wrap(C.prototype, 'drawImage', 'canvas copy');
    return true;
  };
  T.make = make;
  // (--finish, for SwiftShader, which has no timer queries: each part's card work waited for at its edges by a one-pixel read of the tool's own (never the game's), so the wall
  // clock between the waits is the part's; the frame's times are then the measuring's, not the game's)
  T.finishOn = (names) => {
    const dev = gpuDevice(), gl = dev.gl, px = new Uint8Array(4), fb = gl.createFramebuffer(), t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const wait = () => {
      const was = gl.getParameter(gl.FRAMEBUFFER_BINDING), rb = gl.getParameter(gl.READ_BUFFER);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.readBuffer(gl.COLOR_ATTACHMENT0);
      (window.__swReadbackQuiet || ((f) => f()))(() => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px));
      gl.bindFramebuffer(gl.FRAMEBUFFER, was); if (was) gl.readBuffer(rb);
    };
    T.fin = {};
    let depth = 0;
    for (const [url, cls, methods, part] of [...PART_METHODS, ...extra]) {
      if (!names.includes(part)) continue;
      import(url).then((M) => {
        const C = M[cls]; if (!C) return;
        for (const m of methods) {
          const f = Object.prototype.hasOwnProperty.call(C.prototype, m) ? C.prototype[m] : null;
          if (!f) continue;
          C.prototype[m] = function (...a) { if (depth++) { try { return f.apply(this, a); } finally { depth--; } } wait(); const t0 = performance.now(); try { return f.apply(this, a); } finally { wait(); T.fin[part] = (T.fin[part] || 0) + performance.now() - t0; depth--; } };
        }
      });
    }
  };
  await window.giantShots.shot('mavis:alt600', { warm: 0, reps: 1 }); // (the card made)
  // (what the loading screen builds before play, built here too (render/warm-list.js: the 3D lightning's and the wisps' programs), so the first flash is timed as in the game)
  { const { WARM_LIST } = await import('/src/render/warm-list.js'); for (const it of WARM_LIST) if (it.id === 'giant-lightning' || it.id === 'giant-clouds') { try { it.run(); } catch { /* as at first use */ } } }
  await make();
  return T.timer.available;
});

if (finish) { await p.evaluate((n) => window.gperf.finishOn(n.split(',')), finish); await new Promise((ok) => setTimeout(ok, 500)); }
const q = (a, f) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(f * s.length))]; };
const f1 = (x) => (x == null ? '  -  ' : x.toFixed(1).padStart(5));
const cmp = (a, b) => {
  let s = 0, worst = 0, over8 = 0;
  for (let k = 0; k < a.data.length; k += 4) {
    const d = Math.max(Math.abs(a.data[k] - b.data[k]), Math.abs(a.data[k + 1] - b.data[k + 1]), Math.abs(a.data[k + 2] - b.data[k + 2]));
    s += d; worst = Math.max(worst, d); if (d > 8) over8++;
  }
  const px = a.data.length / 4;
  return { mean: +(s / px).toFixed(3), worst, over8: +(100 * over8 / px).toFixed(2) };
};
fs.mkdirSync(outDir, { recursive: true });
const cdp = cpuProfile ? await p.context().newCDPSession(p) : null;
if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); }
const out = [];
console.log(`${'view'.padEnd(26)} frame: med   p90   p99 worst >16.7 | js: med worst | wait for the card | card parts (median ms; ${timerOn ? 'timer queries' : 'no timer: processor parts only'})`);
for (const name of list) {
  const [vn, fx] = name.split('+'), flash = fx && fx !== 'storm' ? FLASHES[fx] : null, storm = fx === 'storm';
  const n = storm ? Math.max(frames, 600) : flash ? Math.max(frames, flash.kind === 'mega' ? 240 : 60) : frames;
  if (cdp) await cdp.send('Profiler.start');
  const r = await p.evaluate(async ([vn, flash, storm, n]) => {
    const T = window.gperf, rows = [];
    const hook = { begin: () => { T.timer.beginFrame(rows.length); if (T.fin) for (const k in T.fin) T.fin[k] = 0; }, end: () => { rows.push({ cpu: T.timer.endFrame().cpu, card: T.fin ? { ...T.fin } : null }); } };
    const o = await window.giantShots.run(vn, { frames: n, warm: 4, flash, storm, hook, shotAt: flash ? flash.shotAt : undefined });
    for (let k = 0; k < 60 && T.timer.notes.pending; k++) { await new Promise((ok) => setTimeout(ok, 30)); for (const c of T.timer.poll()) if (rows[c.tag]) rows[c.tag].card = c.card; }
    for (const c of T.timer.poll()) if (rows[c.tag]) rows[c.tag].card = c.card;
    return { ...o, rows };
  }, [vn, flash, storm, n]);
  let top = null;
  if (cdp) {
    const { profile } = await cdp.send('Profiler.stop');
    const self = new Map(), dt = profile.timeDeltas, byId = new Map(profile.nodes.map((x) => [x.id, x]));
    const tot = dt.reduce((s, x) => s + x, 0) / 1000;
    profile.samples.forEach((id, i) => { const nd = byId.get(id), cf = nd.callFrame, k = `${cf.functionName || '(anon)'} ${cf.url.split('/').slice(-2).join('/')}:${cf.lineNumber + 1}`; self.set(k, (self.get(k) || 0) + (dt[i] || 0) / 1000); });
    top = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 24).map(([k, v]) => ({ fn: k, ms: +(v / r.ms.length).toFixed(3), share: +(v / tot).toFixed(3) }));
  }
  if (r.error || r.skip) { console.log(`${name.padEnd(26)} ${r.error || r.skip}`); out.push({ name, error: r.error || r.skip }); continue; }
  const ms = r.ms, js = r.js, over = ms.filter((x) => x > 16.7).length;
  const parts = {}, cpu = {};
  for (const row of r.rows) {
    for (const [k, v] of Object.entries(row.card || {})) (parts[k] || (parts[k] = [])).push(v);
    for (const [k, v] of Object.entries(row.cpu || {})) (cpu[k] || (cpu[k] = [])).push(v);
  }
  const med = (o) => Object.fromEntries(Object.entries(o).map(([k, a]) => [k, +q(a, 0.5).toFixed(2)]).filter(([, v]) => v >= 0.05).sort((a, b) => b[1] - a[1]));
  const worstOf = (o) => Object.fromEntries(Object.entries(o).map(([k, a]) => [k, +Math.max(...a).toFixed(2)]).filter(([, v]) => v >= 0.5).sort((a, b) => b[1] - a[1]));
  const wait = ms.map((x, i) => x - js[i]);
  const row = { name, frames: ms.length, frame: { median: q(ms, 0.5), p90: q(ms, 0.9), p99: q(ms, 0.99), worst: Math.max(...ms), over16: over }, js: { median: q(js, 0.5), worst: Math.max(...js) }, wait: { median: q(wait, 0.5), worst: Math.max(...wait) }, card: med(parts), cpu: med(cpu), cpuWorst: worstOf(cpu), readbacks: r.readbacks, syncs: r.syncs, air: r.air && r.air.nbx ? `${r.air.nbx}x${r.air.nby}` : null, top, series: ms.map((x, i) => ({ ms: +x.toFixed(2), js: +js[i].toFixed(2), cpu: Object.fromEntries(Object.entries(r.rows[i]?.cpu || {}).filter(([, v]) => v >= 0.3).map(([k, v]) => [k, +v.toFixed(2)])), card: r.rows[i]?.card ? Object.fromEntries(Object.entries(r.rows[i].card).map(([k, v]) => [k, +v.toFixed(3)])) : null })) };
  const file = path.join(outDir, `${name.replace(/[:+]/g, '-')}.png`), img = decodePng(Buffer.from(r.url.split(',')[1], 'base64'));
  fs.writeFileSync(file, encodePng(img));
  if (diffDir) { const other = path.join(diffDir, path.basename(file)); row.diff = fs.existsSync(other) ? cmp(img, decodePng(fs.readFileSync(other))) : null; }
  out.push(row);
  const cardS = Object.entries(row.card).slice(0, 7).map(([k, v]) => `${k} ${v}`).join(', ');
  console.log(`${name.padEnd(26)} ${f1(row.frame.median)} ${f1(row.frame.p90)} ${f1(row.frame.p99)} ${f1(row.frame.worst)} ${String(over).padStart(4)}  | ${f1(row.js.median)} ${f1(row.js.worst)} | wait ${f1(row.wait.median)} | ${cardS || '-'}`);
  console.log(`${''.padEnd(26)} cpu: ${Object.entries(row.cpu).slice(0, 8).map(([k, v]) => `${k} ${v}`).join(', ')}${Object.keys(row.cpuWorst).length ? ` | worst: ${Object.entries(row.cpuWorst).slice(0, 4).map(([k, v]) => `${k} ${v}`).join(', ')}` : ''}${row.diff ? ` | diff mean ${row.diff.mean} worst ${row.diff.worst} >8: ${row.diff.over8}%` : ''}  readbacks ${row.readbacks ?? '-'} syncs [${(row.syncs || []).join(', ')}]`);
  if (top) for (const t of top.slice(0, +(opt("--top", 8)))) console.log(`${''.padEnd(28)}${t.ms.toFixed(2).padStart(6)} ms/frame  ${t.fn}`);
}
const all = out.filter((r) => r.frame);
if (all.length) {
  const meds = all.map((r) => r.frame.median);
  console.log(`\n${all.length} views: worst median ${Math.max(...meds).toFixed(1)} ms (${all.find((r) => r.frame.median === Math.max(...meds)).name}), frames over 16.7 ms: ${all.reduce((s, r) => s + r.frame.over16, 0)} of ${all.reduce((s, r) => s + r.frames, 0)}, readbacks ${all.reduce((s, r) => s + (r.readbacks || 0), 0)}`);
}
fs.writeFileSync(jsonOut ? path.resolve(jsonOut) : path.join(outDir, 'run.json'), JSON.stringify({ real, timer: timerOn, frames, views: out }, null, 1));
console.log(`pictures and run.json in ${outDir}`);
console.log(real ? 'real card' : 'SwiftShader (not a card: frame times are not the game\'s)');
if (errors.length) console.log(`page errors:\n${[...new Set(errors)].slice(0, 20).join('\n')}`);
await browser.close();
srv.close();
