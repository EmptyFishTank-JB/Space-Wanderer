// Unified terrain stage 3's rocks and craters, photographed (docs/terrain/rocks/README.md): the rock pool (rock-pool.js, gpu-rock-pool-glsl.js) close to the ground and the crater decals from
// a few km up, on Earth, Mars, the Moon and a version 4 world, at 1x on the HIGH preset with the 13 materials baked.
//   node tools/rock-crater-shots.mjs [--views name,...] [--ways after,nodecal,before] [--root <a checkout to serve for 'before'>] [--out docs/terrain/rocks] [--realgpu] [--resume] [--sheet]
// 'before' is the same view served from another checkout (--root: main before stage 3); 'nodecal' is ?craterdecals=0 (the decals off). SwiftShader unless --realgpu (tools/browser-launch.mjs); its frame
// times are a software card's.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, advance, relief, toBody, v3 } from '../src/flight/world3d.js';
import { getSystem } from '../src/space/system.js';
import { data } from '../tests/helpers.mjs';
import { dirAtBody } from '../src/flight/dry-regions.js';
import { setDefaultVersion } from '../src/flight/terrain-version.js';
import { pickSunTime, lookFrame } from './mountain-shots-lib.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(HERE, 'docs', 'terrain', 'rocks'))), REAL = realGpu(args);
const WAYS = { before: '', after: '', nodecal: '&craterdecals=0' }, WANTWAYS = opt('--ways', 'after').split(',');
const ROOTS = { before: path.resolve(opt('--root', HERE)) };
// name, system, body, terrain version, latitude and longitude (degrees), camera distance and height (m), the sun's height (sin), the downward look (share of the height to aim under the target), what
const V = (name, system, body, tv, lat, lon, dist, up, sun, what) => ({ name, system, body, tv, lat, lon, dist, up, sun, what });
const VIEWS = [
  V('earth-rocks2', 'real:sol', 'earth', 3, 36.5, -110.5, 28, 2.2, 0.35, 'Earth, the Colorado Plateau, from 2 m (version 3)'),
  V('mars-rocks2', 'real:sol', 'mars', 3, -4.6, 137.4, 28, 2.2, 0.35, 'Mars, Gale crater, from 2 m (version 3)'),
  V('moon-rocks2', 'real:sol', 'luna', 3, -9.0, 15.5, 28, 2.2, 0.3, 'The Moon, the Descartes highlands, from 2 m (version 3)'),
  V('v4-rocks2', 'mw1:0.-6.-2.3', 'p2', 4, 0, 0, 28, 2.2, 0.35, 'A version 4 world (0.-6.-2.3 p2), on its highest ground, from 2 m'),
  V('moon-craters', 'real:sol', 'luna', 3, -9.0, 15.5, 5000, 2500, 0.3, 'The Moon, the Descartes highlands, from 2.5 km (version 3)'),
  V('mars-craters', 'real:sol', 'mars', 3, -4.6, 137.4, 5000, 2500, 0.35, 'Mars, Gale crater, from 2.5 km (version 3)'),
  V('moon-rover2', 'real:sol', 'luna', 3, -9.0, 15.5, 60, 9, 0.3, 'The Moon, the Descartes highlands, from 9 m (version 3)'),
];
const D = Math.PI / 180;

