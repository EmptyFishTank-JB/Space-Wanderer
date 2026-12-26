// The flora (docs/flora/README.md), photographed in the game at 1X (320 x 180) on the HIGH preset: contact sheets of Earth's temperate, boreal and tropical country, a generated living world, an
// alien one, the edge of the near and far lists from 50 m, 500 m and 5 km up, and a closeup of every species (?floraonly=<species>, set by the page's __floraOnly here). Each view is also taken with ?flora=0 (the old plants)
// for comparing. The cameras are planned in Node from the same plant cells the game uses (flora.js v1Plant).
//   node tools/flora-shots.mjs [--sheets earth-temperate,...] [--closeups] [--only oak,pine] [--old] [--out docs/flora] [--realgpu] [--resume] [--plan] [--views name,...] [--debug] [--v3]
// --v3: terrain version 3 on the unified surface (the long shadows; its materials left out on a software card), the sheets' names with -v3.
// SwiftShader unless --realgpu (tools/browser-launch.mjs); frame times are SwiftShader's then.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, advance, relief, toBody, v3, atLatLon, wetAt } from '../src/flight/world3d.js';
import { getSystem } from '../src/space/system.js';
import { mavisAt } from '../src/space/authored.js';
import { data } from '../tests/helpers.mjs';
import { bodyTexture } from '../src/render/celestial.js';
import { earthAt, EARTH_CLASSES } from '../src/render/earthmap.js';
import { v1Plant } from '../src/flight/flora.js';
import { biomeAt, pickPlant, floraOf } from '../src/flight/flora-place.js';
import { pickSunTime, lookFrame } from './mountain-shots-lib.mjs';
import { setDefaultVersion } from '../src/flight/terrain-version.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'flora'))), REAL = realGpu(args), V3 = args.includes('--v3');
const FLORA = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/flora/flora.json'), 'utf8'));
const D = Math.PI / 180;

const WORLDS = {
  earth: { system: 'real:sol', body: 'earth' },
  tamsin: { system: mavisAt(MW1_SEED, data.space).systemId, body: 'pw' },
  alien: { system: opt('--alien-system', 'mw1:10.-2.-8.2'), body: opt('--alien-body', 'p3') },
};
// a view: world, a place to start looking from (lat, lon, degrees) and the biome wanted near it, the camera's height over the ground and its distance from the target (m), the sun's sine
const V = (world, lat, lon, want, up, dist, sun = 0.5, pitch = 0) => ({ world, lat, lon, want, up, dist, sun, pitch });
const SHEETS = {
  'earth-temperate': [V('earth', 50.5, 10, 'forest', 28, 260, 0.45, -0.05), V('earth', 39, -99, 'grass', 2.5, 30), V('earth', 46.5, 9, 'alpine', 4, 40), V('earth', 37.5, -80, 'forest', 60, 600, 0.25, -0.04)],
  'earth-boreal': [V('earth', 62, 100, 'taiga', 30, 260, 0.4, -0.05), V('earth', 56, -100, 'taiga', 80, 800, 0.3, -0.04), V('earth', 61, 60, 'taiga', 2.5, 30, 0.35)],
  'earth-tropic': [V('earth', -3, -60, 'jungle', 45, 300, 0.6, -0.05), V('earth', -3, 35, 'savanna', 4, 60), V('earth', 25.3, -80.6, 'coast', 4, 50), V('earth', 33, -112, 'arid', 3, 35)],
  life: [V('tamsin', 20, 30, 'forest', 30, 260, 0.45, -0.05), V('tamsin', 40, -60, 'grass', 3, 40), V('tamsin', -10, 100, 'jungle', 40, 300, 0.5, -0.05), V('tamsin', 55, 0, 'taiga', 60, 500, 0.35, -0.04)],
  'life-alien': [V('alien', 20, 30, 'alien', 4, 50), V('alien', -30, 120, 'alien', 40, 300, 0.45, -0.05)],
  // (the follow-ups' views: a stand of one species far enough to be impostors, and grass on rough ground; `only` as a closeup's)
  fixes: [{ ...V('earth', 33, -112, 'any', 7, 75, 0.55, -0.06), only: 'agave', share: 0.5 }, { ...V('earth', 33, -112, 'any', 2.5, 16, 0.55, -0.1), only: 'agave', share: 0.5 },
    { ...V('earth', 62, 100, 'any', 14, 110, 0.5, -0.03), only: 'pine', share: 0.25 }, V('earth', 46.52, 9.02, 'alpine', 1.6, 12, 0.55, -0.05), V('earth', 46.6, 8.9, 'alpine', 2.2, 25, 0.55, -0.12), V('earth', 46.56, 9.08, 'any', 1.0, 14, 0.4, -0.04),
    { ...V('earth', 50.5, 10, 'forest', 120, 260, 0.5, -0.02), ship: true }], // (the ship landed in a wood: the trees under its hull cleared)
  edge: [V('earth', 50.5, 10, 'forest', 50, 600, 0.45, -0.12), V('earth', 50.5, 10, 'forest', 500, 4000, 0.45, -0.1), V('earth', 50.5, 10, 'forest', 5000, 25000, 0.45, -0.18)],
};
// a closeup a species: where it grows (or anywhere green with ?floraonly)
const HOME = { spruce: [62, 100], pine: [62, 100], krummholz: [46.5, 9], oak: [50.5, 10], maple: [50.5, 10], birch: [61, 60], kapok: [-3, -60], acacia: [-3, 35], mangrove: [25.3, -80.6], snag: [62, 100],
  coconut: [25.3, -80.6], fan_palm: [33, -112], bush: [50.5, 10], scrub: [33, -112], tumbleweed: [33, -112], heather: [68, -100], fern: [50.5, 10], cushion: [46.5, 9], saguaro: [33, -112],
  prickly_pear: [33, -112], barrel: [33, -112], agave: [33, -112], yucca: [33, -112], grass: [39, -99], tussock: [-3, 35], wildflowers: [39, -99], reeds: [39, -99], lantern: [39, -99],
  fan_tree: [39, -99], spiral: [39, -99], cap: [39, -99] };

