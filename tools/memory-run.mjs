// THE MEMORY RUN (docs/engine/memory.md): one page of the game through a long scripted session, the memory measured after every step, so a long play session's
// growth shows, and what holds the memory is named. The steps, in order, each round (--rounds, default 2: a leak is what the second round does not give back):
//   boot      the game from a cold start in Sol, the loading screen let finish
//   cruise    4 s at the helm
//   sysmap    the system map opened (2), shut
//   galmap    the galaxy map opened (3), shut, twice
//   approach  7 km off the station, 6 s (its models baked and streamed in)
//   dock      put down on a pad (craft.js placeOnPad: the docking computer takes too long on a software card), 3 s in the bay
//   walk      out onto the concourse on foot, 5 s, back to the seat
//   launch    off the pad (Shift+L), 5 s
//   earth, mars, moon   the free camera put down on each world's ground (a direct visit, as tools/world-soak.mjs does), until its ground settles
//   jump1..5  five jumps in a row (pilot.continuum.go), each to a settled system 7 to 15 ly on not yet visited, 4 s after the switch; after jump 2 and 4 a world of
//             that system visited on the ground too (world1, world2)
//   home      back to Sol (a direct switch, pilot.devOcean)
// After each step, after two full garbage collections: the JS heap and the ArrayBuffers' backing store (CDP Runtime.getHeapUsage; performance.memory too), the card's
// live objects and their bytes by category (tools/gl-ledger-lib.mjs: textures, render targets, buffers) and by the line that made them, the game's own caches
// (src/render/resource-life.js memoryReport), the residency manager's report (src/render/gpu/residency.js: every registered resource by label and category, the
// budgets, what was evicted), the upload queue's numbers (src/render/gpu/upload-queue.js uploadStats), and on a real card the card's memory in use (nvidia-smi).
// At the end: the timeline, the top holders, and LEAKS: any series (the heap, a category, a creation site, a cache) whose lowest value in the last round is above
// its highest in the first by more than 4 MB and 5% (growth that never comes back).
//   node tools/memory-run.mjs [--realgpu] [--rounds 2] [--only boot,dock,...] [--skip jump3,...] [--uasm (measureUserAgentSpecificMemory: the page served cross-origin isolated)]
//     [--sample (the JS heap by the code that made it)] [--buffers (the big typed arrays by where they were made)]
//     [--json out.json] [--root <checkout> (another worktree: the before numbers)] [--query k=v&k2=v2] [--sites 14]
// SwiftShader unless --realgpu (tools/browser-launch.mjs). The bytes are what the game asks the card for, the same on any card; the times are SwiftShader's here.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { installLedger, ledgerReport, installBufferLedger, bufferReport } from './gl-ledger-lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const ROOT = path.resolve(opt('--root', path.join(HERE, '..')));
const REAL = realGpu(args), ROUNDS = Number(opt('--rounds', 2)), UASM = args.includes('--uasm'), NSITES = Number(opt('--sites', 14));
const JSON_OUT = opt('--json', path.join(HERE, '..', 'docs', 'engine', 'memory', `run${REAL ? '-realgpu' : ''}.json`));
const ALL = ['boot', 'cruise', 'sysmap', 'galmap', 'approach', 'dock', 'walk', 'launch', 'earth', 'mars', 'moon', 'jump1', 'jump2', 'world1', 'jump3', 'jump4', 'world2', 'jump5', 'home'];
const SKIP = new Set(opt('--skip', '').split(',').filter(Boolean));
const ONLY = new Set(opt('--only', ALL.join(',')).split(',').filter((e) => !SKIP.has(e)));
ONLY.add('boot');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.ktx2': 'image/ktx2' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end(); }
    // (a software card: the context's stall and warm-up limits lifted, as world-soak.mjs does, or the card is given up on mid-run)
    if (!REAL && u === '/src/render/gpu/context.js') buf = Buffer.from(String(buf).replace('FRAME_STALL_MS = 1500', 'FRAME_STALL_MS = 1e9').replace('WARM_LIMIT_MS = 150000, STEP_LIMIT_MS = 45000, BUDGET_MS = 60000', 'WARM_LIMIT_MS = 1e9, STEP_LIMIT_MS = 1e9, BUDGET_MS = 1e9'));
    const h = { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' };
    if (UASM) { h['cross-origin-opener-policy'] = 'same-origin'; h['cross-origin-embedder-policy'] = 'require-corp'; h['cross-origin-resource-policy'] = 'same-origin'; }
    res.writeHead(200, h); res.end(buf);
  });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${srv.address().port}`;

const lo = launchOptions(REAL);
lo.args = [...lo.args, '--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info', '--js-flags=--expose-gc'];
const browser = await chromium.launch(lo);
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
await ctx.addInitScript((real) => {
  window.__floraFarMs = real ? 2.5 : 4000; window.__floraGenMs = real ? 2 : 4000;
  try { localStorage.clear(); localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ }
  if (!real) window.__terrainShadowSlow = true;
}, REAL);
await ctx.addInitScript(installLedger);
const BUFS = args.includes('--buffers'), SAMPLE = args.includes('--sample');
if (BUFS) await ctx.addInitScript(installBufferLedger);
const p = await ctx.newPage();
let crashed = null;
p.on('crash', () => { crashed = 'the page crashed'; });
p.on('pageerror', (e) => console.log('page error:', e.message.slice(0, 300)));
const cdp = await ctx.newCDPSession(p);
if (SAMPLE) await cdp.send('HeapProfiler.startSampling', { samplingInterval: 32768 });
// the sampled heap's live bytes by the two innermost game frames that made them (V8's sampling heap profiler; tools/world-soak.mjs --sample)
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

const wait = (ms) => p.waitForTimeout(ms);
const press = (k, shift = false) => p.evaluate(([k, s]) => window.__pilot.press(k, s), [k, shift]);
const until = async (fn, ms, arg) => p.waitForFunction(fn, arg, { timeout: ms, polling: 250 }).then((h) => { h.dispose(); return true; }).catch(() => false);
const atHelm = () => p.evaluate(() => { const P = window.__pilot; if (P.freeCam) P.leaveFreeCam(); if (P.flying !== 'ship') P.takeHelm(); const S = P.session; S.comms.length = 0; S.noEncounters = true; });
const twoFrames = () => p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))));
const nvidia = () => { if (!REAL) return null; try { return Number(execFileSync('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits'], { encoding: 'utf8' }).split('\n')[0]); } catch { return null; } };
const mb = (b) => +(b / 1048576).toFixed(1);

// a world's ground: the free camera put down 30 m over it (tools/world-soak.mjs placeJs, cut down), then frames until the ground and plants settle (or `frames`)
const groundJs = async ([body, lat, lon]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, s = pl.session, sc = s.scene, V = W.v3, b = typeof body === 'string' ? sc.byId[body] || sc.bodies.find((x) => (x.name || '').toLowerCase() === body.toLowerCase()) : sc.bodies.filter((x) => x.type !== 'star' && x.type !== 'gas_giant' && !/giant|belt|ring/.test(x.type || '') && x.R)[body | 0];
  if (!b) return `no body ${body} in ${s.systemId}`;
  pl.devOcean({ mode: 'ground' });
  if (!pl.freeCam) pl.enterFreeCam();
  const fc = pl.freeCam, D = Math.PI / 180, n = W.atLatLon(b, lat * D, lon * D), h = W.relief(b, n), pp = V.mul(n, b.R + h + 0.03);
  const e = V.norm(V.cross([0, 0, 1], n)), f = V.norm(V.add(e, V.mul(n, -0.08))); let u = V.norm(V.cross(V.cross(f, n), f)); if (V.dot(u, n) < 0) u = V.mul(u, -1);
  fc.p = V.add(b.c, W.fromBody(b, pp)); fc.f = W.fromBody(b, f); fc.u = W.fromBody(b, u); fc.r = V.norm(V.cross(fc.f, fc.u)); fc.v = [0, 0, 0]; fc.hud = false; fc.note = null; fc.lock = true; fc.attach = 'world'; fc.rel = null;
  const sh = s.ship; sh.dock = null; sh.fr = { kind: 'spin', id: b.id }; sh.v = [0, 0, 0]; sh.throttle = 0; sh.mode = 'normal'; sh.p = V.add(pp, V.mul(f, -0.6));
  return `${s.systemId} ${b.id} (${b.type})`;
};
const busyJs = async () => {
  try { const m = await import('/src/flight/gpu-ground-draw.js'), g = m.gpuGround(), t = (window.__pilot.renderer.stats || {}).terrain, fl = g && g.last ? g.last.flora : null;
    return !!((fl && fl.total && !(fl.baked >= fl.total && !fl.farBusy && !fl.genBusy)) || (t && !(t.fresh === 0 && !t.pending && (!t.shade || t.shade.idle)))); } catch { return false; }
};
async function ground(body, lat, lon, maxFrames = REAL ? 400 : 60) {
  const where = await p.evaluate(groundJs, [body, lat, lon]);
  for (let k = 0; k < maxFrames; k++) { await twoFrames(); if (k > 6 && k % 3 === 0 && !(await p.evaluate(busyJs))) break; }
  await p.evaluate(() => { const P = window.__pilot; if (P.freeCam) P.leaveFreeCam(); });
  return where;
}
const visited = new Set(['real:sol']);
async function jump() {
  await atHelm();
  const to = await p.evaluate(async (seen) => {
    const G = await import('/src/space/galaxy.js'), Pt = await import('/src/space/ports.js'), S = window.__pilot.session, here = S.scene.sys.pos;
    const data = window.__spaceData || (await (await fetch('/data/space.json')).json());
    const ns = G.neighbors(S.seed, here, 15, data).filter((n) => { const d = Math.hypot(...n.pos.map((v, i) => v - here[i])); return d > 7 && !seen.includes(n.id) && Pt.inhabited(S.seed, n) && Pt.stationIn && Pt.stationIn(S.seed, n.id, data); });
    return ns.length ? ns[0].id : null;
  }, [...visited]);
  if (!to) throw new Error('no settled system 7 to 15 ly on');
  visited.add(to);
  await p.evaluate((id) => { const P = window.__pilot; P.session.comms.length = 0; P.session.ship.fuel = 1e9; P.continuum.hold(null); return P.continuum.go(id); }, to);
  if (!(await until((id) => window.__pilot.session.systemId === id && !window.__pilot.session.jump, REAL ? 120000 : 400000, to))) throw new Error(`the jump to ${to} did not arrive`);
  await wait(4000);
  return to;
}
const placeDock = () => p.evaluate(async () => { const C = await import('/src/flight/craft.js'), P = window.__pilot, S = P.session; if (!S.scene.station) return 'no station'; C.placeOnPad(S.scene, S.ship, 1, { down: true }); S.target = 'station'; return 'docked'; });

const STEPS = {
  boot: async () => 'Sol',
  cruise: async () => { await atHelm(); await wait(4000); },
  sysmap: async () => { await atHelm(); await press('2'); await wait(3000); await press('Escape'); await wait(1000); },
  galmap: async () => { await atHelm(); for (let i = 0; i < 2; i++) { await press('3'); await wait(3000); await press('3'); await wait(800); await p.evaluate(() => { const P = window.__pilot; if (P.panel) P.press('Escape'); }); await wait(800); } },
  approach: async () => {
    await atHelm();
    await p.evaluate(async () => {
      const W = await import('/src/flight/world3d.js'), V = W.v3, s = window.__pilot.session, sh = s.ship, st = s.scene.station;
      const off = V.norm(V.add(V.norm(V.mul(st.c, -1)), [0.2, 0.3, 0.1])), P = V.add(st.c, V.mul(off, 7)), f = V.norm(V.sub(st.c, P)), r = V.norm(V.cross(f, [0, 0, 1]));
      Object.assign(sh, { fr: { kind: 'star' }, p: P, v: [0, 0, 0], sc: 0, mode: 'normal', gear: false, f, r, u: V.cross(r, f), throttle: 0, dock: null, apOff: false });
      s.target = 'station';
    });
    await wait(6000);
  },
  dock: async () => { const r = await placeDock(); await wait(3000); return r; },
  walk: async () => {
    if (await p.evaluate(() => window.__pilot.session.ship.mode !== 'docked')) await placeDock();
    await p.evaluate(() => window.__pilot.goConcourse()); await wait(5000);
    await p.evaluate(() => window.__pilot.takeHelm()); await wait(1500);
  },
  launch: async () => { await atHelm(); await press('l', true); await wait(5000); },
  earth: () => ground('earth', 50.5, 10),
  mars: () => ground('mars', 18.4, -134),
  moon: () => ground('Moon', 0.7, 23.5), // (by name: the Moon's id in Sol's scene is not 'moon')
  jump1: jump, jump2: jump, jump3: jump, jump4: jump, jump5: jump,
  world1: () => ground(0, 20, 30),
  world2: () => ground(1, -15, 120),
  home: async () => { await p.evaluate(() => { window.__pilot.devOcean({ system: 'real:sol', mode: 'ground' }); }); await until(() => window.__pilot.session.systemId === 'real:sol', 120000); visited.clear(); visited.add('real:sol'); await wait(3000); },
};

// in the page: what the game itself reports (its caches, the residency manager, the upload queue), and the heap as the page sees it
const gameJs = async (uasm) => {
  const out = {};
  try { out.caches = (await import('/src/render/resource-life.js')).memoryReport(); } catch (e) { out.caches = { error: String(e.message || e) }; }
  try { const R = await import('/src/render/gpu/residency.js'); out.residency = R.residencyReport ? R.residencyReport() : null; } catch { out.residency = null; }
  try { out.upload = (await import('/src/render/gpu/upload-queue.js')).uploadStats(); } catch { out.upload = null; }
  if (performance.memory) out.perfMemory = { usedMb: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1), totalMb: +(performance.memory.totalJSHeapSize / 1048576).toFixed(1) };
  if (uasm && self.crossOriginIsolated && performance.measureUserAgentSpecificMemory) {
    try { const m = await Promise.race([performance.measureUserAgentSpecificMemory(), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 20000))]); out.uasmMb = +(m.bytes / 1048576).toFixed(1); } catch (e) { out.uasmMb = String(e.message || e); }
  }
  return out;
};
async function measure(step, round, extra, t0) {
  await cdp.send('HeapProfiler.collectGarbage'); await wait(250); await cdp.send('HeapProfiler.collectGarbage');
  const heap = await cdp.send('Runtime.getHeapUsage');
  const gl = await p.evaluate(ledgerReport, NSITES), game = await p.evaluate(gameJs, UASM);
  if (BUFS) game.bufs = await p.evaluate(bufferReport, 12);
  if (SAMPLE) game.heapBy = await sampled(12);
  return { step, round, where: extra, s: +((Date.now() - t0) / 1000).toFixed(1), heapMb: mb(heap.usedSize), backingMb: heap.backingStorageSize != null ? mb(heap.backingStorageSize) : null, gl, nvidiaMb: nvidia(), ...game };
}

const t00 = Date.now();
const QUERY = opt('--query', '');
try {
  await p.goto(`${base}/?skipmenu=1&hudshot=1&system=real:sol&renderer=gpu&gpuframe=1${REAL ? '' : '&gpureal=1&terrainmat=0'}&loading=1&nearcloud=0&cloudshadow=0${QUERY ? `&${QUERY}` : ''}`);
  await until(() => !!(window.__pilot && window.__pilot.session && window.__pilot.session.scene), 300000);
  await until(() => window.__loading && !window.__loading.shown, 900000);
  await until(() => window.__pilot.session.systemId === 'real:sol', 120000);
  await wait(2000);
} catch (e) { // (the page lost while it loads: said so, and the run ends; on a shared machine, another browser's memory may be why)
  console.log(`the page was lost while booting: ${String(e.message || e).split('\n')[0]}`);
  fs.mkdirSync(path.dirname(JSON_OUT), { recursive: true }); fs.writeFileSync(JSON_OUT, JSON.stringify({ card: REAL ? 'the real card' : 'SwiftShader', crashed: `at boot: ${String(e.message || e).split('\n')[0]}`, rows: [] }, null, 1));
  await browser.close(); srv.close(); process.exit(1);
}
console.log(`booted in ${((Date.now() - t00) / 1000).toFixed(0)} s on ${REAL ? 'the real card' : 'SwiftShader'}`);
const card = await p.evaluate(async () => { try { const R = await import('/src/render/gpu/residency.js'); return R.cardEstimate ? R.cardEstimate() : null; } catch { return null; } });
if (card) console.log(`the card as the residency manager sees it: ${JSON.stringify(card)}`);

const rows = [];
const save = () => { fs.mkdirSync(path.dirname(JSON_OUT), { recursive: true }); fs.writeFileSync(JSON_OUT, JSON.stringify({ card: REAL ? 'the real card' : 'SwiftShader', root: ROOT, when: new Date().toISOString(), minutes: +((Date.now() - t00) / 60000).toFixed(1), crashed, cardEstimate: card, rows }, null, 1)); };
const line = (r, prev) => {
  const d = (a, b) => (b == null ? '' : ` (${a - b >= 0 ? '+' : ''}${(a - b).toFixed(1)})`);
  const res = r.residency ? ` | res ${r.residency.mb} MB${r.residency.evictions ? ` ev ${r.residency.evictions}` : ''}` : '';
  return `${String(r.round)}.${r.step.padEnd(9)} ${String(r.s).padStart(6)} s | heap ${String(r.heapMb).padStart(6)}${d(r.heapMb, prev && prev.heapMb)} backing ${r.backingMb} | GL ${r.gl.mb.total}${d(r.gl.mb.total, prev && prev.gl.mb.total)} tex ${r.gl.cat.textures} tgt ${r.gl.cat.targets} buf ${r.gl.cat.buffers} (${r.gl.live.texture} tex, ${r.gl.live.buffer} buf) | caches ${r.caches.mb} MB${res}${r.upload ? ` | up ${mb(r.upload.bytes)} MB ${r.upload.pending} wait` : ''}${r.nvidiaMb != null ? ` | card ${r.nvidiaMb} MB` : ''}${r.uasmMb != null ? ` | uasm ${r.uasmMb}` : ''}${r.where ? `  ${r.where}` : ''}`;
};
for (let round = 1; round <= ROUNDS && !crashed; round++) {
  for (const step of ALL) {
    if (!ONLY.has(step) || (step === 'boot' && round > 1) || crashed) continue;
    const t0 = Date.now();
    let where = null;
    try { where = (await STEPS[step]()) || null; } catch (e) { where = `error: ${String(e.message || e).split('\n')[0]}`; if (/crash|closed/i.test(String(e.message))) { crashed = String(e.message).split('\n')[0]; break; } }
    try {
      const r = await measure(step, round, where, t0);
      console.log(line(r, rows.at(-1)));
      rows.push(r);
    } catch (e) { console.log(`${round}.${step}: ${String(e.message || e).split('\n')[0]}`); if (/crash|closed/i.test(String(e.message))) crashed = String(e.message).split('\n')[0]; }
    save();
  }
}

// ── the end: top holders, leaks ──
const L = rows.at(-1);
if (L) {
  console.log(`\nthe biggest GL holders at the end (${L.gl.mb.total} MB: textures ${L.gl.cat.textures}, targets ${L.gl.cat.targets}, buffers ${L.gl.cat.buffers}):`);
  for (const s of L.gl.sites) console.log(`  ${(s.target ? 'target' : s.kind).padEnd(12)} ${String(s.n).padStart(5)} x ${String(s.mb).padStart(8)} MB  ${s.site}`);
  console.log('the game\'s caches at the end:');
  for (const [k, c] of Object.entries(L.caches.caches || {})) console.log(`  ${String(mb(c.bytes || 0)).padStart(8)} MB  ${k}${c.n != null ? ` (${c.n}${c.cap ? ` of ${c.cap}` : ''})` : ''}`);
  if (L.bufs) { console.log(`the big typed arrays at the end (${L.bufs.mb} MB in ${L.bufs.n}):`); for (const b of L.bufs.sites) console.log(`  ${String(b.n).padStart(5)} x ${String(b.mb).padStart(8)} MB  ${b.site}`); }
  if (L.heapBy) { console.log('the sampled JS heap at the end:'); for (const h of L.heapBy) console.log(`  ${String(h.mb).padStart(8)} MB  ${h.site}`); }
  if (L.residency) { console.log(`the residency manager at the end: ${L.residency.mb} MB registered, budgets ${JSON.stringify(L.residency.budgetMb)}, evictions ${L.residency.evictions}`); for (const [k, c] of Object.entries(L.residency.byCategory || {})) console.log(`  ${k.padEnd(10)} ${String(c.mb).padStart(8)} MB in ${c.n}`); for (const t of L.residency.top || []) console.log(`  ${String(t.mb).padStart(8)} MB  ${t.label} (${t.category}${t.pinned ? ', pinned' : ''})`); }
}
// LEAKS: a series whose lowest in the last round is above its highest in the first by 4 MB and 5% (growth that never comes back)
const series = new Map();
const put = (k, round, v) => { if (typeof v !== 'number' || !Number.isFinite(v)) return; let s = series.get(k); if (!s) series.set(k, (s = new Map())); if (!s.has(round)) s.set(round, []); s.get(round).push(v); };
for (const r of rows) {
  if (r.step === 'boot') continue;
  put('JS heap', r.round, r.heapMb); put('ArrayBuffers', r.round, r.backingMb); put('GL total', r.round, r.gl.mb.total);
  for (const [k, v] of Object.entries(r.gl.cat)) put(`GL ${k}`, r.round, v);
  for (const s of r.gl.sites) put(`GL site ${s.site}`, r.round, s.mb);
  for (const [k, c] of Object.entries((r.caches && r.caches.caches) || {})) put(`cache ${k}`, r.round, mb(c.bytes || 0));
  if (r.residency) for (const [k, c] of Object.entries(r.residency.byCategory || {})) put(`residency ${k}`, r.round, c.mb);
  if (r.nvidiaMb != null) put('card (nvidia-smi)', r.round, r.nvidiaMb);
}
const leaks = [];
if (ROUNDS > 1) for (const [k, s] of series) {
  const a = s.get(1), z = s.get(Math.max(...s.keys()));
  if (!a || !z || s.size < 2) continue;
  const hi = Math.max(...a), lo = Math.min(...z);
  if (lo - hi > 4 && lo > hi * 1.05) leaks.push({ series: k, firstRoundMax: hi, lastRoundMin: lo, growth: +(lo - hi).toFixed(1) });
}
leaks.sort((a, b) => b.growth - a.growth);
console.log(leaks.length ? `\nLEAKS (the last round's lowest above the first round's highest):\n${leaks.map((l) => `  +${l.growth} MB  ${l.series} (${l.firstRoundMax} -> ${l.lastRoundMin})`).join('\n')}` : `\nno leaks: every series came back in round ${ROUNDS} to within 4 MB / 5% of round 1`);
const peak = (k) => Math.max(...rows.map((r) => (k === 'gl' ? r.gl.mb.total : r.heapMb)));
console.log(`peak GL ${peak('gl')} MB, peak heap ${peak('heap')} MB; ${crashed ? `CRASHED: ${crashed}` : 'no crash'}; ${((Date.now() - t00) / 60000).toFixed(1)} min`);
save();
const j = JSON.parse(fs.readFileSync(JSON_OUT, 'utf8')); j.leaks = leaks; fs.writeFileSync(JSON_OUT, JSON.stringify(j, null, 1));
console.log(`written ${JSON_OUT}`);
await browser.close().catch(() => {}); srv.close();
if (crashed) process.exit(2); // (a lost page: a script can try again)
