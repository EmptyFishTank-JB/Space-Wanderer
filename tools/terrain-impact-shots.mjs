// Terrain landforms stage 4 (impacts and volcanoes), photographed (docs/terrain/stage4). Terrain version 3 (?terrain=unified&terrainv=3) at 1x on the HIGH preset, before (?impacts=0: stage 3's ground)
// and after, the same cameras. The cameras are planned from the worlds' own features and written to views.json (kept: delete it, or --plan, to plan again). The jump's white flash is held off.
//   --pops: a descent along the view's own line, 24 steps from 3 km back to the view (terrain-desert-shots.mjs's measure).
//   node tools/terrain-impact-shots.mjs [--pops] [--noshadow] [--world moon,mars,cratered,volcanic,earth] [--views name,...] [--ways before,after] [--out docs/terrain/stage4] [--mats] [--realgpu] [--plan] [--resume] [--sheet]
// SwiftShader unless --realgpu (tools/browser-launch.mjs). Without --mats the terrain materials are left out (a software card takes many minutes to bake them).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, advance, relief, toBody, v3 } from '../src/flight/world3d.js';
import { getSystem } from '../src/space/system.js';
import { data } from '../tests/helpers.mjs';
import { impactsOf, heightSmooth3 } from '../src/flight/terrain3.js';
import { impactsAt, IMP } from '../src/flight/impacts.js';
import { dirAtBody } from '../src/flight/dry-regions.js';
import { setDefaultVersion } from '../src/flight/terrain-version.js';
import { pickSunTime, lookFrame } from './mountain-shots-lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'terrain', 'stage4'))), REAL = realGpu(args), MATS = args.includes('--mats') || REAL;
const WAYS = { before: '&impacts=0', after: '' }, WANTWAYS = opt('--ways', 'before,after').split(',');
const WORLDS = {
  moon: { system: 'real:sol', body: 'luna', what: 'The Moon (real:sol): its basins, maria and craters in their true places' },
  mars: { system: 'real:sol', body: 'mars', what: 'Mars (real:sol): Olympus Mons, Tharsis, its craters' },
  cratered: { system: 'mw1:9.0.4.4', body: 'p4', what: 'a saturated airless generated world (mw1:9.0.4.4 p4)' },
  volcanic: { system: 'mw1:0.0.0.11', body: 'p5m2', what: 'a generated volcanic world with thin air (mw1:0.0.0.11 p5m2)' },
  earth: { system: 'real:sol', body: 'earth', what: 'Earth (real:sol): a volcano and Meteor Crater' },
};
// name, world, the feature (an authored name, a kind's biggest ([kind]), or a place's cell craters ({ la, lo, rMin, rMax })), where on it (radii from its middle), camera: distance and height (m over the
// ground, both as shares of the feature's radius when under 20), the azimuth from its e1 (degrees), the sun (sin)
const V = (world, name, pick, x, dist, up, az = 200, sun = 0.3) => ({ world, name, pick, x, dist, up, az, sun });
const VIEWS = [
  V('moon', 'tycho', 'Tycho', 0, 2.0, 0.9, 210, 0.3), V('moon', 'copernicus-wall', 'Copernicus', 0.55, 1.1, 0.07, 160, 0.3), V('moon', 'mare-imbrium', 'Archimedes', 1.6, 2.6, 0.18, 240, 0.12),
  V('moon', 'small-craters', { la: -30, lo: 10, rMin: 800, rMax: 3000 }, 0, 3, 0.6, 200, 0.35),
  V('mars', 'olympus-mons', 'Olympus Mons', 0, 0.8, 0.5, 200, 0.25), V('mars', 'olympus-scarp', 'Olympus Mons', 0.93, 0.22, 0.012, 20, 0.3), V('mars', 'crater-field', { la: -25, lo: 20, rMin: 5000, rMax: 25000 }, 0, 3, 0.5, 200, 0.25), V('mars', 'gale', 'Gale', 0.3, 1.6, 0.12, 200, 0.25),
  V('cratered', 'saturated', { la: 20, lo: 40, rMin: 1500, rMax: 9000 }, 0, 5, 0.8, 200, 0.35), V('cratered', 'basin', [IMP.crater, 0.6], 1, 1.5, 0.25, 180, 0.3),
  V('volcanic', 'shield', [IMP.shield], 0, 0.7, 0.45, 200, 0.3), V('volcanic', 'shield-flank', [IMP.shield], 0.4, 1.25, 0.015, 200, 0.25), V('volcanic', 'stratovolcano', [IMP.strato], 0, 2.5, 0.05, 200, 0.3), V('volcanic', 'cone-field', [IMP.cones], 0.3, 0.6, 0.06, 200, 0.25),
  V('earth', 'fuji', 'Fuji', 0, 3, 0.12, 200, 0.3), V('earth', 'meteor-crater', 'Meteor Crater', 0, 3.5, 0.6, 200, 0.25),
];
const D = Math.PI / 180;

