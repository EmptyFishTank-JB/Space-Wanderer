// Terrain landforms stage 3 (dry land and wind), photographed (docs/terrain/stage3). Terrain version 3 (?terrain=unified&terrainv=3) at 1x on the HIGH preset, before (?drylands=0: stage 2's ground) and
// after, the same cameras, at a low sun. The cameras are planned from the world's own dry regions and written to views.json (kept: delete it, or --plan, to plan again).
//   --pops: a descent along the view's own line, 24 steps from 3 km back to the view, the way to go shrinking by a fixed share; each step's picture differenced with the one before (mean |difference| of
//           the grey levels). A pop is a step that stands out of its neighbors: the largest ratio of a step's difference to the median of the seven round it (terrain-v3-check.mjs's measure).
//   node tools/terrain-desert-shots.mjs [--pops] [--noshadow] [--world earth,mars,desert,tamsin] [--views name,...] [--ways before,after] [--out docs/terrain/stage3] [--mats] [--realgpu] [--plan] [--resume] [--sheet]
// SwiftShader unless --realgpu (tools/browser-launch.mjs). Without --mats the terrain materials are left out (a software card takes many minutes to bake them).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, advance, relief, toBody, v3 } from '../src/flight/world3d.js';
import { getSystem } from '../src/space/system.js';
import { mavisAt } from '../src/space/authored.js';
import { data } from '../tests/helpers.mjs';
import { dryOf, dryFlags, heightSmooth3 } from '../src/flight/terrain3.js';
import { setDefaultVersion } from '../src/flight/terrain-version.js';
import { pickSunTime, lookFrame } from './mountain-shots-lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'terrain', 'stage3'))), REAL = realGpu(args), MATS = args.includes('--mats') || REAL;
const WAYS = { before: '&drylands=0', after: '' }, WANTWAYS = opt('--ways', 'before,after').split(',');
const WORLDS = {
  earth: { system: 'real:sol', body: 'earth', what: 'Earth (real:sol), its deserts in their true places' },
  mars: { system: 'real:sol', body: 'mars', what: 'Mars (real:sol)' },
  desert: { system: 'mw1:9.0.4.4', body: 'p2', what: 'a generated dry world (mw1:9.0.4.4 p2)' },
  tamsin: { system: mavisAt(MW1_SEED, data.space).systemId, body: 'pw', what: 'Tamsin: its dry country' },
};
// name, world, which region (its authored name, or [kind, sub]), camera: distance (m) and height over the ground (m), turn from the wind (degrees), aim (share of the height), sun (sin)
const V = (world, name, pick, dist, up, turn = 70, sun = 0.36) => ({ world, name, pick, dist, up, turn, sun });
const VIEWS = [
  V('earth', 'linear-high', 'Great Sand Sea', 5200, 900, 55), V('earth', 'transverse', 'Grand Erg Occidental', 900, 110, 70), V('earth', 'barchan', 'White Sands', 260, 38, 100), V('earth', 'star', 'Sossusvlei', 2400, 320, 60),
  V('earth', 'mesas', 'Monument Valley', 2600, 150, 40), V('earth', 'yardangs', 'Lut yardangs', 700, 110, 35), V('earth', 'badlands', 'Badlands', 800, 190, 60), V('earth', 'playa', 'Bonneville', 2500, 120, 90),
  V('mars', 'barchan', 'Nili Patera', 500, 80, 100), V('mars', 'yardangs', 'Aeolis Mensae', 600, 110, 35), V('mars', 'mesas', 'Deuteronilus Mensae', 5000, 500, 60), V('mars', 'transverse', 'Olympia Undae', 1000, 130, 75),
  V('desert', 'dunes', [1], 1300, 170, 65), V('desert', 'mesas', [2], 2500, 220, 50), V('desert', 'escarpment', [3], 2600, 260, 210), V('desert', 'yardangs', [4], 500, 90, 35), V('desert', 'playa', [6], 3000, 150, 0),
  V('tamsin', 'dunes', [1], 1300, 170, 65), V('tamsin', 'mesas', [2], 2500, 220, 50), V('tamsin', 'badlands', [5], 800, 180, 60),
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
function planView(q) {
  const { sc, mt0, body } = sceneOf(q.world), R = body.R, regs = dryOf(body).list, Rm = R * 1000;
  let list = Array.isArray(q.pick) ? regs.filter((g) => g.kind === q.pick[0] && (q.pick[1] == null || g.sub === q.pick[1])) : regs.filter((g) => g.name === q.pick);
  if (!list.length) return null;
  const h = (n) => heightSmooth3(body, n, 20)[0];
  // the place: in the region (the widest first), the point the landform stands tallest at (a playa: its middle), searched on a grid of 60 x 60
  list = [...list].sort((a, b) => b.rM - a.rM);
  const g = list[0], side = v3.cross(g.n, g.d);
  const at = (x, y) => norm([0, 1, 2].map((k) => g.n[k] * Rm + g.d[k] * x + side[k] * y));
  let target = g.n, best = -1e9;
  if (g.kind !== 6) {
    const span = Math.min(g.rM * 0.6, g.kind === 1 && g.sub === 2 ? 3000 : g.kind === 5 ? 800 : 5000);
    for (let j = 0; j < 60; j++) for (let i = 0; i < 60; i++) {
      const x = ((i - 29.5) / 30) * span, y = ((j - 29.5) / 30) * span, n = at(x, y), f = dryFlags(body, n, 20), z = (g.kind === 3 ? -Math.abs(f.strata - 1) * 100 : f.addM) - Math.hypot(x, y) * 0.002;
      if (z > best) { best = z; target = n; }
    }
  }
  const sunAt = (t) => { advance(sc, t); return toBody(body, v3.norm(v3.mul(body.c, -1))); };
  const s = pickSunTime(target, sunAt, mt0, body.period || 86400, { steps: 960, want: q.sun });
  const sun = sunAt(s.t);
  // the camera: q.dist from the target, turned from the wind, on the side the sun lights better, q.up over the ground there
  const up = norm(target), east = norm(v3.sub(g.d, v3.mul(up, v3.dot(g.d, up)))), north = v3.cross(up, east);
  const pos = (turn) => { const dir = v3.add(v3.mul(east, Math.cos(turn * D)), v3.mul(north, Math.sin(turn * D))); return norm(v3.sub(v3.mul(target, Rm), v3.mul(dir, q.dist))); };
  const lit = (turn) => { const c = pos(turn), away = norm(v3.sub(c, up)); return v3.dot(away, norm(v3.sub(sun, v3.mul(up, v3.dot(sun, up))))); };
  const turn = lit(q.turn) > lit(-q.turn) ? q.turn : -q.turn, c = pos(turn);
  const ground = Math.max(relief(body, c), h(c)), p = v3.mul(c, R + ground + q.up / 1000), aim = v3.mul(target, R + relief(body, target) - (g.kind === 2 ? -0.03 : 0.0));
  const look = lookFrame(p, aim, up);
  return { world: q.world, name: q.name, region: g.name || `kind ${g.kind}.${g.sub}`, system: WORLDS[q.world].system, body: WORLDS[q.world].body, mt: s.t, sunSin: +s.sin.toFixed(3), p: look.p, f: look.f, u: look.u, lam: g.lam, hM: g.h };
}
fs.mkdirSync(OUT, { recursive: true });
const planFile = path.join(OUT, 'views.json');
let plans = {};
if (fs.existsSync(planFile) && !args.includes('--plan')) plans = Object.fromEntries(JSON.parse(fs.readFileSync(planFile, 'utf8')).views.map((w) => [`${w.world}/${w.name}`, w]));
const wantW = opt('--world', Object.keys(WORLDS).join(',')).split(','), wantV = opt('--views', '').split(',').filter(Boolean);
const todo = VIEWS.filter((q) => wantW.includes(q.world) && (!wantV.length || wantV.includes(q.name)));
for (const q of todo) { const k = `${q.world}/${q.name}`; if (!plans[k]) { const v = planView(q); if (v) { plans[k] = v; console.log(`plan ${k}: ${v.region}, sun sin ${v.sunSin}`); } else console.log(`plan ${k}: no such region`); } }
// (stage 2's ground, without the dry land's flattening, can stand over a camera planned on stage 3's: the "before" picture's camera is then lifted straight up to the same height over it)
for (const v of Object.values(plans)) {
  if (v.pBefore !== undefined) continue;
  const { body } = sceneOf(v.world), keepRegs = dryOf(body), d = norm(v.p), now = relief(body, d);
  body._dry = { sort: null, list: [], count: 0, data: keepRegs.data }; body._v3 = null;
  const was = relief(body, d);
  body._dry = keepRegs; body._v3 = null;
  const lift = was - now;
  v.pBefore = lift > 0.002 && v3.len(v.p) - body.R - was < 0.03 ? v3.mul(d, v3.len(v.p) + lift) : null;
  if (v.pBefore) console.log(`plan ${v.world}/${v.name}: the before camera lifted ${(lift * 1000).toFixed(0)} m`);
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
  await p.evaluate(() => { const pl = window.__pilot; pl.devOcean({ mode: 'ground' }); if (!pl.freeCam) pl.enterFreeCam(); });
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
    g.font = '14px sans-serif'; g.fillText('BEFORE (STAGE 2)', 120, 42); g.fillText('AFTER (DRY LAND AND WIND)', 124 + W, 42);
    for (let r = 0; r < names.length; r++) { g.fillStyle = '#e8edf5'; g.fillText(names[r].toUpperCase(), 8, 70 + r * (H + 4)); for (let i = 0; i < ways.length; i++) { const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${imgs[`${names[r]}-${ways[i]}`]}`)).blob()); g.drawImage(bm, 120 + i * (W + 4), 50 + r * (H + 4), W, H); } }
    return c.toDataURL('image/png').split(',')[1];
  }, [imgs, have.map((v) => v.name), Object.keys(WAYS), `${w.what}, terrain version 3, 1x`]);
  fs.writeFileSync(path.join(OUT, `sheet-${wn}.png`), Buffer.from(url, 'base64'));
  await ctx.close();
}
await browser.close(); srv.close();
