// The plants of unified terrain stage 3 (docs/flora/generated.md), photographed: a version 4 world's forest, rainforest, savanna, desert and tundra (the planet generator's climate choosing
// the kinds and densities, the generated trees, each plant's own shape and the gust field) and Earth (terrain version 1: unchanged), BEFORE (?floragen=0: version 4's plants as they were)
// and AFTER, the same cameras, at 1X (320 x 180) on the HIGH preset. The cameras are planned in Node from the worlds' own climate and kept in views.json (--plan plans again).
//   node tools/flora-v4-shots.mjs [--views name,...] [--ways before,after] [--out docs/flora/v4] [--realgpu] [--plan] [--resume] [--sheet] [--ledger]
// --ledger: after each shot the page's JS heap and its live GL objects' bytes (tools/gl-ledger-lib.mjs, docs/crash-memory/README.md) printed and kept in check.json.
// SwiftShader unless --realgpu (tools/browser-launch.mjs); its frame times are a software card's. The terrain materials are left out on SwiftShader (as tools/planet-shots.mjs does).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, advance, relief, toBody, v3, atLatLon, wetAt } from '../src/flight/world3d.js';
import { getSystem } from '../src/space/system.js';
import { data } from '../tests/helpers.mjs';
import { planetFlags, dryFlags } from '../src/flight/terrain3.js';
import { BIOMES } from '../src/flight/planet-climate.js';
import { setDefaultVersion } from '../src/flight/terrain-version.js';
import { pickSunTime, lookFrame } from './mountain-shots-lib.mjs';
import { installLedger, ledgerReport } from './gl-ledger-lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'flora', 'v4'))), REAL = realGpu(args);
const LEDGER = args.includes('--ledger');
const WAYS = { before: '&floragen=0', after: '' }, WANTWAYS = opt('--ways', 'before,after').split(',');
const D = Math.PI / 180;
const WORLDS = {
  earth5: { system: 'mw1:0.-6.-2.3', body: 'p2', v: 4, what: 'earth5 (mw1:0.-6.-2.3 p2, 300 K, terrain version 4)' },
  earth3: { system: 'mw1:6.-4.6.4', body: 'p2', v: 4, what: 'earth3 (mw1:6.-4.6.4 p2, 324 K, terrain version 4)' },
  earth: { system: 'real:sol', body: 'earth', v: 1, what: 'Earth (terrain version 1)' },
  alien: { system: 'mw1:10.-2.-8.2', body: 'p3', v: 4, what: 'an alien living world (mw1:10.-2.-8.2 p3, terrain version 4: no seas, no climate)' },
};
// a view: world, name, what to find (biome names on a version 4 world, or a place on Earth), camera height over the ground and distance from the spot (m), the sun's sine, a pitch
const V = (world, name, find, up, dist, sun = 0.45, pitch = -0.05) => ({ world, name, find, up, dist, sun, pitch });
const VIEWS = [
  V('earth5', 'forest', { biome: ['temperate forest'] }, 30, 220),
  V('earth3', 'rainforest', { biome: ['tropical rainforest', 'tropical seasonal forest'] }, 95, 340, 0.45, -0.08),
  V('earth5', 'boreal', { biome: ['boreal forest'] }, 28, 220, 0.35),
  V('earth5', 'savanna', { biome: ['savanna'] }, 14, 160, 0.5),
  V('earth5', 'desert', { biome: ['desert'], dry: false }, 6, 70, 0.5, -0.08),
  V('earth5', 'tundra', { biome: ['tundra'] }, 4, 45, 0.35, -0.08),
  V('earth5', 'grove', { biome: ['temperate forest', 'grassland'] }, 2.2, 28, 0.5, 0.0),
  V('alien', 'alien', { any: true }, 6, 80, 0.45, -0.04),
  V('earth', 'earth-forest', { lat: 50.5, lon: 10 }, 28, 260, 0.45),
  V('earth', 'earth-savanna', { lat: -3, lon: 35 }, 4, 60, 0.5, 0),
];