// ───────── the plan (Node: on each view's own version) ─────────
const scenes = {};
function sceneOf(system, tv) {
  const k = `${system}@${tv}`;
  if (!scenes[k]) { setDefaultVersion(tv); const sys = system.startsWith('real:') ? getSystem(MW1_SEED, system, data.space) : null, mt0 = sys ? sys.startMt : 0; const sc = systemScene(MW1_SEED, system, data.space, mt0); advance(sc, mt0); scenes[k] = { sc, mt0 }; setDefaultVersion(null); }
  return scenes[k];
}
const norm = (a) => v3.norm(a);
function planView(q) {
  const { sc, mt0 } = sceneOf(q.system, q.tv), body = sc.byId[q.body], R = body.R, Rm = R * 1000;
  let n = dirAtBody(body, q.lat * D, q.lon * D);
  if (q.lat === 0 && q.lon === 0) { // (a generated world: its highest dry ground of a coarse search, then a little down its flank)
    let best = null;
    for (let i = 0; i < 4000; i++) { const y = 1 - (2 * (i + 0.5)) / 4000, r = Math.sqrt(1 - y * y), a = Math.PI * (3 - Math.sqrt(5)) * i, d = [Math.cos(a) * r, y, Math.sin(a) * r], h = relief(body, d); if (Math.abs(y) < 0.8 && (!best || h > best.h)) best = { d, h }; }
    n = best.d;
  }
  const sunAt = (t) => { advance(sc, t); return toBody(body, v3.norm(v3.mul(body.c, -1))); };
  const tan = (m) => { const t1 = norm(v3.cross(m, Math.abs(m[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])); return [t1, v3.cross(m, t1)]; };
  if (q.dist < 200) { // (near the ground: the levelest spot within 3 km, so the view is across the ground and not into a hillside)
    const [a1, a2] = tan(n), slopeAt = (m) => { const [b1, b2] = tan(m), h0 = relief(body, m); let w = 0; for (const [x, y] of [[1, 0], [0, 1], [-1, 0], [0, -1], [0.7, 0.7], [-0.7, -0.7]]) { const o = norm(v3.add(v3.mul(m, Rm), v3.add(v3.mul(b1, x * 40), v3.mul(b2, y * 40)))); w = Math.max(w, Math.abs(relief(body, o) - h0) * 1000 / 40); } return w; };
    let best = { m: n, w: slopeAt(n) };
    for (let i = 1; i <= 80; i++) { const r = 3000 * Math.sqrt(i / 80), a = i * 2.39996, m = norm(v3.add(v3.mul(n, Rm), v3.add(v3.mul(a1, r * Math.cos(a)), v3.mul(a2, r * Math.sin(a))))), w = slopeAt(m); if (w < best.w) best = { m, w }; }
    n = best.m;
  }
  const s = pickSunTime(n, sunAt, mt0, body.period || 86400, { steps: 960, want: q.sun }), sun = sunAt(s.t);
  const [t1, t2] = tan(n), sh = norm(v3.sub(sun, v3.mul(n, v3.dot(sun, n))));
  // (the sun from the side and a little behind near the ground, so the rocks are lit and cast their shadows across the view; across the light from high up)
  const want = q.dist < 200 ? 125 : 70;
  let way = t1, bestS = -1e9;
  for (let k = 0; k < 16; k++) { const a = k * 22.5 * D, o = norm(v3.add(v3.mul(t1, Math.cos(a)), v3.mul(t2, Math.sin(a)))), ang = Math.acos(Math.max(-1, Math.min(1, v3.dot(v3.mul(o, -1), sh)))) / D, sc2 = -Math.abs(ang - want); if (sc2 > bestS) { bestS = sc2; way = o; } }
  const c = norm(v3.add(v3.mul(n, Rm), v3.mul(way, q.dist))), p = v3.mul(c, R + relief(body, c) + q.up / 1000), aim = v3.mul(n, R + relief(body, n));
  const look = lookFrame(p, aim, n);
  return { name: q.name, what: q.what, system: q.system, body: q.body, tv: q.tv, mt: s.t, sunSin: +s.sin.toFixed(3), p: look.p, f: look.f, u: look.u };
}
fs.mkdirSync(OUT, { recursive: true });
const planFile = path.join(OUT, 'views.json');
let plans = {};
if (fs.existsSync(planFile) && !args.includes('--plan')) plans = Object.fromEntries(JSON.parse(fs.readFileSync(planFile, 'utf8')).views.map((w) => [w.name, w]));
const wantV = opt('--views', '').split(',').filter(Boolean), todo = VIEWS.filter((q) => !wantV.length || wantV.includes(q.name));
for (const q of todo) if (!plans[q.name]) { const v = planView(q); plans[q.name] = v; console.log(`plan ${q.name}: sun sin ${v.sunSin}`); }
fs.writeFileSync(planFile, JSON.stringify({ note: 'positions (km from the world\'s middle), f and u in the body\'s own frame; mt is the mission clock (s)', views: Object.values(plans) }, null, 1));
if (args.includes('--plan')) process.exit(0);

// ───────── the game ─────────
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT); the plan is in views.json'); process.exit(0); }
let ROOT = HERE;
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
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, s = pl.session, sc = s.scene, body = sc.byId[v.body], V = W.v3, fc = pl.freeCam, sh = s.ship;
  s.mt0 = v.mt - s.t; W.advance(sc, v.mt);
  const wp = (b) => V.add(body.c, W.fromBody(body, b)), wd = (b) => W.fromBody(body, b);
  fc.p = wp(v.p); fc.f = wd(v.f); fc.u = wd(v.u); fc.r = V.norm(V.cross(fc.f, fc.u)); fc.v = [0, 0, 0]; fc.hud = false; fc.note = null; fc.lock = true; fc.attach = 'world'; fc.rel = null; fc.fov = 1.25;
  s.look = null; sh.dock = null; sh.fr = { kind: 'spin', id: body.id }; sh.gear = false; sh.v = [0, 0, 0]; sh.throttle = 0; sh.mode = 'normal'; sh.flash = 0;
  sh.p = V.add(v.p, V.mul(v.f, -0.6));
  const C = await import('/src/render/celestial.js');
  if (body.b && body.b.tex !== false) { try { C.textureNow(body.b, body.texSeed); const g = C.hiTextureJob(body.b, body.texSeed); if (g) while (!g.next().done); } catch { /* a world without a made map */ } }
};
const settledJs = () => { const t = (window.__pilot.renderer.stats || {}).terrain; return !!t && t.fresh === 0 && !t.pending && (!t.shade || t.shade.idle) && (t.materials || 0) >= 13; };
const statsJs = () => { const st = window.__pilot.renderer.stats || {}, t = st.terrain, g = st.gpuGround; return { terrain: t ? { ok: t.ok, patches: t.patches, materials: t.materials, decals: t.decals } : null, ground: g ? { ms: g.ms, draws: g.draws, rocks: g.rocks, pool: g.pool } : null, scatter: st.scatter || null }; };
const twoFrames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const gapsJs = (n) => new Promise((ok) => { const out = []; let last = null; const tick = (t) => { if (last != null) out.push(t - last); last = t; if (out.length >= n) ok(out); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
const median = (a) => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
async function open(way, system, tv) {
  ROOT = ROOTS[way] || HERE;
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });
  await ctx.addInitScript(() => { try { for (const [k, v] of [['uiSize', '1'], ['hudStyle', 'classic'], ['renderScale', '1'], ['filmGrain', '0'], ['colorFringes', '0'], ['darkCorners', '0']]) localStorage.setItem(`space-wanderer.${k}`, v);
    localStorage.setItem('space-wanderer.graphics', JSON.stringify({ tone: 'filmic', bakedLight: true, aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: 'high', dof: false, renderScale: 1 })); } catch { /* fine */ } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if ((m.type() === 'error' && !/404/.test(m.text())) || (m.type() === 'warning' && /terrain|shader|ground|rock/i.test(m.text()) && !/GL Driver/.test(m.text()))) console.log(`console ${m.type()}:`, m.text().slice(0, 900)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&hudshot=1&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gputrack=1&gpureal=1&system=${encodeURIComponent(system)}&terrain=unified&terrainv=${tv}&nearcloud=0&cloud3d=0&cloudlayers=low&cloudshadow=0${REAL ? '' : `&matrows=${opt('--matrows', '64')}`}${WAYS[way] || ''}`);
  await p.waitForFunction((x) => window.__pilot && window.__pilot.session && window.__pilot.session.systemId === x && window.__pilot.session.scene, system, { timeout: 180000 });
  await p.waitForTimeout(1500);
  await p.waitForFunction(() => !(window.__pilot.continuum && window.__pilot.continuum.state && window.__pilot.continuum.state.jump), null, { timeout: 240000 }).catch(() => {});
  await p.evaluate(() => { const pl = window.__pilot; pl.devOcean({ mode: 'ground' }); if (!pl.freeCam) pl.enterFreeCam(); if (pl.showOrbits) pl.command('orbits'); });
  return { ctx, p };
}
const settle = async (p, label) => {
  await p.evaluate(twoFrames);
  try { await p.waitForFunction(settledJs, null, { timeout: REAL ? 60000 : 900000, polling: 250 }); } catch { console.log(`  ${label}: not settled`, JSON.stringify(await p.evaluate(statsJs))); }
  await p.evaluate(twoFrames);
};
const file = path.join(OUT, `check${REAL ? '-realgpu' : ''}.json`);
const result = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
Object.assign(result, { card: REAL ? 'the real card' : 'SwiftShader', viewport: '640x360, render scale 1', materials: true });
const save = () => fs.writeFileSync(file, JSON.stringify(result, null, 1));
const keep = (row) => { const list = (result.frames ??= []), i = list.findIndex((a) => a.view === row.view && a.way === row.way); if (i >= 0) list[i] = row; else list.push(row); save(); };
const sfx = REAL ? '-realgpu' : '';
const groups = {};
for (const q of todo) { const v = plans[q.name]; (groups[`${v.system}@${v.tv}`] ??= []).push(v); }
if (!args.includes('--sheet')) for (const views of Object.values(groups)) for (const way of WANTWAYS) {
  const left = views.filter((v) => !(args.includes('--resume') && fs.existsSync(path.join(OUT, `${v.name}-${way}${sfx}.png`))));
  if (!left.length) continue;
  let page = null;
  for (const v of left) {
    for (let tryN = 0; tryN < 2; tryN++) {
      try {
        page ??= await open(way, v.system, v.tv);
        const p = page.p, t0 = Date.now();
        await p.evaluate(placeJs, [v]);
        await settle(p, `${v.name} ${way}`);
        await p.waitForTimeout(REAL ? 800 : 3000); await settle(p, `${v.name} ${way}`);
        fs.writeFileSync(path.join(OUT, `${v.name}-${way}${sfx}.png`), await p.screenshot({ timeout: 240000 }));
        const gaps = await p.evaluate(gapsJs, REAL ? 120 : 3), st = await p.evaluate(statsJs);
        keep({ view: v.name, way, medianMs: +median(gaps).toFixed(1), ...st });
        console.log(`${v.name} ${way}: ${((Date.now() - t0) / 1000).toFixed(0)} s ${median(gaps).toFixed(0)} ms ${JSON.stringify(st)}`);
        if (!args.includes('--reuse')) { await page.ctx.close().catch(() => {}); page = null; } // (a page a view: on SwiftShader a page that has been to another world before crashed now and then)
        break;
      } catch (e) { console.log(`${v.name} ${way}: ${String(e.message || e).split('\n')[0]}${tryN ? '' : ', again on a new page'}`); if (page) { await page.ctx.close().catch(() => {}); page = null; } }
    }
  }
  if (page) { await page.ctx.close().catch(() => {}); page = null; }
}
// ───────── a contact sheet: the ways side by side ─────────
const sheetWays = ['before', 'after'];
const rows = todo.filter((q) => sheetWays.every((w) => fs.existsSync(path.join(OUT, `${q.name}-${w}${sfx}.png`))));
if (rows.length) {
  const ctx = await browser.newContext(), q = await ctx.newPage();
  const imgs = {}; for (const r of rows) for (const w of sheetWays) imgs[`${r.name}-${w}`] = fs.readFileSync(path.join(OUT, `${r.name}-${w}${sfx}.png`)).toString('base64');
  const url = await q.evaluate(async ([imgs, rows, ways, title]) => {
    const W = 640, H = 360, c = document.createElement('canvas'); c.width = 2 * W + 170 + 12; c.height = 50 + rows.length * (H + 4);
    const g = c.getContext('2d'); g.fillStyle = '#0b0d12'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#e8edf5'; g.font = 'bold 18px sans-serif'; g.fillText(title, 8, 22);
    g.font = '14px sans-serif'; g.fillText('BEFORE (MAIN)', 170, 42); g.fillText('AFTER (ROCK POOL, CRATER DECALS)', 174 + W, 42);
    for (let r = 0; r < rows.length; r++) {
      g.fillStyle = '#e8edf5'; g.font = '13px sans-serif'; const words = rows[r].what.split(' '); let line = '', y = 70 + r * (H + 4);
      for (const w of words) { if (g.measureText(`${line} ${w}`).width > 155) { g.fillText(line, 8, y); y += 16; line = w; } else line = line ? `${line} ${w}` : w; } g.fillText(line, 8, y);
      for (let i = 0; i < ways.length; i++) { const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${imgs[`${rows[r].name}-${ways[i]}`]}`)).blob()); g.drawImage(bm, 170 + i * (W + 4), 50 + r * (H + 4), W, H); }
    }
    return c.toDataURL('image/png').split(',')[1];
  }, [imgs, rows.map((r) => ({ name: r.name, what: r.what })), sheetWays, `Stage 3: the rock pool and crater decals, 1x (${REAL ? 'the real card' : 'SwiftShader'})`]);
  fs.writeFileSync(path.join(OUT, `sheet${sfx}.png`), Buffer.from(url, 'base64'));
  await ctx.close();
}
await browser.close(); srv.close();
