// THE WORLD SOAK (docs/crash-memory/README.md): one page of the game visits many worlds and places in turn, the way play goes from world to world, and
// after each visit records what the page holds: the JS heap (after a full garbage collection, CDP), the card's live GL objects and an estimate of their
// bytes (tools/gl-ledger-lib.mjs wraps the context's create/delete/upload calls), the game's own caches (src/render/resource-life.js memoryReport) and,
// on a real card, the card's memory in use (nvidia-smi). A page that keeps what it no longer needs climbs visit after visit; a page that lets go
// reaches a plateau. Written to OUT/soak[-realgpu].json and a table on the console.
//   node tools/world-soak.mjs [--visits 30] [--route NAME,NAME,...] [--out DIR] [--frames 90] [--realgpu] [--sites] [--tag T] [--buffers (the big typed arrays by where they were made)] [--sample (the JS heap by the function that made it)] [--snap 3,12 (heap snapshots after those visits: tools/heap-diff.mjs)]
//   [--stay N --step 25 (then N frames where the route ended, measured every 25)] [--lose (the card's context lost and given back after the route)]
// The route (default): the plant views of tools/flora-v4-shots.mjs (docs/flora/v4/views.json) BEFORE (flora generation off) and AFTER, then Sol (Earth,
// Mars, the Moon), Mavis (Tamsin), Mavis 1102's gas giant (in its air), a generated alien world, and back and forth, until --visits. SwiftShader unless
// --realgpu (tools/browser-launch.mjs); here the frame times are a software card's, and the bytes are the same either way (the ledger counts what the
// game asks for, not what the driver does with it).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { installLedger, ledgerReport, installBufferLedger, bufferReport } from './gl-ledger-lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const REAL = realGpu(args), OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'crash-memory'))), NV = Number(opt('--visits', 30)), FRAMES = Number(opt('--frames', REAL ? 240 : 90));
const views = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'flora', 'v4', 'views.json'), 'utf8')).views.map((v) => [v.name, v]));
// the places: a plant view (its planned camera), or a world's ground at a latitude and longitude, or a gas giant's air
const G = (system, body, lat, lon, up, name) => ({ kind: 'ground', name, system, body, lat, lon, up });
const PLACES = {
  'sol-earth': G('real:sol', 'earth', 50.5, 10, 30, 'sol-earth'), 'sol-mars': G('real:sol', 'mars', 18.4, -134, 40, 'sol-mars'), 'sol-moon': G('real:sol', 'moon', 0.7, 23.5, 20, 'sol-moon'),
  'tamsin': G('mw1:-1.0.0.11', 'pw', 12, 40, 30, 'tamsin'), 'alien': G('mw1:10.-2.-8.2', 'p3', 20, 30, 10, 'alien'),
  'giant-air': { kind: 'air', name: 'giant-air', system: 'mw1:-1.0.0.11', up: 60 }, 'giant-high': { kind: 'air', name: 'giant-high', system: 'mw1:-1.0.0.11', up: 3000 },
};
for (const n of ['forest', 'boreal', 'savanna', 'desert', 'tundra', 'grove', 'rainforest']) if (views[n]) {
  PLACES[`${n}-before`] = { ...views[n], kind: 'view', name: `${n}-before`, gen: false, vname: n };
  PLACES[`${n}-after`] = { ...views[n], kind: 'view', name: `${n}-after`, gen: true, vname: n };
}
const ROUND = ['forest-before', 'boreal-before', 'savanna-before', 'desert-before', 'tundra-before', 'grove-before', 'boreal-after', 'savanna-after', 'desert-after', 'tundra-after', 'grove-after', 'forest-after',
  'sol-earth', 'sol-mars', 'sol-moon', 'tamsin', 'giant-air', 'giant-high', 'alien', 'rainforest-after', 'boreal-after', 'sol-earth', 'tamsin', 'giant-air', 'desert-after', 'alien', 'sol-mars', 'savanna-after', 'sol-moon', 'forest-after'];
