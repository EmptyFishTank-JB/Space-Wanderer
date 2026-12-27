// Terrain landforms stage 5 (rivers and canyons), photographed (docs/terrain/stage5). Terrain version 3 (?terrain=unified&terrainv=3) at 1x on the HIGH preset, before (?rivers=0: stage 4's ground)
// and after, the same cameras. The cameras are planned from the worlds' own rivers and canyons and written to views.json (kept: delete it, or --plan, to plan again). The jump's white flash is held off.
//   --pops: a descent along the view's own line, 24 steps from 3 km back to the view (terrain-desert-shots.mjs's measure).
//   node tools/terrain-river-shots.mjs [--pops] [--noshadow] [--world earth,tamsin,mars,titan,rift] [--views name,...] [--ways before,after] [--out docs/terrain/stage5] [--mats] [--profile] [--realgpu] [--plan] [--resume] [--sheet]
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
import { riversOf, heightSmooth3 } from '../src/flight/terrain3.js';
import { nodeOf, cellRecs, RIVK } from '../src/flight/rivers.js';
import { cellsNear } from '../src/flight/cubesphere.js';
import { mavisAt } from '../src/space/authored.js';
import { dirAtBody } from '../src/flight/dry-regions.js';
import { setDefaultVersion } from '../src/flight/terrain-version.js';
import { pickSunTime, lookFrame } from './mountain-shots-lib.mjs';
import { profileFrames } from './frame-profile-lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'terrain', 'stage5'))), REAL = realGpu(args), MATS = args.includes('--mats') || REAL;
const WAYS = { before: '&rivers=0', after: '' }, WANTWAYS = opt('--ways', 'before,after').split(',');
const WORLDS = {
  earth: { system: 'real:sol', body: 'earth', what: 'Earth (real:sol): its rivers, valleys and deltas' },
  tamsin: { system: mavisAt(MW1_SEED, data.space).systemId, body: 'pw', what: 'Tamsin (a living plate world): rivers, mountain valleys, fans' },
  mars: { system: 'real:sol', body: 'mars', what: 'Mars (real:sol): Valles Marineris, the outflow channels, dry channels' },
  titan: { system: 'real:sol', body: 'titan', what: 'Titan (real:sol): methane rivers' },
  rift: { system: 'mw1:0.0.0.11', body: 'p5m2', what: 'a generated volcanic world with thin air (mw1:0.0.0.11 p5m2): rifts and dry channels' },
};
// name, world, the river (pick: { canyon, t } a world's own canyon by name; { big } the k-th biggest lowland river of level 0; { steep } a mountain valley; { fan: 0 delta | 1 alluvial }; { dry } a dry
// channel), where along it (0..1 for a canyon), camera: distance and height (m over the ground, both as shares of the river's valley half width when under 20), the azimuth from its way (degrees), the sun
const V = (world, name, pick, x, dist, up, az = 200, sun = 0.3) => ({ world, name, pick, x, dist, up, az, sun });
const VIEWS = [
  V('earth', 'big-river', { big: 0 }, 0, 4, 0.6, 160, 0.3), V('earth', 'river-low', { big: 3 }, 0, 2.5, 0.06, 170, 0.25), V('earth', 'valley', { steep: 0 }, 0, 1.2, 0.35, 150, 0.35), V('earth', 'delta', { fan: 0 }, 0, 1.3, 0.35, 180, 0.3),
  V('tamsin', 'valley', { steep: 1 }, 0, 1.2, 0.3, 150, 0.35), V('tamsin', 'river', { big: 1 }, 0, 5, 0.4, 160, 0.3), V('tamsin', 'fan', { fan: 1 }, 0, 1.6, 0.4, 180, 0.3),
  V('mars', 'coprates', { canyon: 'Coprates Chasma', t: 0.4 }, 0, 1.6, 0.3, 160, 0.35), V('mars', 'melas', { canyon: 'Melas Chasma', t: 0.5 }, 0, 1.1, 0.12, 200, 0.35),
  V('mars', 'noctis', { canyon: 'Noctis Labyrinthus c', t: 0.5 }, 0, 2.5, 0.8, 200, 0.35), V('mars', 'kasei', { canyon: 'Kasei Valles', t: 0.5 }, 0, 1.4, 0.25, 200, 0.3), V('mars', 'dry-channel', { dry: 2 }, 0, 3, 0.5, 200, 0.3),
  V('titan', 'methane-river', { big: 0 }, 0, 4, 0.5, 160, 0.3),
  V('rift', 'rift', { canyon: 'rift 0.0', t: 0.35 }, 0, 1.6, 0.3, 160, 0.35), V('rift', 'dry-channel', { dry: 0 }, 0, 3, 0.5, 200, 0.3),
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
/** The river a view looks at: { n (its point, unit), e1 (its way along the ground there), R (its valley's half width, m), name }. */
function pickRiver(body, pick) {
  const rv = riversOf(body);
  if (!rv) return null;
  const Rm = body.R * 1000;
  const of = (R, t = 0.5, name = '') => { const p = [0, 1, 2].map((k) => R.a[k] + ((R.kind === RIVK.fan ? R.b[k] * R.R : R.b[k] - R.a[k]) * t)), n = norm(p), e = norm(R.kind === RIVK.fan ? R.b : v3.sub(R.b, R.a)); return { n, e1: norm(v3.sub(e, v3.mul(n, v3.dot(e, n)))), R: R.kind === RIVK.fan ? R.R : Math.min(20000, Math.max(800, R.fw + R.cw + Math.min(R.hmax, 2000) / Math.max(R.ws, 0.35))), name: name || R.name || (R.kind === RIVK.fan ? (R.build ? 'alluvial fan' : 'delta') : `river, ${(R.cw * 2).toFixed(0)} m wide`) }; };
  if (pick.canyon) { const list = rv.canyons.filter((R) => R.name === pick.canyon); if (!list.length) return null; const R = list[Math.min(list.length - 1, Math.floor(pick.t * list.length))]; const o = of(R, (pick.t * list.length) % 1, pick.canyon); o.R = R.fw + R.cw + R.hmax / R.ws; return o; } // (a canyon: its whole width, rim to rim)
  if (!rv.levels.length) return null;
  nodeOf(rv, 0, 0, 0, 0);
  const T = rv.net0, K = T.K, idx = [];
  for (let i = 0; i < T.N; i++) if (!T.wet[i] && T.down[i] >= 0) idx.push(i);
  idx.sort((a, b) => T.A[b] - T.A[a]);
  const node = (i) => { const f = Math.floor(i / (K * K)), y = Math.floor((i - f * K * K) / K); return nodeOf(rv, 0, f, i - f * K * K - y * K, y); };
  let k = 0;
  for (const i of idx) {
    const N = node(i), R = N.recs.find((q) => q.kind === RIVK.seg);
    if (!R) continue;
    if (pick.big !== undefined && R.ws < 0.3 && !N.tgt.wetEnd && k++ === pick.big) return of(R, 0.5);
    if (pick.steep !== undefined && R.ws > 0.3 && R.ws < 1 && k++ === pick.steep) return of(R, 0.5);
    if (pick.dry !== undefined && R.wet < 0 && k++ === pick.dry) return of(R, 0.5);
    if (pick.fan === 0) { const F = N.recs.find((q) => q.kind === RIVK.fan && !q.build); if (F) return of(F, 0.4); }
  }
  if (pick.fan === 1) for (const i of idx.slice(0, 400)) {
    let F = null;
    cellsNear(T.dirs[i], Rm, rv.levels[1].K, 60000, (f, x, y) => { if (!F) F = nodeOf(rv, 1, f, x, y).recs.find((q) => q.kind === RIVK.fan && q.build) || null; });
    if (F) return of(F, 0.35);
  }
  return null;
}
function planView(q) {
  const { sc, mt0, body } = sceneOf(q.world), R = body.R, Rm = R * 1000, F = pickRiver(body, q.pick);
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
  return { world: q.world, name: q.name, feature: F.name, R: +F.R.toFixed(0), system: WORLDS[q.world].system, body: WORLDS[q.world].body, mt: s.t, sunSin: +s.sin.toFixed(3), p: look.p, f: look.f, u: look.u, pBefore: null };
}
fs.mkdirSync(OUT, { recursive: true });
const planFile = path.join(OUT, 'views.json');
let plans = {};
const docPlans = path.join(ROOT, 'docs', 'terrain', 'stage5', 'views.json'); // (a new --out starts from the pictures' own cameras, so its numbers compare with theirs)
if (!args.includes('--plan')) for (const f of [docPlans, planFile]) if (fs.existsSync(f)) Object.assign(plans, Object.fromEntries(JSON.parse(fs.readFileSync(f, 'utf8')).views.map((w) => [`${w.world}/${w.name}`, w])));
const wantW = opt('--world', Object.keys(WORLDS).join(',')).split(','), wantV = opt('--views', '').split(',').filter(Boolean);
const todo = VIEWS.filter((q) => wantW.includes(q.world) && (!wantV.length || wantV.includes(q.name)));
for (const q of todo) { const k = `${q.world}/${q.name}`; if (!plans[k]) { const v = planView(q); if (v) { plans[k] = v; console.log(`plan ${k}: ${v.feature}, sun sin ${v.sunSin}`); } else console.log(`plan ${k}: no such feature`); } }
// (stage 4's ground, without the rivers, stands higher than a camera planned on stage 5's may: a camera under it is lifted straight up to the same height over it)
for (const v of Object.values(plans)) {
  if (v.pBefore !== null && v.pBefore !== undefined) continue;
  const { body } = sceneOf(v.world), keep = riversOf(body), d = norm(v.p), now = relief(body, d), over = v3.len(v.p) - body.R - now;
  body._riv = null; body._v3 = null;
  const was = relief(body, d);
  body._riv = keep; body._v3 = null;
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
  let page = null;
  for (const v of left) {
    // (a page a view, and once more if the page dies: a software card's renderer runs short of memory over many views)
    for (let tryN = 0; tryN < 2; tryN++) {
      try {
        page ??= await open(way, system);
        const p = page.p, t0 = Date.now();
        await p.evaluate(placeJs, [way === 'before' && v.pBefore ? { ...v, p: v.pBefore } : v]);
        await settle(p, `${v.world} ${v.name} ${way}`); const settleS = +((Date.now() - t0) / 1000).toFixed(1); await p.waitForTimeout(800); await settle(p, `${v.world} ${v.name} ${way}`);
        const dir = path.join(OUT, v.world); fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, `${v.name}-${way}.png`), await p.screenshot({ timeout: 240000 }));
        const gaps = await p.evaluate(gapsJs, REAL ? 120 : 3), st = await p.evaluate(statsJs);
        const prof = args.includes('--profile') ? await profileFrames(p, REAL ? 60 : 4, 15, /flight\/rivers\.js/) : null; // (--profile: the processor's share of a settled frame, by function)
        if (prof) console.log(`  ${v.world} ${v.name} ${way}: JavaScript ${prof.jsMsPerFrame} ms a frame (${prof.wallMs} ms wall)\n${prof.top.map((t) => `    ${t.ms} ms ${t.fn}`).join('\n')}\n  into the rivers:\n${prof.callers.map((t) => `    ${t.ms} ms ${t.chain}`).join('\n')}`);
        keep({ world: v.world, view: v.name, way, settleS, medianMs: +median(gaps).toFixed(1), patches: st && st.patches, ...(prof ? { jsMs: prof.jsMsPerFrame } : {}) }); // (settleS: from placing the camera to the first settle)
        console.log(`${v.world} ${v.name} ${way}: ${((Date.now() - t0) / 1000).toFixed(0)} s ${median(gaps).toFixed(0)} ms ${JSON.stringify(st)}`);
        break;
      } catch (e) { console.log(`${v.world} ${v.name} ${way}: ${String(e.message || e).split('\n')[0]}${tryN ? '' : ', again on a new page'}`); }
      finally { if (page) { await page.ctx.close().catch(() => {}); page = null; } }
    }
  }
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
    g.font = '14px sans-serif'; g.fillText('BEFORE (STAGE 4)', 120, 42); g.fillText('AFTER (RIVERS AND CANYONS)', 124 + W, 42);
    for (let r = 0; r < names.length; r++) { g.fillStyle = '#e8edf5'; g.fillText(names[r].toUpperCase(), 8, 70 + r * (H + 4)); for (let i = 0; i < ways.length; i++) { const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${imgs[`${names[r]}-${ways[i]}`]}`)).blob()); g.drawImage(bm, 120 + i * (W + 4), 50 + r * (H + 4), W, H); } }
    return c.toDataURL('image/png').split(',')[1];
  }, [imgs, have.map((v) => v.name), Object.keys(WAYS), `${w.what}, terrain version 3, 1x`]);
  fs.writeFileSync(path.join(OUT, `sheet-${wn}.png`), Buffer.from(url, 'base64'));
  await ctx.close();
}
await browser.close(); srv.close();