// ───────── the plan (Node) ─────────
const scenes = {};
function sceneOf(world) {
  const w = WORLDS[world];
  if (!scenes[world]) {
    const sys = w.system.startsWith('real:') ? getSystem(MW1_SEED, w.system, data.space) : null, mt0 = sys ? sys.startMt : 0;
    setDefaultVersion(w.v); const sc = systemScene(MW1_SEED, w.system, data.space, mt0); advance(sc, mt0); setDefaultVersion(null);
    scenes[world] = { sc, mt0, body: sc.byId[w.body] };
  }
  return scenes[world];
}
const fib = (N) => Array.from({ length: N }, (_, i) => { const z = 1 - (2 * i + 1) / N, a = i * 2.399963, r = Math.sqrt(1 - z * z); return [r * Math.cos(a), r * Math.sin(a), z]; });
/** Points round n, k m out (8 ways). */
const ring = (body, n, m) => { const t1 = v3.norm(v3.cross(n, Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), t2 = v3.cross(n, t1); return Array.from({ length: 8 }, (_, k) => v3.norm(v3.add(n, v3.add(v3.mul(t1, (Math.cos(k * 0.785) * m) / 1000 / body.R), v3.mul(t2, (Math.sin(k * 0.785) * m) / 1000 / body.R))))); };
function findSpot(body, q) {
  if (q.find.lat !== undefined) return atLatLon(body, q.find.lat * D, q.find.lon * D);
  let best = null, bs = -1e9;
  for (const n0 of fib(6000)) {
    const h = relief(body, n0);
    if (h < 0.02 || (body.seas && wetAt(body, n0))) continue;
    const f = q.find.any ? { biome: -1 } : planetFlags(body, n0, h);
    if (!q.find.any && (!f || !q.find.biome.includes(BIOMES[f.biome].name))) continue;
    // (the same biome all round within 300 m, gentle ground, no dry region's bare sand)
    const pts = ring(body, n0, 300);
    let same = 0, spread = 0;
    for (const p of pts) { const hp = relief(body, p), g = q.find.any ? f : planetFlags(body, p, hp); if (g && g.biome === f.biome && hp > 0.01) same++; spread = Math.max(spread, Math.abs(hp - h) * 1000); }
    if (same < 7) continue;
    if (dryFlags(body, n0).arid > 0.35) continue;
    const s = -spread - (q.find.any ? 0 : q.find.biome.indexOf(BIOMES[f.biome].name) * 40);
    if (s > bs) { bs = s; best = n0; }
  }
  return best;
}
function planView(q) {
  const { sc, mt0, body } = sceneOf(q.world), R = body.R;
  const tgt = findSpot(body, q);
  if (!tgt) return null;
  const sunAt = (t) => { advance(sc, t); return toBody(body, v3.norm(v3.mul(body.c, -1))); };
  let s = pickSunTime(tgt, sunAt, mt0, body.period || 86400, { steps: 480, want: q.sun });
  if (s.sin < q.sun * 0.7) { const s2 = pickSunTime(tgt, sunAt, mt0 + 182.6 * 86400, body.period || 86400, { steps: 480, want: q.sun }); if (s2.err < s.err) s = s2; }
  const sun = sunAt(s.t), up = v3.norm(tgt);
  const sh = v3.norm(v3.sub(sun, v3.mul(up, v3.dot(sun, up)))), side = v3.cross(up, sh), way = v3.norm(v3.add(v3.mul(sh, 0.8), v3.mul(side, 0.6)));
  const cd = v3.norm(v3.add(tgt, v3.mul(way, q.dist / 1000 / R)));
  const p = v3.mul(cd, R + relief(body, cd) + q.up / 1000);
  let aim = v3.mul(tgt, R + relief(body, tgt));
  if (q.pitch) aim = v3.add(aim, v3.mul(up, (q.pitch * q.dist) / 1000));
  const lf = lookFrame(p, aim, up), hT = relief(body, tgt), f = planetFlags(body, tgt, hT);
  return { world: q.world, name: q.name, system: WORLDS[q.world].system, body: WORLDS[q.world].body, v: WORLDS[q.world].v, mt: s.t, sunSin: +s.sin.toFixed(3), p: lf.p, f: lf.f, u: lf.u,
    feature: f ? `${BIOMES[f.biome].name}, ${f.T.toFixed(0)} C, ${f.rain.toFixed(0)} mm, ${(hT * 1000).toFixed(0)} m` : q.find.any ? `its own generated species, ${(hT * 1000).toFixed(0)} m` : `${q.find.lat}, ${q.find.lon}` };
}
fs.mkdirSync(OUT, { recursive: true });
const planFile = path.join(OUT, 'views.json');
let plans = {};
if (fs.existsSync(planFile)) plans = Object.fromEntries(JSON.parse(fs.readFileSync(planFile, 'utf8')).views.map((w) => [w.name, w]));
const wantV = opt('--views', '').split(',').filter(Boolean), todo = VIEWS.filter((q) => !wantV.length || wantV.includes(q.name));
if (args.includes('--plan')) for (const q of todo) delete plans[q.name]; // (--plan: the views asked for planned again, the others kept)
for (const q of todo) if (!plans[q.name]) { const t0 = performance.now(), v = planView(q); if (v) { plans[q.name] = v; console.log(`plan ${q.name}: ${v.feature}, sun ${v.sunSin} (${((performance.now() - t0) / 1000).toFixed(1)} s)`); } else console.log(`plan ${q.name}: nothing found`); }
fs.writeFileSync(planFile, JSON.stringify({ note: 'positions (km from the world\'s middle), f and u in the body\'s frame; mt the mission clock (s); before: ?floragen=0', views: Object.values(plans) }, null, 1));
if (args.includes('--plan')) process.exit(0);

// ───────── the game ─────────
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.bin': 'application/octet-stream', '.webmanifest': 'application/json' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT); the plan is in views.json'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); }
    if (!REAL && u === '/src/render/gpu/context.js') buf = Buffer.from(String(buf).replace('FRAME_STALL_MS = 1500', 'FRAME_STALL_MS = 1e9').replace('WARM_LIMIT_MS = 150000, STEP_LIMIT_MS = 45000, BUDGET_MS = 60000', 'WARM_LIMIT_MS = 1e9, STEP_LIMIT_MS = 1e9, BUDGET_MS = 1e9'));
    if (u === '/src/render/celestial.js') buf = Buffer.from(String(buf).replace(/clouds: cloudy \? clouds : null,/g, 'clouds: null,')); // (the maps' cloud layer left off, to see the ground)
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));
const placeJs = async ([v]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, s = pl.session, sc = s.scene, body = sc.byId[v.body], Vv = W.v3, fc = pl.freeCam, sh = s.ship;
  s.mt0 = v.mt - s.t; W.advance(sc, v.mt);
  const wp = (b) => Vv.add(body.c, W.fromBody(body, b)), wd = (b) => W.fromBody(body, b);
  fc.p = wp(v.p); fc.f = wd(v.f); fc.u = wd(v.u); fc.r = Vv.norm(Vv.cross(fc.f, fc.u)); fc.v = [0, 0, 0]; fc.hud = false; fc.note = null; fc.lock = true; fc.attach = 'world'; fc.rel = null; fc.fov = 1.25;
  s.look = null; sh.dock = null; sh.fr = { kind: 'spin', id: body.id }; sh.gear = false; sh.v = [0, 0, 0]; sh.throttle = 0; sh.mode = 'normal'; sh.flash = 0;
  sh.p = Vv.add(v.p, Vv.mul(v.f, -0.6));
  if (v.v >= 2) { const C = await import('/src/render/celestial.js'); C.textureNow(body.b, body.texSeed); const g = C.hiTextureJob(body.b, body.texSeed); if (g) while (!g.next().done); }
};
const floraJs = async () => { const m = await import('/src/flight/gpu-ground-draw.js'), g = m.gpuGround(); const t = (window.__pilot.renderer.stats || {}).terrain; return { flora: g && g.last ? { ...(g.last.flora || {}), plants: g.last.plants } : null, terrain: t ? { fresh: t.fresh, pending: t.pending, shade: !t.shade || t.shade.idle } : null }; };
const twoFrames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const gapsJs = (n) => new Promise((ok) => { const out = []; let last = null; const tick = (t) => { if (last != null) out.push(t - last); last = t; if (out.length >= n) ok(out); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
const median = (a) => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
async function open(v, extra) {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });
  await ctx.addInitScript((real) => { window.__floraFarMs = real ? 2.5 : 400; window.__floraGenMs = real ? 2 : 400; try { for (const [k, x] of [['uiSize', '1'], ['hudStyle', 'classic'], ['renderScale', '1'], ['filmGrain', '0'], ['colorFringes', '0'], ['darkCorners', '0']]) localStorage.setItem(`space-wanderer.${k}`, x);
    localStorage.setItem('space-wanderer.graphics', JSON.stringify({ tone: 'filmic', bakedLight: true, aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: 'high', dof: false, renderScale: 1 })); } catch { /* fine */ } if (!real) window.__terrainShadowSlow = true; }, REAL);
  if (LEDGER) await ctx.addInitScript(installLedger);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if ((m.type() === 'error' && !/404/.test(m.text())) || (m.type() === 'warning' && /flora|shader/i.test(m.text()) && !/GL Driver/.test(m.text()))) console.log(`console ${m.type()}:`, m.text().slice(0, 900)); });
  const terr = v.v >= 2 ? `&terrain=unified&terrainv=${v.v}${REAL ? '' : '&terrainmat=0'}` : '';
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&hudshot=1&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gputrack=1&gpureal=1&system=${encodeURIComponent(v.system)}${terr}&nearcloud=0&cloud3d=0&cloudlayers=low&cloudshadow=0${extra}`);
  await p.waitForFunction((x) => window.__pilot && window.__pilot.session && window.__pilot.session.systemId === x && !!window.__pilot.session.scene, v.system, { timeout: 180000 }).then((h) => h.dispose()); // (a boolean, the handle let go: a handle on the scene keeps it alive, docs/crash-memory/README.md)
  await p.waitForTimeout(1500);
  await p.waitForFunction(() => !(window.__pilot.continuum && window.__pilot.continuum.state && window.__pilot.continuum.state.jump), null, { timeout: 240000 }).catch(() => {});
  await p.evaluate(() => { const pl = window.__pilot; pl.devOcean({ mode: 'ground' }); if (!pl.freeCam) pl.enterFreeCam(); if (pl.showOrbits) pl.command('orbits'); });
  return { ctx, p };
}
const file = path.join(OUT, `check${REAL ? '-realgpu' : ''}.json`);
const result = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
Object.assign(result, { card: REAL ? 'the real card' : 'SwiftShader', viewport: '640x360 window, 1X render (320x180), HIGH' });
const save = () => fs.writeFileSync(file, JSON.stringify(result, null, 1));
const views = todo.map((q) => plans[q.name]).filter(Boolean);
if (!args.includes('--sheet')) {
  const groups = {};
  for (const v of views) (groups[`${v.system}|${v.v}`] ??= []).push(v);
  for (const list of Object.values(groups)) for (const way of WANTWAYS) {
    const left = list.filter((v) => !(args.includes('--resume') && fs.existsSync(path.join(OUT, `${v.name}-${way}.png`))));
    if (!left.length) continue;
    let page = null;
    for (const v of left) {
      for (let tryN = 0; tryN < 3; tryN++) {
        try {
          page ??= await open(v, WAYS[way]);
          const p = page.p, t0 = Date.now();
          await p.evaluate(placeJs, [v]);
          let st = null;
          for (let k = 0; k < (REAL ? 600 : 300); k++) {
            await p.evaluate(twoFrames); st = await p.evaluate(floraJs);
            const fl = st.flora, tr = st.terrain;
            if (fl && fl.total && fl.baked >= fl.total && !fl.farBusy && !fl.genBusy && (!tr || (tr.fresh === 0 && !tr.pending && tr.shade)) && k > 4) break;
          }
          await p.evaluate(placeJs, [v]); await p.waitForTimeout(REAL ? 1500 : 1000); await p.evaluate(twoFrames);
          fs.writeFileSync(path.join(OUT, `${v.name}-${way}.png`), await p.screenshot({ timeout: 240000 }));
          const gaps = await p.evaluate(gapsJs, REAL ? 120 : 3); st = await p.evaluate(floraJs);
          let mem = null;
          if (LEDGER) { const c = await p.context().newCDPSession(p); await c.send('HeapProfiler.collectGarbage'); const h = await c.send('Runtime.getHeapUsage'), g = await p.evaluate(ledgerReport, 4); await c.detach(); mem = { heapMb: +(h.usedSize / 1048576).toFixed(1), backingMb: h.backingStorageSize != null ? +(h.backingStorageSize / 1048576).toFixed(1) : null, glMb: g && g.mb.total }; console.log(`  memory: heap ${mem.heapMb} MB, backing ${mem.backingMb} MB, GL ${mem.glMb} MB`); }
          (result.frames ??= []).splice(0, Infinity, ...(result.frames || []).filter((r) => !(r.view === v.name && r.way === way)), { view: v.name, way, medianMs: +median(gaps).toFixed(1), flora: st.flora, ...(mem ? { mem } : {}) });
          save();
          console.log(`${v.name} ${way}: ${((Date.now() - t0) / 1000).toFixed(0)} s, ${median(gaps).toFixed(0)} ms a frame, ${JSON.stringify(st.flora)}`);
          break;
        } catch (e) {
          // (a software card under load can lose its page: again on a new one)
          console.log(`${v.name} ${way}: ${String(e.message || e).split('\n')[0]}${tryN < 2 ? ', again on a new page' : ', given up'}`);
          if (page) { await page.ctx.close().catch(() => {}); page = null; }
        }
      }
    }
    if (page) await page.ctx.close().catch(() => {});
  }
}
// ───────── the contact sheet: before | after, a row a view ─────────
{
  const rows = VIEWS.map((q) => plans[q.name]).filter((v) => v && Object.keys(WAYS).every((w) => fs.existsSync(path.join(OUT, `${v.name}-${w}.png`)))); // (every view taken, whichever this run took)
  if (rows.length) {
    const ctx = await browser.newContext(), q = await ctx.newPage();
    const imgs = {}; for (const r of rows) for (const w of Object.keys(WAYS)) imgs[`${r.name}-${w}`] = fs.readFileSync(path.join(OUT, `${r.name}-${w}.png`)).toString('base64');
    const url = await q.evaluate(async ([imgs, rows]) => {
      const W = 640, H = 360, c = document.createElement('canvas'); c.width = 2 * W + 182; c.height = 50 + rows.length * (H + 4);
      const g = c.getContext('2d'); g.fillStyle = '#0b0d12'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#e8edf5'; g.font = 'bold 18px sans-serif'; g.fillText('Plants, unified terrain stage 3: before | after (1X, HIGH)', 8, 22);
      g.font = '14px sans-serif'; g.fillText('BEFORE (?floragen=0)', 174, 42); g.fillText('AFTER', 178 + W, 42);
      for (let r = 0; r < rows.length; r++) {
        g.fillStyle = '#e8edf5'; g.font = '13px sans-serif'; const words = `${rows[r].name.toUpperCase()}: ${rows[r].world}, ${rows[r].feature}`.split(' '); let line = '', y = 70 + r * (H + 4);
        for (const w of words) { if (g.measureText(`${line} ${w}`).width > 160) { g.fillText(line, 8, y); y += 16; line = w; } else line = line ? `${line} ${w}` : w; } g.fillText(line, 8, y);
        for (const [i, w] of ['before', 'after'].entries()) { const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${imgs[`${rows[r].name}-${w}`]}`)).blob()); g.drawImage(bm, 174 + i * (W + 4), 50 + r * (H + 4), W, H); }
      }
      return c.toDataURL('image/png').split(',')[1];
    }, [imgs, rows]);
    fs.writeFileSync(path.join(OUT, `sheet${REAL ? '-realgpu' : ''}.png`), Buffer.from(url, 'base64'));
    await ctx.close();
  }
}
await browser.close(); srv.close();
console.log(`pictures in ${OUT}`);
