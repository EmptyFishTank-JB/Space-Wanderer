// The planet generator (terrain version 4, docs/terrain/planet/), photographed: several generated worlds from orbit and on the ground, before (version 3: ?terrainv=3) and after (?terrainv=4), the
// same cameras, at 1x on the HIGH preset. The cameras are planned from the worlds' own climate (a desert, a forest, a snowy range, the coast) and written to views.json (kept: --plan plans again).
//   node tools/planet-shots.mjs [--world earth3,earth5,earth6,rocky2] [--views name,...] [--ways before,after] [--out docs/terrain/planet] [--mats] [--noshadow] [--url '&gullies=0'] [--profile] [--realgpu] [--plan] [--resume] [--sheet]
// SwiftShader unless --realgpu (tools/browser-launch.mjs); its frame times are a software card's. Without --mats the terrain materials are left out (a software card takes many minutes to bake them).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, advance, relief, toBody, v3 } from '../src/flight/world3d.js';
import { data } from '../tests/helpers.mjs';
import { heightSmooth3, planetFlags, dryOf } from '../src/flight/terrain3.js';
import { BIOMES } from '../src/flight/planet-climate.js';
import { setDefaultVersion } from '../src/flight/terrain-version.js';
import { pickSunTime, lookFrame } from './mountain-shots-lib.mjs';
import { profileFrames } from './frame-profile-lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'terrain', 'planet'))), REAL = realGpu(args), MATS = args.includes('--mats') || REAL;
const WAYS = { before: 3, after: 4 }, WANTWAYS = opt('--ways', 'before,after').split(',');
const WORLDS = {
  earth3: { system: 'mw1:6.-4.6.4', body: 'p2', what: 'earth3 (mw1:6.-4.6.4 p2, a warm living world, 324 K)' },
  earth5: { system: 'mw1:0.-6.-2.3', body: 'p2', what: 'earth5 (mw1:0.-6.-2.3 p2, a temperate living world, 300 K)' },
  earth6: { system: 'mw1:-3.3.-7.2', body: 'p2', what: 'earth6 (mw1:-3.3.-7.2 p2, a temperate living world, 294 K)' },
  rocky2: { system: 'mw1:4.-7.1.3', body: 'p1', what: 'rocky2 (mw1:4.-7.1.3 p1, a dry rocky plate world: the crust\'s age alone)' },
};
// name, world, what to find ({ orbit: radii out } | { biome: names, dry: a dry region, snow: a range at its snow line, coast }), camera distance and height (m), the sun's height (sin)
const V = (world, name, pick, dist, up, sun = 0.35) => ({ world, name, pick, dist, up, sun });
const VIEWS = [];
for (const w of ['earth3', 'earth5', 'earth6']) {
  VIEWS.push(V(w, 'orbit', { orbit: 3.2 }, 0, 0, 0.6), V(w, 'orbit-low', { orbit: 1.25 }, 0, 0, 0.5));
  VIEWS.push(V(w, 'forest', { biome: ['tropical rainforest', 'tropical seasonal forest', 'temperate forest', 'temperate rainforest', 'boreal forest'] }, 14000, 2200, 0.4));
  VIEWS.push(V(w, 'desert', { dry: true, biome: ['desert', 'shrubland', 'savanna'] }, 12000, 1500, 0.3));
  VIEWS.push(V(w, 'snowline', { snow: true }, 22000, 3500, 0.4));
}
VIEWS.push(V('rocky2', 'orbit', { orbit: 3.2 }, 0, 0, 0.6), V('rocky2', 'ground', { rough: true }, 15000, 2500, 0.3));
const D = Math.PI / 180;