// ───────── the plan (Node) ─────────
const scenes = {};
function sceneOf(world) {
  const w = WORLDS[world];
  if (!scenes[world]) {
    const sys = w.system.startsWith('real:') ? getSystem(MW1_SEED, w.system, data.space) : null, mt0 = sys ? sys.startMt : 0;
    if (V3) setDefaultVersion(3);
    const sc = systemScene(MW1_SEED, w.system, data.space, mt0); advance(sc, mt0);
    setDefaultVersion(null);
    const body = sc.byId[w.body];
    scenes[world] = { sc, mt0, body, tex: bodyTexture(body.b, body.texSeed) };
  }
  return scenes[world];
}
/** v1's plant cells round a direction (km reach): the instances. */
function plantsNear(world, d, reachM) {
  const { body, tex } = sceneOf(world), dth = 7 / 1000 / body.R, lat = Math.asin(v3.dot(d, body.basis[2])), lon = Math.atan2(v3.dot(d, body.basis[1]), v3.dot(d, body.basis[0]));
  const ic = Math.floor(lat / dth), n = Math.ceil(reachM / 7), out = [];
  for (let i = ic - n; i <= ic + n; i++) {
    const dph = dth / Math.max(0.15, Math.cos((i + 0.5) * dth)), jc = Math.floor(lon / dph), m = Math.ceil((n * dth) / dph);
    for (let j = jc - m; j <= jc + m; j++) { const it = v1Plant(body, tex, i, j); if (it) out.push(it); }
  }
  return out;
}
function findPlace(q) {
  const { body } = sceneOf(q.world), fl = floraOf(body);
  const maxR = body.b.id === 'earth' ? 8 : 40;
  for (let r = 0; r <= maxR; r += r < 8 ? 0.25 : 1) for (let k = 0; k < Math.max(1, r * 12); k++) {
    const a = (k / Math.max(1, r * 12)) * 2 * Math.PI, lat = q.lat + r * Math.cos(a), lon = q.lon + r * Math.sin(a), d = atLatLon(body, lat * D, lon * D), h = relief(body, d);
    if (!fl) return d;
    if (body.seas && (h <= 0.002 || wetAt(body, d))) continue; // (land only)
    const b = biomeAt(body, d, h, fl);
    if (b && (b.name === q.want || q.want === 'any') && !(body.b.id === 'earth' && /^(deep|ocean|shelf|lake|seaice)$/.test(EARTH_CLASSES[earthAt(lat, lon)]))) return d;
  }
  return atLatLon(body, q.lat * D, q.lon * D);
}
function planView(q, name, target = null, look = null) {
  const { sc, mt0, body } = sceneOf(q.world), R = body.R;
  const tgt = target || findPlace(q);
  const sunAt = (t) => { advance(sc, t); return toBody(body, v3.norm(v3.mul(body.c, -1))); };
  let s = pickSunTime(tgt, sunAt, mt0, body.period || 86400, { steps: 480, want: q.sun });
  // (a high latitude in its winter: half a year on, so the sun stands where it is wanted)
  if (s.sin < q.sun * 0.7 && q.world === 'earth') { const s2 = pickSunTime(tgt, sunAt, mt0 + 182.6 * 86400, body.period || 86400, { steps: 480, want: q.sun }); if (s2.err < s.err) s = s2; }
  const sun = sunAt(s.t), up = v3.norm(tgt);
  // the camera: on the sun's side (the faces it looks at lit, a little across), q.dist from the target, q.up over the ground
  const sh = v3.norm(v3.sub(sun, v3.mul(up, v3.dot(sun, up)))), side = v3.cross(up, sh), way = v3.norm(v3.add(v3.mul(sh, 0.8), v3.mul(side, 0.6)));
  const cd = v3.norm(v3.add(tgt, v3.mul(way, q.dist / 1000 / R)));
  const p = v3.mul(cd, R + relief(body, cd) + q.up / 1000);
  const aimH = look ? look.h : 0;
  let aim = v3.mul(tgt, R + relief(body, tgt) + aimH / 1000);
  if (q.pitch) aim = v3.add(aim, v3.mul(up, q.pitch * q.dist / 1000));
  const lf = lookFrame(p, aim, up);
  return { name, world: q.world, system: WORLDS[q.world].system, body: WORLDS[q.world].body, mt: s.t, sunSin: +s.sin.toFixed(3), p: lf.p, f: lf.f, u: lf.u, only: look ? look.only : q.only || null, share: q.share || 0, ship: q.ship ? v3.norm(tgt) : null };
}
function closeupOf(id) {
  const [lat, lon] = HOME[id], q = V('earth', lat, lon, 'any', 1, 10, 0.55);
  const { body } = sceneOf('earth'), d = findPlace(q);
  // the nearest plant to the place: with ?floraonly every plant is the species, so any will do; its size from the flora file
  const its = plantsNear('earth', d, 250).filter((q) => q.h2 <= 0.015).sort((a, b) => v3.dot(b.nn, d) - v3.dot(a.nn, d));
  const it = its[0], sp = FLORA.species.find((s) => s.id === id), nv = sp.variants.length, v = sp.variants[Math.min(nv - 1, Math.floor(it.h3 * nv))], s = 0.78 + 0.44 * it.h1, h = v.h * s;
  const dist = Math.max(2.4, h * 1.75 + v.r * s * 1.2);
  return planView({ ...q, up: Math.max(0.8, h * 0.45), dist }, id, it.nn, { h: h * 0.45, only: id });
}