const routeArg = opt('--route', ''), SNAPS = opt('--snap', '').split(',').filter(Boolean).map(Number);
const route = (routeArg ? routeArg.split(',') : Array.from({ length: NV }, (_, i) => ROUND[i % ROUND.length])).filter((n) => PLACES[n] || console.log(`(no place ${n})`)).map((n) => PLACES[n]);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.bin': 'application/octet-stream', '.webmanifest': 'application/json' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); }
    if (!REAL && u === '/src/render/gpu/context.js') buf = Buffer.from(String(buf).replace('FRAME_STALL_MS = 1500', 'FRAME_STALL_MS = 1e9').replace('WARM_LIMIT_MS = 150000, STEP_LIMIT_MS = 45000, BUDGET_MS = 60000', 'WARM_LIMIT_MS = 1e9, STEP_LIMIT_MS = 1e9, BUDGET_MS = 1e9'));
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));
const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });
await ctx.addInitScript((real) => {
  window.__floraFarMs = real ? 2.5 : 4000; window.__floraGenMs = real ? 2 : 4000; // (a software card's frames are slow: the plants' jobs given more of each, so a visit settles in a few)
  try { for (const [k, x] of [['uiSize', '1'], ['hudStyle', 'classic'], ['renderScale', '1'], ['filmGrain', '0'], ['colorFringes', '0'], ['darkCorners', '0']]) localStorage.setItem(`space-wanderer.${k}`, x);
    localStorage.setItem('space-wanderer.graphics', JSON.stringify({ tone: 'filmic', bakedLight: true, aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: 'high', dof: false, renderScale: 1 })); } catch { /* fine */ }
  if (!real) window.__terrainShadowSlow = true;
}, REAL);
await ctx.addInitScript(installLedger);
const BUFS = args.includes('--buffers'), SAMPLE = args.includes('--sample');
if (BUFS) await ctx.addInitScript(installBufferLedger);
const page = await ctx.newPage();
let crashed = null;
page.on('crash', () => { crashed = 'the page crashed'; });
page.on('pageerror', (e) => console.log('page error:', e.message.slice(0, 300)));
page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('console error:', m.text().slice(0, 300)); });
const cdp = await ctx.newCDPSession(page);
if (SAMPLE) await cdp.send('HeapProfiler.startSampling', { samplingInterval: 32768 });
// the sampled heap's live bytes by the function that made them (the sampling heap profiler: about one allocation in 32 KB recorded with its stack)
const sampled = async (n = 12) => {
  const { profile } = await cdp.send('HeapProfiler.getSamplingProfile'), by = new Map();
  const walk = (node, stack) => {
    const f = node.callFrame, here = f.url ? `${f.functionName || '(anon)'} ${f.url.replace(/^https?:\/\/[^/]+/, '')}:${f.lineNumber + 1}` : null, st = here ? [here, ...stack].slice(0, 2) : stack;
    if (node.selfSize && st.length) { const k = st.join(' < '); by.set(k, (by.get(k) || 0) + node.selfSize); }
    for (const c of node.children || []) walk(c, st);
  };
  walk(profile.head, []);
  return [...by].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, b]) => ({ site: k, mb: +(b / 1048576).toFixed(2) }));
};
const first = route[0], start = first.system || 'real:sol';
await page.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&hudshot=1&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gputrack=1&gpureal=1&system=${encodeURIComponent(start)}&terrain=unified&terrainv=4${REAL ? '' : '&terrainmat=0'}&nearcloud=0&cloudlayers=low&cloudshadow=0`);
await page.waitForFunction((x) => window.__pilot && window.__pilot.session && window.__pilot.session.systemId === x && !!window.__pilot.session.scene, start, { timeout: 240000 }).then((h) => h.dispose()); // (a boolean: a predicate that returns the scene leaves Playwright a handle on it, which keeps that scene alive for the page's life)
await page.waitForTimeout(1500);
await page.evaluate(() => { const pl = window.__pilot; pl.devOcean({ mode: 'ground' }); if (!pl.freeCam) pl.enterFreeCam(); if (pl.showOrbits) pl.command('orbits'); });

// in the page: go there (a direct switch to another system: the pilot's arrive, as a resumed flight or the developer's jump does), the free camera put down
const placeJs = async (v) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot;
  if (v.system && v.system !== pl.session.systemId) { (window.__leftScenes ??= []).push({ id: pl.session.systemId, ref: new WeakRef(pl.session.scene), bodies: pl.session.scene.bodies.map((b) => new WeakRef(b)) }); pl.devOcean({ system: v.system, mode: 'ground' }); } // (a weak hold on the scene left: still alive after a full collection, something keeps it)
  globalThis.__floraGen = v.gen === false ? false : undefined;
  const s = pl.session, sc = s.scene, Vv = W.v3;
  if (!pl.freeCam) pl.enterFreeCam();
  const fc = pl.freeCam, sh = s.ship;
  let body, p, f, u;
  if (v.kind === 'view') {
    body = sc.byId[v.body]; s.mt0 = v.mt - s.t; W.advance(sc, v.mt); p = v.p; f = v.f; u = v.u;
  } else {
    body = v.kind === 'air' ? sc.bodies.find((b) => b.type === 'gas_giant' || b.type === 'giant' || /giant/.test(b.type || '')) : sc.byId[v.body];
    if (!body) return `no body ${v.body || 'giant'} in ${s.systemId}`;
    const D = Math.PI / 180, n = v.kind === 'air' ? Vv.norm([0.3, 0.2, 0.93]) : W.atLatLon(body, v.lat * D, v.lon * D), h = v.kind === 'air' ? 0 : W.relief(body, n);
    p = Vv.mul(n, body.R + h + v.up / 1000);
    const e = Vv.norm(Vv.cross([0, 0, 1], n)); f = Vv.norm(Vv.add(e, Vv.mul(n, -0.08))); u = Vv.norm(Vv.cross(Vv.cross(f, n), f)); if (Vv.dot(u, n) < 0) u = Vv.mul(u, -1);
  }
  const wp = (b) => Vv.add(body.c, W.fromBody(body, b)), wd = (b) => W.fromBody(body, b);
  fc.p = wp(p); fc.f = wd(f); fc.u = wd(u); fc.r = Vv.norm(Vv.cross(fc.f, fc.u)); fc.v = [0, 0, 0]; fc.hud = false; fc.note = null; fc.lock = true; fc.attach = 'world'; fc.rel = null; fc.fov = 1.25;
  s.look = null; sh.dock = null; sh.fr = { kind: 'spin', id: body.id }; sh.gear = false; sh.v = [0, 0, 0]; sh.throttle = 0; sh.mode = 'normal'; sh.flash = 0;
  sh.p = Vv.add(p, Vv.mul(f, -0.6));
  return `${s.systemId} ${body.id} (${body.type})`;
};
const busyJs = async () => {
  const m = await import('/src/flight/gpu-ground-draw.js'), g = m.gpuGround(), t = (window.__pilot.renderer.stats || {}).terrain, fl = g && g.last ? g.last.flora : null;
  return { flora: fl && fl.total ? !(fl.baked >= fl.total && !fl.farBusy && !fl.genBusy) : false, terrain: t ? !(t.fresh === 0 && !t.pending && (!t.shade || t.shade.idle)) : false };
};
const twoFrames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const gapsJs = (n) => new Promise((ok) => { const out = []; let last = null; const tick = (t) => { if (last != null) out.push(t - last); last = t; if (out.length >= n) ok(out); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
const leftJs = () => { const L = window.__leftScenes || [], cur = window.__pilot.session.scene; const bodies = L.flatMap((x) => x.bodies.map((w) => w.deref()).filter((b) => b && !cur.bodies.includes(b))); return { scenes: L.filter((x) => { const sc = x.ref.deref(); return sc && sc !== cur; }).map((x) => x.id), bodies: bodies.length, heavy: bodies.filter((b) => b._riv || b._imp || b._v3).map((b) => b.id) }; };
const cachesJs = async () => { try { const m = await import('/src/render/resource-life.js'); return m.memoryReport(); } catch (e) { return { error: String(e.message || e) }; } };
const nvidia = () => { if (!REAL) return null; try { return Number(execFileSync('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits'], { encoding: 'utf8' }).split('\n')[0]); } catch { return null; } };
const median = (a) => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
const mb = (b) => +(b / 1048576).toFixed(1);

fs.mkdirSync(OUT, { recursive: true });
const file = path.join(OUT, `soak${REAL ? '-realgpu' : ''}${opt('--tag', '') ? `-${opt('--tag', '')}` : ''}.json`);
const rows = [];
let lose = null;
const t00 = Date.now();
for (let i = 0; i < route.length && !crashed; i++) {
  const v = route[i], t0 = Date.now();
  try {
    const where = await page.evaluate(placeJs, v);
    let k = 0;
    for (; k < FRAMES; k++) { await page.evaluate(twoFrames); if (k > 6 && k % 3 === 0) { const b = await page.evaluate(busyJs); if (!b.flora && !b.terrain) break; } }
    const gaps = await page.evaluate(gapsJs, REAL ? 60 : 4);
    await cdp.send('HeapProfiler.collectGarbage'); await page.waitForTimeout(300); await cdp.send('HeapProfiler.collectGarbage');
    const heap = await cdp.send('Runtime.getHeapUsage');
    const gl = await page.evaluate(ledgerReport, args.includes('--sites') ? 16 : 8), caches = await page.evaluate(cachesJs), bufs = BUFS ? await page.evaluate(bufferReport, 14) : null, heapBy = SAMPLE ? await sampled(14) : null, scenesAlive = await page.evaluate(leftJs);
    const row = { i, name: v.name, where, frames: k, ms: +median(gaps).toFixed(1), s: +((Date.now() - t0) / 1000).toFixed(1), heapMb: mb(heap.usedSize), heapTotalMb: mb(heap.totalSize), backingMb: heap.backingStorageSize != null ? mb(heap.backingStorageSize) : null,
      glMb: gl.mb, live: gl.live, collected: gl.collected, lost: gl.lost, nvidiaMb: nvidia(), caches, sites: gl.sites, bufs, heapBy, scenesAlive };
    rows.push(row);
    if (SNAPS.includes(i)) { // (a heap snapshot after this visit, for tools/heap-diff.mjs: written as the browser streams it)
      const fd = fs.openSync(path.join(OUT, `heap-${i}.heapsnapshot`), 'w'), on = (c) => fs.writeSync(fd, c.chunk);
      cdp.on('HeapProfiler.addHeapSnapshotChunk', on);
      await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false, captureNumericValue: false });
      cdp.off('HeapProfiler.addHeapSnapshotChunk', on); fs.closeSync(fd);
    }
    const prev = rows.slice(0, -1).reverse().find((r) => !r.error), d = prev ? row.glMb.total - prev.glMb.total : 0, dh = prev ? row.heapMb - prev.heapMb : 0;
    console.log(`${String(i).padStart(2)} ${v.name.padEnd(15)} ${row.s.toFixed(0).padStart(4)} s ${String(row.ms).padStart(6)} ms | GL ${String(row.glMb.total).padStart(7)} MB (${d >= 0 ? '+' : ''}${d.toFixed(1)}) tex ${row.glMb.texture} buf ${row.glMb.buffer} rb ${row.glMb.renderbuffer} | tex ${gl.live.texture} buf ${gl.live.buffer} fb ${gl.live.framebuffer || 0} prog ${gl.live.program || 0} vao ${gl.live.vao || 0} | heap ${row.heapMb} MB (${dh >= 0 ? '+' : ''}${dh.toFixed(1)}) backing ${row.backingMb}${bufs ? ` (big arrays ${bufs.mb} MB in ${bufs.n})` : ''}${row.nvidiaMb != null ? ` | card ${row.nvidiaMb} MB` : ''} | old scenes alive ${scenesAlive.scenes.length}, their worlds ${scenesAlive.bodies} (with caches: ${scenesAlive.heavy.length})`);
  } catch (e) {
    console.log(`${i} ${v.name}: ${String(e.message || e).split('\n')[0]}`);
    rows.push({ i, name: v.name, error: String(e.message || e).split('\n')[0] });
    if (/crash|closed/i.test(String(e.message))) crashed = String(e.message).split('\n')[0];
  }
  fs.writeFileSync(file, JSON.stringify({ card: REAL ? 'the real card' : 'SwiftShader', when: new Date().toISOString(), minutes: +((Date.now() - t00) / 60000).toFixed(1), crashed, rows }, null, 1));
}
// --lose: after the route, the card's context lost on purpose (WEBGL_lose_context) and given back 3 s later: the page must go on drawing (on the processor
// meanwhile), build the card's passes again and not die (src/render/gpu/context.js)
if (args.includes('--lose') && !crashed) {
  try {
    const before = await page.evaluate(() => ({ warm: window.__swGpuContext && window.__swGpuContext.warm().state, frames: window.__pilot.renderer.frames || null }));
    const ext = await page.evaluate(() => { const g = window.__swGpuContext && window.__swGpuContext.gl, x = g && g.getExtension('WEBGL_lose_context'); if (!x) return false; window.__loseExt = x; x.loseContext(); return true; });
    if (!ext) console.log('lose: no WEBGL_lose_context here');
    else {
      for (let k = 0; k < 6; k++) await page.evaluate(twoFrames);
      const lost = await page.evaluate(() => ({ lost: window.__swGpuContext.gl.isContextLost(), errors: (window.__glLedger || {}).lost }));
      await page.waitForTimeout(3000);
      await page.evaluate(() => window.__loseExt.restoreContext());
      let st = null;
      for (let k = 0; k < 120; k++) { await page.evaluate(twoFrames); st = await page.evaluate(() => ({ lost: window.__swGpuContext.gl.isContextLost(), warm: window.__swGpuContext.warm().state })); if (!st.lost && st.warm === 'ready' && k > 4) break; }
      const gaps = await page.evaluate(gapsJs, 4);
      console.log(`lose: before ${JSON.stringify(before)}, while lost ${JSON.stringify(lost)}, after restore ${JSON.stringify(st)}, frames go on (${median(gaps).toFixed(0)} ms a frame); page ${crashed ? 'CRASHED' : 'alive'}`);
      lose = { before, lost, after: st, ms: +median(gaps).toFixed(1) };
    }
  } catch (e) { console.log(`lose: ${String(e.message || e).split('\n')[0]}`); if (/crash|closed/i.test(String(e.message))) crashed = String(e.message).split('\n')[0]; }
  fs.writeFileSync(file, JSON.stringify({ card: REAL ? 'the real card' : 'SwiftShader', when: new Date().toISOString(), crashed, rows, lose }, null, 1));
}
// --stay N: then N more frames where the route ended, the heap and the GL bytes every STEP frames (a leak a frame shows here: a real card draws a hundred frames
// for each of a software card's, so a few kilobytes a frame is a crash on the card long before it shows in the visits)
const STAY = Number(opt('--stay', 0)), STEP = Number(opt('--step', 25)), stay = [];
if (STAY && !crashed) {
  try {
    for (let f = 0; f <= STAY; f += STEP) {
      if (f) for (let k = 0; k < STEP; k += 2) await page.evaluate(twoFrames);
      await cdp.send('HeapProfiler.collectGarbage');
      const h = await cdp.send('Runtime.getHeapUsage'), g = await page.evaluate(ledgerReport, 4);
      stay.push({ frame: f, heapMb: mb(h.usedSize), backingMb: h.backingStorageSize != null ? mb(h.backingStorageSize) : null, glMb: g.mb.total, live: g.live });
      console.log(`stay ${String(f).padStart(5)} frames: heap ${mb(h.usedSize)} MB, backing ${stay.at(-1).backingMb} MB, GL ${g.mb.total} MB (tex ${g.live.texture} buf ${g.live.buffer})`);
    }
    if (stay.length > 2) { const a = stay[1], z = stay.at(-1), n = z.frame - a.frame; console.log(`stay: ${(((z.heapMb - a.heapMb) * 1024) / n).toFixed(1)} KB a frame of heap, ${(((z.backingMb - a.backingMb) * 1024) / n).toFixed(1)} KB of buffers, ${(((z.glMb - a.glMb) * 1024) / n).toFixed(1)} KB of GL, over ${n} frames`); }
  } catch (e) { console.log(`stay: ${String(e.message || e).split('\n')[0]}`); if (/crash|closed/i.test(String(e.message))) crashed = String(e.message).split('\n')[0]; }
  fs.writeFileSync(file, JSON.stringify({ card: REAL ? 'the real card' : 'SwiftShader', when: new Date().toISOString(), minutes: +((Date.now() - t00) / 60000).toFixed(1), crashed, rows, stay }, null, 1));
}
// the growth: the second half of the route against the first visit of each place
const ok = rows.filter((r) => !r.error);
if (ok.length > 2) {
  const firstHalf = ok.slice(0, ok.length >> 1), second = ok.slice(ok.length >> 1);
  const top = (a, k) => Math.max(...a.map((r) => (k === 'gl' ? r.glMb.total : r.heapMb)));
  console.log(`peak GL: first half ${top(firstHalf, 'gl')} MB, second half ${top(second, 'gl')} MB; peak heap: first half ${top(firstHalf, 'heap')} MB, second half ${top(second, 'heap')} MB; ${crashed ? `CRASHED: ${crashed}` : 'no crash'}`);
  const bySite = new Map();
  for (const s of ok[ok.length - 1].sites || []) bySite.set(s.site, s);
  const L = ok[ok.length - 1];
  if (L.bufs) { console.log(`the big typed arrays at the end (${L.bufs.mb} MB):`); for (const b of L.bufs.sites) console.log(`  ${String(b.n).padStart(5)} x ${String(b.mb).padStart(8)} MB  ${b.site}`); }
  if (L.heapBy) { console.log('the sampled JS heap at the end:'); for (const h of L.heapBy) console.log(`  ${String(h.mb).padStart(8)} MB  ${h.site}`); }
  console.log('the biggest holders at the end:'); for (const s of bySite.values()) console.log(`  ${s.kind.padEnd(12)} ${String(s.n).padStart(5)} x ${String(s.mb).padStart(8)} MB  ${s.site}`);
}
console.log(`written ${file}`);
await browser.close(); srv.close();