// ───────── the plan (Node: on version 4's ground) ─────────
const scenes = {};
function sceneOf(world) {
  const w = WORLDS[world];
  if (!scenes[world]) { setDefaultVersion(4); const sc = systemScene(MW1_SEED, w.system, data.space, 0); advance(sc, 0); scenes[world] = { sc, mt0: 0, body: sc.byId[w.body] }; setDefaultVersion(null); }
  return scenes[world];
}
const norm = (a) => v3.norm(a);
const fib = (N) => Array.from({ length: N }, (_, i) => { const z = 1 - (2 * i + 1) / N, a = i * 2.399963, r = Math.sqrt(1 - z * z); return [r * Math.cos(a), r * Math.sin(a), z]; });
/** The ground's spread of heights (m) round n within a few km: rough ground reads better in a picture. */
const spread = (body, n, km) => { const hs = []; for (let k = 0; k < 8; k++) { const a = k * 0.785, t1 = norm(v3.cross(n, [0, 0, 1])), t2 = v3.cross(n, t1), q = norm(v3.add(n, v3.add(v3.mul(t1, (Math.cos(a) * km) / body.R), v3.mul(t2, (Math.sin(a) * km) / body.R)))); hs.push(heightSmooth3(body, q, 400)[0]); } return (Math.max(...hs) - Math.min(...hs)) * 1000; };
/** The spot a view looks at: { n (unit, body frame), what }. */
function pickSpot(body, pick) {
  const cands = fib(1500).filter((n) => !body.seas || heightSmooth3(body, n, 4000)[0] > 0.05);
  let best = null, bs = -1e9;
  if (pick.dry) for (const g of dryOf(body).list) { if (g.kind === 6) continue; const s = 10 - g.kind; if (s > bs) { bs = s; best = { n: g.n, what: `a dry region (kind ${g.kind}) in ${BIOMES[planetFlags(body, g.n).biome].name}` }; } }
  if (best) return best;
  for (const n of cands) {
    const f = planetFlags(body, n), h = heightSmooth3(body, n, 2000)[0];
    let s = -1e9;
    if (pick.biome && f && pick.biome.includes(BIOMES[f.biome].name)) s = -Math.abs(spread(body, n, 6) - 450) - pick.biome.indexOf(BIOMES[f.biome].name) * 120; // (hills, not a wall: a forest seen over rolling ground)
    const g = pick.snow && f ? planetFlags(body, n, Math.max(0, h)) : f; // (the snow line: the ground's own height, its temperature a few degrees either side of where snow lies all year)
    if (pick.snow && g) s = g.T > -11 && g.T < 1 ? spread(body, n, 10) : -1e9;
    if (pick.rough) s = spread(body, n, 8);
    if (s > bs) { bs = s; best = { n, what: g ? `${BIOMES[g.biome].name}, ${g.T.toFixed(0)} C, ${g.rain.toFixed(0)} mm${pick.snow ? `, ${(h * 1000).toFixed(0)} m` : ''}` : 'rough ground' }; }
  }
  return best;
}
function planView(q) {
  const { sc, mt0, body } = sceneOf(q.world), R = body.R, Rm = R * 1000;
  const sunAt = (t) => { advance(sc, t); return toBody(body, v3.norm(v3.mul(body.c, -1))); };
  if (q.pick.orbit) {
    // (from orbit: over the lit side, the sun a little behind the camera's shoulder; the world's biggest land under it on a living world)
    let n = fib(400).reduce((b, m) => { const h = heightSmooth3(body, m, 20000)[0]; return h > b.h ? { m, h: b.h + 0 * h, s: 0 } : b; }, { m: [1, 0, 0], h: -1e9 }).m;
    if (body.seas) { let bl = -1; for (const m of fib(240)) { let land = 0; for (const o of fib(60)) if (v3.dot(o, m) > 0.75 && heightSmooth3(body, o, 40000)[0] > 0) land++; if (land > bl) { bl = land; n = m; } } }
    const s = pickSunTime(n, sunAt, mt0, body.period || 86400, { steps: 480, want: q.sun }), sun = sunAt(s.t);
    const side = norm(v3.sub(sun, v3.mul(n, v3.dot(sun, n)))), dir = norm(v3.add(n, v3.mul(side, 0.25)));
    const p = v3.mul(dir, R * q.pick.orbit), look = lookFrame(p, v3.mul(n, R * (q.pick.orbit > 2 ? 0 : 1)), body.basis[2]);
    return { world: q.world, name: q.name, feature: `orbit ${q.pick.orbit} R`, system: WORLDS[q.world].system, body: WORLDS[q.world].body, mt: s.t, sunSin: +s.sin.toFixed(3), p: look.p, f: look.f, u: look.u, pBefore: null };
  }
  const F = pickSpot(body, q.pick);
  if (!F) return null;
  const s = pickSunTime(F.n, sunAt, mt0, body.period || 86400, { steps: 960, want: q.sun }), sun = sunAt(s.t);
  // (look across the light: from the side the sun is about 70 degrees off the line of sight)
  const t1 = norm(v3.cross(F.n, Math.abs(F.n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), t2 = v3.cross(F.n, t1), sh = norm(v3.sub(sun, v3.mul(F.n, v3.dot(sun, F.n))));
  let way = t1, bestS = -1e9;
  for (let k = 0; k < 16; k++) { const a = k * 22.5 * D, o = norm(v3.add(v3.mul(t1, Math.cos(a)), v3.mul(t2, Math.sin(a)))), ang = Math.acos(Math.max(-1, Math.min(1, v3.dot(v3.mul(o, -1), sh)))) / D, sc2 = -Math.abs(ang - 70); if (sc2 > bestS) { bestS = sc2; way = o; } }
  const c = norm(v3.add(v3.mul(F.n, Rm), v3.mul(way, q.dist)));
  const ground = Math.max(relief(body, c), heightSmooth3(body, c, Math.max(20, q.dist / 400))[0]), p = v3.mul(c, R + ground + q.up / 1000), aim = v3.mul(F.n, R + relief(body, F.n));
  const look = lookFrame(p, aim, F.n);
  return { world: q.world, name: q.name, feature: F.what, system: WORLDS[q.world].system, body: WORLDS[q.world].body, mt: s.t, sunSin: +s.sin.toFixed(3), p: look.p, f: look.f, u: look.u, pBefore: null };
}
fs.mkdirSync(OUT, { recursive: true });
const planFile = path.join(OUT, 'views.json');
let plans = {};
const planIn = fs.existsSync(planFile) ? planFile : path.join(ROOT, 'docs', 'terrain', 'planet', 'views.json'); // (a fresh --out folder takes the kept cameras, so its pictures compare with the docs')
if (fs.existsSync(planIn) && !args.includes('--plan')) plans = Object.fromEntries(JSON.parse(fs.readFileSync(planIn, 'utf8')).views.map((w) => [`${w.world}/${w.name}`, w]));
const wantW = opt('--world', Object.keys(WORLDS).join(',')).split(','), wantV = opt('--views', '').split(',').filter(Boolean);
const todo = VIEWS.filter((q) => wantW.includes(q.world) && (!wantV.length || wantV.includes(q.name)));
for (const q of todo) { const k = `${q.world}/${q.name}`; if (!plans[k]) { const t0 = performance.now(), v = planView(q); if (v) { plans[k] = v; console.log(`plan ${k}: ${v.feature}, sun sin ${v.sunSin} (${((performance.now() - t0) / 1000).toFixed(1)} s)`); } else console.log(`plan ${k}: nothing found`); } }
// (version 3's ground may stand higher than a camera planned on version 4's: a camera under it is lifted straight up by the difference)
for (const v of Object.values(plans)) {
  if (v.pBefore !== null && v.pBefore !== undefined) continue;
  const w = WORLDS[v.world]; setDefaultVersion(3); const b3 = systemScene(MW1_SEED, w.system, data.space, 0).byId[w.body]; setDefaultVersion(null);
  const { body } = sceneOf(v.world), d = norm(v.p), now = relief(body, d), was = relief(b3, d), over = v3.len(v.p) - body.R - now;
  v.pBefore = was > now - 0.2 && over - (was - now) < 0.3 ? v3.mul(d, v3.len(v.p) + (was - now) + 0.2) : null;
}
fs.writeFileSync(planFile, JSON.stringify({ note: 'positions (km from the world\'s middle), f and u in the body\'s own frame; mt is the mission clock (s); before: ?terrainv=3, after: ?terrainv=4', views: Object.values(plans) }, null, 1));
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
    if (u === '/src/render/celestial.js') buf = Buffer.from(String(buf).replace(/clouds: cloudy \? clouds : null,/g, 'clouds: null,')); // (the maps' cloud layer left off, to see the ground: orbit-shots.mjs --clear)
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));
const placeJs = async ([v]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, s = pl.session, sc = s.scene, body = sc.byId[v.body], V = W.v3, fc = pl.freeCam, sh = s.ship;
  s.mt0 = v.mt - s.t; W.advance(sc, v.mt);
  const wp = (b) => V.add(body.c, W.fromBody(body, b)), wd = (b) => W.fromBody(body, b);
  fc.p = wp(v.p); fc.f = wd(v.f); fc.u = wd(v.u); fc.r = V.norm(V.cross(fc.f, fc.u)); fc.v = [0, 0, 0]; fc.hud = false; fc.note = null; fc.lock = true; fc.attach = 'world'; fc.rel = null; fc.fov = 1.25;
  s.look = null; sh.dock = null; sh.fr = { kind: 'spin', id: body.id }; sh.gear = false; sh.v = [0, 0, 0]; sh.throttle = 0; sh.mode = 'normal'; sh.flash = 0;
  sh.p = V.add(v.p, V.mul(v.f, -0.6));
  // (the world's maps made now, whole, the fine one too: the game makes them in slices on the way in, and a picture taken on arrival would show the coarse stand-in)
  const C = await import('/src/render/celestial.js');
  C.textureNow(body.b, body.texSeed);
  const g = C.hiTextureJob(body.b, body.texSeed); if (g) while (!g.next().done);
};
const settledJs = (mats) => { const t = (window.__pilot.renderer.stats || {}).terrain; return !t || (t.fresh === 0 && !t.pending && (!t.shade || t.shade.idle) && (!mats || (t.materials || 0) >= 13)); }; // (mats: the 13 terrain materials baked too)
const statsJs = () => { const t = (window.__pilot.renderer.stats || {}).terrain; return t ? { ok: t.ok, reason: t.reason, patches: t.patches, shade: t.shade && t.shade.idle, materials: t.materials } : null; };
const prepJs = () => { const pl = window.__pilot, p = pl.renderer && pl.renderer.stats && pl.renderer.stats.prep; return p ? p.pending : 0; };
const twoFrames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const gapsJs = (n) => new Promise((ok) => { const out = []; let last = null; const tick = (t) => { if (last != null) out.push(t - last); last = t; if (out.length >= n) ok(out); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
const median = (a) => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
async function open(way, system) {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });
  await ctx.addInitScript((real) => { try { for (const [k, v] of [['uiSize', '1'], ['hudStyle', 'classic'], ['renderScale', '1'], ['filmGrain', '0'], ['colorFringes', '0'], ['darkCorners', '0']]) localStorage.setItem(`space-wanderer.${k}`, v);
    localStorage.setItem('space-wanderer.graphics', JSON.stringify({ tone: 'filmic', bakedLight: true, aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: 'high', dof: false, renderScale: 1 })); } catch { /* fine */ } if (!real) window.__terrainShadowSlow = true; }, REAL);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if ((m.type() === 'error' && !/404/.test(m.text())) || (m.type() === 'warning' && /terrain|shader/i.test(m.text()) && !/GL Driver/.test(m.text()))) console.log(`console ${m.type()}:`, m.text().slice(0, 600)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&hudshot=1&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gputrack=1&gpureal=1&system=${encodeURIComponent(system)}&terrain=unified&terrainv=${WAYS[way]}&nearcloud=0&cloud3d=0&cloudlayers=low&cloudshadow=0${MATS ? (REAL ? '' : `&matrows=${opt('--matrows', '512')}`) : '&terrainmat=0'}${args.includes('--noshadow') ? '&terrainshadow=0' : ''}${opt('--url', '')}`);
  await p.waitForFunction((x) => window.__pilot && window.__pilot.session && window.__pilot.session.systemId === x && window.__pilot.session.scene, system, { timeout: 180000 });
  await p.waitForTimeout(1500);
  await p.waitForFunction(() => !(window.__pilot.continuum && window.__pilot.continuum.state && window.__pilot.continuum.state.jump), null, { timeout: 240000 }).catch(() => {});
  await p.evaluate(() => { const pl = window.__pilot; pl.devOcean({ mode: 'ground' }); if (!pl.freeCam) pl.enterFreeCam(); if (pl.showOrbits) pl.command('orbits'); });
  return { ctx, p };
}
const settle = async (p, label) => {
  await p.evaluate(twoFrames);
  try { await p.waitForFunction(settledJs, MATS, { timeout: REAL ? 60000 : 600000, polling: 200 }); } catch { console.log(`  ${label}: not settled`, JSON.stringify(await p.evaluate(statsJs))); }
  await p.evaluate(twoFrames);
};
const file = path.join(OUT, `check${REAL ? '-realgpu' : ''}.json`);
const result = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
Object.assign(result, { card: REAL ? 'the real card' : 'SwiftShader', viewport: '640x360, render scale 1', materials: MATS });
const save = () => fs.writeFileSync(file, JSON.stringify(result, null, 1));
const keep = (row) => { const list = (result.frames ??= []), i = list.findIndex((a) => ['world', 'view', 'way'].every((k) => a[k] === row[k])); if (i >= 0) list[i] = row; else list.push(row); save(); };
const bySystem = {};
for (const q of todo) { const v = plans[`${q.world}/${q.name}`]; if (v) (bySystem[v.system] ??= []).push(v); }
if (!args.includes('--sheet')) for (const [system, views] of Object.entries(bySystem)) for (const way of WANTWAYS) {
  const left = views.filter((v) => !(args.includes('--resume') && fs.existsSync(path.join(OUT, v.world, `${v.name}-${way}.png`))));
  if (!left.length) continue;
  let page = null;
  for (const v of left) {
    for (let tryN = 0; tryN < 2; tryN++) {
      try {
        page ??= await open(way, system);
        const p = page.p, t0 = Date.now();
        await p.evaluate(placeJs, [way === 'before' && v.pBefore ? { ...v, p: v.pBefore } : v]);
        await settle(p, `${v.world} ${v.name} ${way}`);
        await p.waitForTimeout(REAL ? 800 : 3000); await settle(p, `${v.world} ${v.name} ${way}`);
        const dir = path.join(OUT, v.world); fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, `${v.name}-${way}.png`), await p.screenshot({ timeout: 240000 }));
        const gaps = await p.evaluate(gapsJs, REAL ? 120 : 3), st = await p.evaluate(statsJs);
        const prof = args.includes('--profile') ? await profileFrames(p, REAL ? 60 : 4, 15, /flight\/rivers\.js/) : null; // (--profile: the processor's share of a settled frame, by function)
        if (prof) console.log(`  ${v.world} ${v.name} ${way}: JavaScript ${prof.jsMsPerFrame} ms a frame (${prof.wallMs} ms wall)\n${prof.top.map((t) => `    ${t.ms} ms ${t.fn}`).join('\n')}\n  into the rivers:\n${prof.callers.map((t) => `    ${t.ms} ms ${t.chain}`).join('\n')}`);
        keep({ world: v.world, view: v.name, way, medianMs: +median(gaps).toFixed(1), patches: st && st.patches, ...(prof ? { jsMs: prof.jsMsPerFrame } : {}) });
        console.log(`${v.world} ${v.name} ${way}: ${((Date.now() - t0) / 1000).toFixed(0)} s ${median(gaps).toFixed(0)} ms ${JSON.stringify(st)}`);
        break;
      } catch (e) { console.log(`${v.world} ${v.name} ${way}: ${String(e.message || e).split('\n')[0]}${tryN ? '' : ', again on a new page'}`); if (page) { await page.ctx.close().catch(() => {}); page = null; } }
    }
  }
  if (page) { await page.ctx.close().catch(() => {}); page = null; }
}
// ───────── a contact sheet a world, and one of every world's orbit and ground views ─────────
const sheet = async (name, rows, title) => {
  const ctx = await browser.newContext(), q = await ctx.newPage();
  const imgs = {}; for (const r of rows) for (const s of Object.keys(WAYS)) imgs[`${r.key}-${s}`] = fs.readFileSync(path.join(OUT, r.world, `${r.view}-${s}.png`)).toString('base64');
  const url = await q.evaluate(async ([imgs, rows, ways, title]) => {
    const W = 640, H = 360, c = document.createElement('canvas'); c.width = 2 * W + 170 + 12; c.height = 50 + rows.length * (H + 4);
    const g = c.getContext('2d'); g.fillStyle = '#0b0d12'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#e8edf5'; g.font = 'bold 18px sans-serif'; g.fillText(title, 8, 22);
    g.font = '14px sans-serif'; g.fillText('BEFORE (VERSION 3)', 170, 42); g.fillText('AFTER (VERSION 4: THE PLANET GENERATOR)', 174 + W, 42);
    for (let r = 0; r < rows.length; r++) {
      g.fillStyle = '#e8edf5'; g.font = '13px sans-serif'; const words = rows[r].label.split(' '); let line = '', y = 70 + r * (H + 4);
      for (const w of words) { if (g.measureText(`${line} ${w}`).width > 155) { g.fillText(line, 8, y); y += 16; line = w; } else line = line ? `${line} ${w}` : w; } g.fillText(line, 8, y);
      for (let i = 0; i < ways.length; i++) { const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${imgs[`${rows[r].key}-${ways[i]}`]}`)).blob()); g.drawImage(bm, 170 + i * (W + 4), 50 + r * (H + 4), W, H); }
    }
    return c.toDataURL('image/png').split(',')[1];
  }, [imgs, rows, Object.keys(WAYS), title]);
  fs.writeFileSync(path.join(OUT, `sheet-${name}.png`), Buffer.from(url, 'base64'));
  await ctx.close();
};
const have = (wn, vn) => Object.keys(WAYS).every((s) => fs.existsSync(path.join(OUT, wn, `${vn}-${s}.png`)));
for (const [wn, w] of Object.entries(WORLDS)) {
  const rows = VIEWS.filter((q) => q.world === wn && wantW.includes(wn) && have(wn, q.name)).map((q) => { const v = plans[`${wn}/${q.name}`]; return { key: `${wn}-${q.name}`, world: wn, view: q.name, label: `${q.name.toUpperCase()}: ${v ? v.feature : ''}` }; });
  if (rows.length) await sheet(wn, rows, `${w.what}, 1x`);
}
for (const kind of ['orbit', 'ground']) {
  const rows = VIEWS.filter((q) => wantW.includes(q.world) && (kind === 'orbit' ? q.name === 'orbit' : ['forest', 'desert', 'snowline', 'ground'].includes(q.name)) && have(q.world, q.name)).map((q) => { const v = plans[`${q.world}/${q.name}`]; return { key: `${q.world}-${q.name}`, world: q.world, view: q.name, label: `${q.world.toUpperCase()} ${q.name.toUpperCase()}: ${v ? v.feature : ''}` }; });
  if (rows.length) await sheet(`${kind}-views`, rows, `The planet generator: ${kind === 'orbit' ? 'orbit views' : 'ground views'} of several seeds, 1x`);
}
await browser.close(); srv.close();