fs.mkdirSync(OUT, { recursive: true });
const wantSheets = opt('--sheets', args.includes('--closeups') ? '' : Object.keys(SHEETS).join(',')).split(',').filter(Boolean).filter((k) => k !== 'life-alien' || WORLDS.alien.system);
const plans = [];
for (const k of wantSheets) SHEETS[k].forEach((q, i) => plans.push({ sheet: V3 ? `${k}-v3` : k, ...planView(q, `${k}-${i + 1}${V3 ? '-v3' : ''}`) }));
if (args.includes('--closeups')) for (const id of (opt('--only', '') || Object.keys(HOME).join(',')).split(',').filter(Boolean)) plans.push({ sheet: 'closeups', ...closeupOf(id) });
const wantViews = opt('--views', '').split(',').filter(Boolean);
if (wantViews.length) plans.splice(0, plans.length, ...plans.filter((v) => wantViews.includes(v.name)));
console.log(`${plans.length} views`);
if (args.includes('--plan')) { for (const v of plans) console.log(v.name, v.sunSin, v.only || ''); process.exit(0); }

// ───────── the game ─────────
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
const placeJs = async ([v]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, s = pl.session, sc = s.scene, body = sc.byId[v.body], Vv = W.v3, fc = pl.freeCam, sh = s.ship;
  s.mt0 = v.mt - s.t; W.advance(sc, v.mt);
  const wp = (b) => Vv.add(body.c, W.fromBody(body, b)), wd = (b) => W.fromBody(body, b);
  fc.p = wp(v.p); fc.f = wd(v.f); fc.u = wd(v.u); fc.r = Vv.norm(Vv.cross(fc.f, fc.u)); fc.v = [0, 0, 0]; fc.hud = false; fc.note = null; fc.lock = true; fc.attach = 'world'; fc.rel = null; fc.fov = 1.25;
  s.look = null; sh.dock = null; sh.fr = { kind: 'spin', id: body.id }; sh.gear = false; sh.v = [0, 0, 0]; sh.throttle = 0; sh.mode = 'normal'; sh.flash = 0;
  sh.p = Vv.add(v.p, Vv.mul(v.f, -0.6));
  if (v.ship) { const C = await import('/src/flight/craft.js'); const n = Vv.norm(v.ship), e = Vv.norm(Vv.cross(body.basis[2], n)); sh.gear = true; C.placeOnGround(sc, sh, body.id, n, e); sh.mode = 'landed'; (await import('/src/flight/flora-collide.js')).syncFloraPads(sc, [sh]); } // (the free camera holds the game still: the clearing is made here)
};
const floraJs = async () => { const m = await import('/src/flight/gpu-ground-draw.js'), g = m.gpuGround(); return g && g.last ? { ...(g.last.flora || {}), plants: g.last.plants, rocks: g.last.rocks, draws: g.last.draws } : null; };
const twoFrames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const gapsJs = (n) => new Promise((ok) => { const out = []; let last = null; const tick = (t) => { if (last != null) out.push(t - last); last = t; if (out.length >= n) ok(out); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
const median = (a) => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
async function open(system, extra) {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });
  await ctx.addInitScript(() => { window.__floraFarMs = 400; try { for (const [k, v] of [['uiSize', '1'], ['hudStyle', 'classic'], ['renderScale', '1'], ['filmGrain', '0'], ['colorFringes', '0'], ['darkCorners', '0']]) localStorage.setItem(`space-wanderer.${k}`, v);
    localStorage.setItem('space-wanderer.graphics', JSON.stringify({ tone: 'filmic', bakedLight: true, aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: 'high', dof: false, renderScale: 1 })); } catch { /* fine */ } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if ((m.type() === 'error' && !/404/.test(m.text())) || (m.type() === 'warning' && /flora|shader/i.test(m.text()) && !/GL Driver/.test(m.text()))) console.log(`console ${m.type()}:`, m.text().slice(0, 900)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&hudshot=1&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gpureal=1&system=${encodeURIComponent(system)}&nearcloud=0&cloud3d=0&cloudlayers=low&cloudshadow=0${V3 ? '&terrain=unified&terrainv=3&terrainmat=0' : ''}${extra}`);
  await p.waitForFunction((x) => window.__pilot && window.__pilot.session && window.__pilot.session.systemId === x && window.__pilot.session.scene, system, { timeout: 180000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => { const pl = window.__pilot; pl.devOcean({ mode: 'ground' }); if (!pl.freeCam) pl.enterFreeCam(); });
  return { ctx, p };
}
const file = path.join(OUT, `check${REAL ? '-realgpu' : ''}.json`);
const result = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
Object.assign(result, { card: REAL ? 'the real card' : 'SwiftShader', viewport: '640x360 window, 1X render (320x180)' });
const save = () => fs.writeFileSync(file, JSON.stringify(result, null, 1));
const WAYS = args.includes('--old') ? [['new', ''], ['old', '&flora=0']] : [['new', '']];
const groups = {};
for (const v of plans) (groups[v.system] ??= []).push(v);
for (const [key, views] of Object.entries(groups)) for (const [way, extra] of WAYS) {
  const system = key;
  const left = views.filter((v) => !(args.includes('--resume') && fs.existsSync(path.join(OUT, v.sheet, `${v.name}-${way}.png`))));
  if (!left.length) continue;
  const { ctx, p } = await open(system, extra);
  for (const v of left) {
    const t0 = Date.now();
    await p.evaluate(([o, k]) => { window.__floraOnly = o; window.__floraOnlyShare = k; }, [v.only || null, v.share || 0]); // (a closeup: that species, a specimen here and there: flora-place.js)
    await p.evaluate(placeJs, [v]);
    // (settled: the far list gathered and every impostor baked, a few frames after)
    for (let k = 0; k < 400; k++) { await p.evaluate(twoFrames); const st = await p.evaluate(floraJs); if (args.includes('--debug')) console.log(k, JSON.stringify(st), JSON.stringify(await p.evaluate(async () => { const m = await import('/src/flight/gpu-flora.js'), f = m.gpuFlora(), F = f && f.flora.far; if (!F) return null; const s = window.__pilot.session, b = s.scene.byId.earth; return { anchor: F.anchor && F.anchor.map((x) => +x.toFixed(3)), job: !!F.job, sameBody: F.body === b, n: F.n, ms: window.__floraFarMs }; }))); if (way === 'old' || (st && st.total && st.baked >= st.total && !st.farBusy && k > 3)) break; }
    await p.evaluate(placeJs, [v]); await p.waitForTimeout(REAL ? 1500 : 800); await p.evaluate(twoFrames);
    const dir = path.join(OUT, v.sheet); fs.mkdirSync(dir, { recursive: true });
    const shot = await p.screenshot({ timeout: 240000 });
    fs.writeFileSync(path.join(dir, `${v.name}-${way}.png`), shot);
    const gaps = await p.evaluate(gapsJs, REAL ? 90 : 3), st = await p.evaluate(floraJs);
    (result.frames ??= []).splice(0, Infinity, ...(result.frames || []).filter((r) => !(r.view === v.name && r.way === way)), { view: v.name, way, medianMs: +median(gaps).toFixed(1), flora: st });
    save();
    console.log(`${v.name} ${way}: ${((Date.now() - t0) / 1000).toFixed(0)} s, ${median(gaps).toFixed(0)} ms a frame, ${JSON.stringify(st)}`);
  }
  await ctx.close();
}
await browser.close(); srv.close();
console.log(`pictures in ${OUT}: ${[...new Set(plans.map((v) => v.sheet))].join(', ')}`);