// ───────── the plan (Node) ─────────
const scenes = {};
function sceneOf(world) {
  const w = WORLDS[world];
  if (!scenes[world]) {
    setDefaultVersion(3);
    const sys = w.system.startsWith('real:') ? getSystem(MW1_SEED, w.system, data.space) : null, mt0 = sys ? sys.startMt : 0;
    const sc = systemScene(MW1_SEED, w.system, data.space, mt0); advance(sc, mt0);
    scenes[world] = { sc, mt0, body: sc.byId[w.body] };
    setDefaultVersion(null);
  }
  return scenes[world];
}
const norm = (a) => v3.norm(a);
function pickFeature(body, pick) {
  const I = impactsOf(body);
  if (typeof pick === 'string') return I.feats.find((F) => F.name === pick);
  if (Array.isArray(pick)) return [...I.feats].filter((F) => F.kind === pick[0] && (pick[1] == null || F.age < pick[1])).sort((a, b) => b.R - a.R)[0];
  // (the biggest cell crater round a place, in its size range)
  const n = dirAtBody(body, pick.la * D, pick.lo * D), seen = new Set();
  let best = null;
  for (let k = 0; k < 400; k++) {
    const q = norm([0, 1, 2].map((c) => n[c] + (Math.sin(k * 1.7 + c) * 0.02 * k) / 400));
    for (const F of impactsAt(I, q, pick.rMin / 3, false, [])) if (F.kind === IMP.crater && F.R > pick.rMin && F.R < pick.rMax && !seen.has(F)) { seen.add(F); if (!best || F.R > best.R) best = F; }
  }
  return best;
}
function planView(q) {
  const { sc, mt0, body } = sceneOf(q.world), R = body.R, Rm = R * 1000, F = pickFeature(body, q.pick);
  if (!F) return null;
  const e2 = v3.cross(F.n, F.e1), way = (az) => [0, 1, 2].map((k) => F.e1[k] * Math.cos(az * D) + e2[k] * Math.sin(az * D));
  const at = (x, az) => norm([0, 1, 2].map((k) => F.n[k] * Rm + way(az)[k] * x * F.R));
  const sunAt = (t) => { advance(sc, t); return toBody(body, v3.norm(v3.mul(body.c, -1))); };
  const s = pickSunTime(at(q.x, q.az), sunAt, mt0, body.period || 86400, { steps: 960, want: q.sun }), sun = sunAt(s.t);
  // (the way to look from: of eight round the planned one, the one that has the sun about 70 degrees to the side of the line of sight, so the relief is lit across)
  let az = q.az, bestS = -1e9;
  for (let k = 0; k < 8; k++) {
    const a = q.az + 45 * k, t0 = at(q.x, a), up0 = norm(t0), o = norm(v3.sub(way(a), v3.mul(up0, v3.dot(way(a), up0)))), sh = norm(v3.sub(sun, v3.mul(up0, v3.dot(sun, up0))));
    const ang = Math.acos(Math.max(-1, Math.min(1, v3.dot(o, sh)))) / D, score = -Math.abs(ang - 70);
    if (score > bestS) { bestS = score; az = a; }
  }
  q = { ...q, az };
  const target = at(q.x, q.az), dist = q.dist < 20 ? q.dist * F.R : q.dist, upM = q.up < 20 ? q.up * F.R : q.up;
  const up = norm(target), out = norm(v3.sub(way(q.az), v3.mul(up, v3.dot(way(q.az), up))));
  const c = norm(v3.add(v3.mul(target, Rm), v3.mul(out, dist)));
  const ground = Math.max(relief(body, c), heightSmooth3(body, c, Math.max(20, dist / 400))[0]), p = v3.mul(c, R + ground + upM / 1000), aim = v3.mul(target, R + relief(body, target));
  const look = lookFrame(p, aim, up);
  return { world: q.world, name: q.name, feature: F.name || `${F.kind === IMP.crater ? 'crater' : 'feature'} R ${(F.R / 1000).toFixed(1)} km`, R: +F.R.toFixed(0), system: WORLDS[q.world].system, body: WORLDS[q.world].body, mt: s.t, sunSin: +s.sin.toFixed(3), p: look.p, f: look.f, u: look.u, pBefore: null };
}
fs.mkdirSync(OUT, { recursive: true });
const planFile = path.join(OUT, 'views.json');
let plans = {};
if (fs.existsSync(planFile) && !args.includes('--plan')) plans = Object.fromEntries(JSON.parse(fs.readFileSync(planFile, 'utf8')).views.map((w) => [`${w.world}/${w.name}`, w]));
const wantW = opt('--world', Object.keys(WORLDS).join(',')).split(','), wantV = opt('--views', '').split(',').filter(Boolean);
const todo = VIEWS.filter((q) => wantW.includes(q.world) && (!wantV.length || wantV.includes(q.name)));
for (const q of todo) { const k = `${q.world}/${q.name}`; if (!plans[k]) { const v = planView(q); if (v) { plans[k] = v; console.log(`plan ${k}: ${v.feature}, sun sin ${v.sunSin}`); } else console.log(`plan ${k}: no such feature`); } }
// (stage 3's ground, without the volcanoes, lies lower than a camera planned on stage 4's; it never stands over one by much, but a camera under it is lifted straight up to the same height over it)
for (const v of Object.values(plans)) {
  if (v.pBefore !== null && v.pBefore !== undefined) continue;
  const { body } = sceneOf(v.world), keep = impactsOf(body), d = norm(v.p), now = relief(body, d), over = v3.len(v.p) - body.R - now;
  body._imp = { ...keep, feats: [], cells: { ...keep.cells, p: 0 } }; body._v3 = null;
  const was = relief(body, d);
  body._imp = keep; body._v3 = null;
  v.pBefore = was > now && over - (was - now) < 0.03 ? v3.mul(d, v3.len(v.p) + (was - now)) : null;
}
fs.writeFileSync(planFile, JSON.stringify({ note: 'positions (km from the world\'s middle), f and u in the body\'s own frame; mt is the mission clock (s)', views: Object.values(plans) }, null, 1));
if (args.includes('--plan')) process.exit(0);

// ───────── the game ─────────
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT); the plan is in views.json'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); }
    // (a software card's frames take seconds: the game's watchdogs, which would drop the card for the processor, are held off for these pictures only)
    if (!REAL && u === '/src/render/gpu/context.js') buf = Buffer.from(String(buf).replace('FRAME_STALL_MS = 1500', 'FRAME_STALL_MS = 1e9').replace('WARM_LIMIT_MS = 150000, STEP_LIMIT_MS = 45000, BUDGET_MS = 60000', 'WARM_LIMIT_MS = 1e9, STEP_LIMIT_MS = 1e9, BUDGET_MS = 1e9'));
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));

const placeJs = async ([v]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, s = pl.session, sc = s.scene, body = sc.byId[v.body], V = W.v3, fc = pl.freeCam, sh = s.ship;
  s.mt0 = v.mt - s.t; W.advance(sc, v.mt);
  const wp = (b) => V.add(body.c, W.fromBody(body, b)), wd = (b) => W.fromBody(body, b);
  fc.p = wp(v.p); fc.f = wd(v.f); fc.u = wd(v.u); fc.r = V.norm(V.cross(fc.f, fc.u)); fc.v = [0, 0, 0]; fc.hud = false; fc.note = null; fc.lock = true; fc.attach = 'world'; fc.rel = null; fc.fov = 1.25;
  s.look = null; sh.dock = null; sh.fr = { kind: 'spin', id: body.id }; sh.gear = false; sh.v = [0, 0, 0]; sh.throttle = 0; sh.mode = 'normal'; sh.flash = 0; // (a move leaves the jump's white flash up while the game is held still: it would veil the whole picture)
  sh.p = V.add(v.p, V.mul(v.f, -0.6));
};
const settledJs = () => { const t = (window.__pilot.renderer.stats || {}).terrain; return !!t && t.fresh === 0 && !t.pending && (!t.shade || t.shade.idle); };
const statsJs = () => { const t = (window.__pilot.renderer.stats || {}).terrain; return t ? { ok: t.ok, reason: t.reason, patches: t.patches, shade: t.shade && t.shade.idle } : null; };
const twoFrames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const gapsJs = (n) => new Promise((ok) => { const out = []; let last = null; const tick = (t) => { if (last != null) out.push(t - last); last = t; if (out.length >= n) ok(out); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
const median = (a) => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
async function open(way, system) {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });
  await ctx.addInitScript((real) => { try { for (const [k, v] of [['uiSize', '1'], ['hudStyle', 'classic'], ['renderScale', '1'], ['filmGrain', '0'], ['colorFringes', '0'], ['darkCorners', '0']]) localStorage.setItem(`space-wanderer.${k}`, v);
    localStorage.setItem('space-wanderer.graphics', JSON.stringify({ tone: 'filmic', bakedLight: true, aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: 'high', dof: false, renderScale: 1 })); } catch { /* fine */ } if (!real) window.__terrainShadowRows = 384; }, REAL);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if ((m.type() === 'error' && !/404/.test(m.text())) || (m.type() === 'warning' && /terrain|shader/i.test(m.text()) && !/GL Driver/.test(m.text()))) console.log(`console ${m.type()}:`, m.text().slice(0, 600)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&hudshot=1&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gputrack=1&gpureal=1&system=${encodeURIComponent(system)}&terrain=unified&terrainv=3&nearcloud=0&cloud3d=0&cloudlayers=low&cloudshadow=0${MATS ? '' : '&terrainmat=0'}${args.includes('--pops') || args.includes('--noshadow') ? '&terrainshadow=0' : ''}${WAYS[way]}`);
  await p.waitForFunction((x) => window.__pilot && window.__pilot.session && window.__pilot.session.systemId === x && window.__pilot.session.scene, system, { timeout: 180000 });
  await p.waitForTimeout(1500);
  await p.waitForFunction(() => !(window.__pilot.continuum && window.__pilot.continuum.state && window.__pilot.continuum.state.jump), null, { timeout: 240000 }).catch(() => {}); // (the jump's flash gone)
  await p.evaluate(() => { const pl = window.__pilot; pl.devOcean({ mode: 'ground' }); if (!pl.freeCam) pl.enterFreeCam(); if (pl.showOrbits) pl.command('orbits'); }); // (no orbit lines over the sky)
  return { ctx, p };
}
const settle = async (p, label) => {
  await p.evaluate(twoFrames);
  try { await p.waitForFunction(settledJs, null, { timeout: REAL ? 60000 : 600000, polling: 200 }); } catch { console.log(`  ${label}: not settled`, JSON.stringify(await p.evaluate(statsJs))); }
  await p.evaluate(twoFrames);
};
const file = path.join(OUT, `check${REAL ? '-realgpu' : ''}.json`);
const result = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
Object.assign(result, { card: REAL ? 'the real card' : 'SwiftShader', viewport: '640x360, render scale 1', materials: MATS });
const save = () => fs.writeFileSync(file, JSON.stringify(result, null, 1));
const keep = (row) => { const list = (result.frames ??= []), i = list.findIndex((a) => ['world', 'view', 'way'].every((k) => a[k] === row[k])); if (i >= 0) list[i] = row; else list.push(row); save(); };

if (args.includes('--pops')) {
  for (const q of todo) for (const way of WANTWAYS) {
    const v = plans[`${q.world}/${q.name}`]; if (!v) continue;
    const { ctx, p } = await open(way, v.system);
    const diffs = [], STEPS = Number(opt('--steps', 24));
    let last = null;
    for (let k = 0; k <= STEPS; k++) {
      const back = k === STEPS ? 0 : 3 * 0.85 ** k; // (km still to go along the line of sight)
      await p.evaluate(placeJs, [{ ...v, p: v.p.map((c, i) => c - v.f[i] * back) }]);
      await settle(p, `${v.world} ${v.name} pop ${k}`);
      const png = (await p.screenshot({ timeout: 240000 })).toString('base64');
      const grey = await p.evaluate(async (b64) => { const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()), c = document.createElement('canvas'); c.width = 320; c.height = 180; const g = c.getContext('2d'); g.drawImage(bm, 0, 0, 320, 180); const d = g.getImageData(0, 0, 320, 180).data, out = []; for (let i = 0; i < d.length; i += 4) out.push(0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]); return out; }, png);
      if (last) diffs.push(grey.reduce((s, x, i) => s + Math.abs(x - last[i]), 0) / grey.length);
      last = grey;
    }
    const worst = Math.max(...diffs.map((d, i) => { const near = diffs.slice(Math.max(0, i - 3), i + 4).sort((a, b) => a - b); return d / Math.max(0.2, near[near.length >> 1]); }));
    const row = { world: v.world, view: v.name, way, steps: STEPS, worstRatio: +worst.toFixed(2), diffs: diffs.map((d) => +d.toFixed(2)) };
    result.pops = (result.pops ?? []).filter((r) => !(r.world === row.world && r.view === row.view && r.way === way)).concat(row); save();
    console.log(JSON.stringify(row));
    await ctx.close();
  }
  await browser.close(); srv.close(); process.exit(0);
}
const bySystem = {};
for (const q of todo) { const v = plans[`${q.world}/${q.name}`]; if (v) (bySystem[v.system] ??= []).push(v); }
if (!args.includes('--sheet')) for (const [system, views] of Object.entries(bySystem)) for (const way of WANTWAYS) {
  const left = views.filter((v) => !(args.includes('--resume') && fs.existsSync(path.join(OUT, v.world, `${v.name}-${way}.png`))));
  if (!left.length) continue;
  const { ctx, p } = await open(way, system);
  for (const v of left) {
    const t0 = Date.now();
    await p.evaluate(placeJs, [way === 'before' && v.pBefore ? { ...v, p: v.pBefore } : v]);
    await settle(p, `${v.world} ${v.name} ${way}`); await p.waitForTimeout(800); await settle(p, `${v.world} ${v.name} ${way}`);
    const dir = path.join(OUT, v.world); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${v.name}-${way}.png`), await p.screenshot({ timeout: 240000 }));
    const gaps = await p.evaluate(gapsJs, REAL ? 120 : 3), st = await p.evaluate(statsJs);
    keep({ world: v.world, view: v.name, way, medianMs: +median(gaps).toFixed(1), patches: st && st.patches });
    console.log(`${v.world} ${v.name} ${way}: ${((Date.now() - t0) / 1000).toFixed(0)} s ${median(gaps).toFixed(0)} ms ${JSON.stringify(st)}`);
  }
  await ctx.close();
}
// ───────── a contact sheet a world ─────────
for (const [wn, w] of Object.entries(WORLDS)) {
  const have = VIEWS.filter((q) => q.world === wn && wantW.includes(wn) && Object.keys(WAYS).every((s) => fs.existsSync(path.join(OUT, wn, `${q.name}-${s}.png`))));
  if (!have.length) continue;
  const ctx = await browser.newContext(), q = await ctx.newPage();
  const imgs = {}; for (const v of have) for (const s of Object.keys(WAYS)) imgs[`${v.name}-${s}`] = fs.readFileSync(path.join(OUT, wn, `${v.name}-${s}.png`)).toString('base64');
  const url = await q.evaluate(async ([imgs, names, ways, title]) => {
    const W = 640, H = 360, c = document.createElement('canvas'); c.width = 2 * W + 120 + 12; c.height = 50 + names.length * (H + 4);
    const g = c.getContext('2d'); g.fillStyle = '#0b0d12'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#e8edf5'; g.font = 'bold 18px sans-serif'; g.fillText(title, 8, 22);
    g.font = '14px sans-serif'; g.fillText('BEFORE (STAGE 3)', 120, 42); g.fillText('AFTER (IMPACTS AND VOLCANOES)', 124 + W, 42);
    for (let r = 0; r < names.length; r++) { g.fillStyle = '#e8edf5'; g.fillText(names[r].toUpperCase(), 8, 70 + r * (H + 4)); for (let i = 0; i < ways.length; i++) { const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${imgs[`${names[r]}-${ways[i]}`]}`)).blob()); g.drawImage(bm, 120 + i * (W + 4), 50 + r * (H + 4), W, H); } }
    return c.toDataURL('image/png').split(',')[1];
  }, [imgs, have.map((v) => v.name), Object.keys(WAYS), `${w.what}, terrain version 3, 1x`]);
  fs.writeFileSync(path.join(OUT, `sheet-${wn}.png`), Buffer.from(url, 'base64'));
  await ctx.close();
}
await browser.close(); srv.close();
