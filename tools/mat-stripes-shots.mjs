// The ground materials' ruled stripes on authored worlds (terrain versions 1 to 3), photographed: sand's and snow's tiles blown up by the materials' coarser scales came back as evenly spaced
// stripes 10 m to kilometers apart (gpu-terrain-materials.js MAT_RULED, docs/terrain/planet/README.md "Fixed"; versions 1 to 3: docs/terrain/mat-stripes/README.md). Before (?matruled=0: every scale,
// as it was) and after (the default), the same cameras, at 1x on the HIGH preset, with the 13 materials baked (without them there is nothing to see).
//   node tools/mat-stripes-shots.mjs [--views name,...] [--ways before,after] [--out docs/terrain/mat-stripes] [--realgpu] [--resume] [--sheet] [--matrows N]
// SwiftShader unless --realgpu (tools/browser-launch.mjs); its frame times are a software card's.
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
import { heightSmooth3 } from '../src/flight/terrain3.js';
import { setDefaultVersion } from '../src/flight/terrain-version.js';
import { pickSunTime, lookFrame } from './mountain-shots-lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'terrain', 'mat-stripes'))), REAL = realGpu(args);
const WAYS = { before: '&matruled=0', after: '' }, EXTRA = { nomat: '&terrainmat=0' }, WANTWAYS = opt('--ways', 'before,after').split(','); // (nomat: no materials at all, to tell the ground's own forms from the materials')
// name, system, body, terrain version, latitude and longitude (degrees), camera distance and height (m), the sun's height (sin), what the material is
const V = (name, system, body, tv, lat, lon, dist, up, sun, what) => ({ name, system, body, tv, lat, lon, dist, up, sun, what });
const VIEWS = [
  V('earth-sahara-v3', 'real:sol', 'earth', 3, 26.5, 25.0, 12000, 1500, 0.3, 'Earth, the Great Sand Sea (sand), version 3'),
  V('earth-sahara-v1', 'real:sol', 'earth', 1, 26.5, 25.0, 12000, 1500, 0.3, 'Earth, the Great Sand Sea (sand), version 1'),
  V('earth-rubalkhali-v3', 'real:sol', 'earth', 3, 20.0, 50.0, 12000, 1500, 0.3, 'Earth, the Rub\' al Khali (sand), version 3'),
  V('earth-antarctica-v3', 'real:sol', 'earth', 3, -80.0, 30.0, 22000, 3500, 0.3, 'Earth, the Antarctic plateau (snow), version 3'),
  V('earth-antarctica-v1', 'real:sol', 'earth', 1, -80.0, 30.0, 22000, 3500, 0.3, 'Earth, the Antarctic plateau (snow), version 1'),
  V('earth-himalaya-v3', 'real:sol', 'earth', 3, 28.0, 86.9, 22000, 3500, 0.35, 'Earth, the Himalaya (snow), version 3'),
  V('mars-northcap-v3', 'real:sol', 'mars', 3, 86.0, 0.0, 22000, 3500, 0.3, 'Mars, the north polar cap (snow), version 3'),
  V('mars-northcap-v1', 'real:sol', 'mars', 1, 86.0, 0.0, 22000, 3500, 0.3, 'Mars, the north polar cap (snow), version 1'),
  V('mars-olympia-v3', 'real:sol', 'mars', 3, 81.0, 180.0, 12000, 1500, 0.3, 'Mars, Olympia Undae by the cap, version 3'),
  V('titan-pole-v3', 'real:sol', 'titan', 3, -78.0, 90.0, 22000, 3500, 0.35, 'Titan, the south polar land (snow), version 3'),
  V('europa-v3', 'real:sol', 'europa', 3, 20.0, 0.0, 22000, 3500, 0.35, 'Europa (ice and snow), version 3'),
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
  const n = dirAtBody(body, q.lat * D, q.lon * D);
  const sunAt = (t) => { advance(sc, t); return toBody(body, v3.norm(v3.mul(body.c, -1))); };
  const s = pickSunTime(n, sunAt, mt0, body.period || 86400, { steps: 960, want: q.sun }), sun = sunAt(s.t);
  // (look across the light: from the side the sun is about 70 degrees off the line of sight; planet-shots.mjs)
  const t1 = norm(v3.cross(n, Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), t2 = v3.cross(n, t1), sh = norm(v3.sub(sun, v3.mul(n, v3.dot(sun, n))));
  let way = t1, bestS = -1e9;
  for (let k = 0; k < 16; k++) { const a = k * 22.5 * D, o = norm(v3.add(v3.mul(t1, Math.cos(a)), v3.mul(t2, Math.sin(a)))), ang = Math.acos(Math.max(-1, Math.min(1, v3.dot(v3.mul(o, -1), sh)))) / D, sc2 = -Math.abs(ang - 70); if (sc2 > bestS) { bestS = sc2; way = o; } }
  const c = norm(v3.add(v3.mul(n, Rm), v3.mul(way, q.dist)));
  const ground = Math.max(relief(body, c), q.tv >= 3 ? heightSmooth3(body, c, Math.max(20, q.dist / 400))[0] : -1e9), p = v3.mul(c, R + ground + q.up / 1000), aim = v3.mul(n, R + relief(body, n));
  const look = lookFrame(p, aim, n);
  return { name: q.name, what: q.what, system: q.system, body: q.body, tv: q.tv, mt: s.t, sunSin: +s.sin.toFixed(3), p: look.p, f: look.f, u: look.u };
}
fs.mkdirSync(OUT, { recursive: true });
const planFile = path.join(OUT, 'views.json');
let plans = {};
if (fs.existsSync(planFile) && !args.includes('--plan')) plans = Object.fromEntries(JSON.parse(fs.readFileSync(planFile, 'utf8')).views.map((w) => [w.name, w]));
const wantV = opt('--views', '').split(',').filter(Boolean), todo = VIEWS.filter((q) => !wantV.length || wantV.includes(q.name));
for (const q of todo) if (!plans[q.name]) { const v = planView(q); plans[q.name] = v; console.log(`plan ${q.name}: sun sin ${v.sunSin}`); }
fs.writeFileSync(planFile, JSON.stringify({ note: 'positions (km from the world\'s middle), f and u in the body\'s own frame; mt is the mission clock (s); before: ?matruled=0, after: the default', views: Object.values(plans) }, null, 1));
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
const settledJs = (mats) => { const t = (window.__pilot.renderer.stats || {}).terrain; return !!t && t.fresh === 0 && !t.pending && (!t.shade || t.shade.idle) && (!mats || (t.materials || 0) >= 13); };
const statsJs = () => { const t = (window.__pilot.renderer.stats || {}).terrain; return t ? { ok: t.ok, reason: t.reason, patches: t.patches, shade: t.shade && t.shade.idle, materials: t.materials } : null; };
const twoFrames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const gapsJs = (n) => new Promise((ok) => { const out = []; let last = null; const tick = (t) => { if (last != null) out.push(t - last); last = t; if (out.length >= n) ok(out); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
const median = (a) => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
async function open(way, system, tv) {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });
  await ctx.addInitScript((real) => { try { for (const [k, v] of [['uiSize', '1'], ['hudStyle', 'classic'], ['renderScale', '1'], ['filmGrain', '0'], ['colorFringes', '0'], ['darkCorners', '0']]) localStorage.setItem(`space-wanderer.${k}`, v);
    localStorage.setItem('space-wanderer.graphics', JSON.stringify({ tone: 'filmic', bakedLight: true, aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: 'high', dof: false, renderScale: 1 })); } catch { /* fine */ } if (!real) window.__terrainShadowSlow = true; }, REAL);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if ((m.type() === 'error' && !/404/.test(m.text())) || (m.type() === 'warning' && /terrain|shader/i.test(m.text()) && !/GL Driver/.test(m.text()))) console.log(`console ${m.type()}:`, m.text().slice(0, 600)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&hudshot=1&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gputrack=1&gpureal=1&system=${encodeURIComponent(system)}&terrain=unified&terrainv=${tv}&nearcloud=0&cloud3d=0&cloudlayers=low&cloudshadow=0${REAL ? '' : `&matrows=${opt('--matrows', '512')}`}${WAYS[way] ?? EXTRA[way]}`);
  await p.waitForFunction((x) => window.__pilot && window.__pilot.session && window.__pilot.session.systemId === x && window.__pilot.session.scene, system, { timeout: 180000 });
  await p.waitForTimeout(1500);
  await p.waitForFunction(() => !(window.__pilot.continuum && window.__pilot.continuum.state && window.__pilot.continuum.state.jump), null, { timeout: 240000 }).catch(() => {});
  await p.evaluate(() => { const pl = window.__pilot; pl.devOcean({ mode: 'ground' }); if (!pl.freeCam) pl.enterFreeCam(); if (pl.showOrbits) pl.command('orbits'); });
  return { ctx, p };
}
const settle = async (p, label, way) => {
  await p.evaluate(twoFrames);
  try { await p.waitForFunction(settledJs, way !== 'nomat', { timeout: REAL ? 60000 : 900000, polling: 250 }); } catch { console.log(`  ${label}: not settled`, JSON.stringify(await p.evaluate(statsJs))); }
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
        await settle(p, `${v.name} ${way}`, way);
        await p.waitForTimeout(REAL ? 800 : 3000); await settle(p, `${v.name} ${way}`, way);
        fs.writeFileSync(path.join(OUT, `${v.name}-${way}${sfx}.png`), await p.screenshot({ timeout: 240000 }));
        const gaps = await p.evaluate(gapsJs, REAL ? 120 : 3), st = await p.evaluate(statsJs);
        keep({ view: v.name, way, medianMs: +median(gaps).toFixed(1), patches: st && st.patches, materials: st && st.materials });
        console.log(`${v.name} ${way}: ${((Date.now() - t0) / 1000).toFixed(0)} s ${median(gaps).toFixed(0)} ms ${JSON.stringify(st)}`);
        break;
      } catch (e) { console.log(`${v.name} ${way}: ${String(e.message || e).split('\n')[0]}${tryN ? '' : ', again on a new page'}`); if (page) { await page.ctx.close().catch(() => {}); page = null; } }
    }
  }
  if (page) { await page.ctx.close().catch(() => {}); page = null; }
}
// ───────── a contact sheet: before and after side by side ─────────
const rows = todo.filter((q) => Object.keys(WAYS).every((w) => fs.existsSync(path.join(OUT, `${q.name}-${w}${sfx}.png`))));
if (rows.length) {
  const ctx = await browser.newContext(), q = await ctx.newPage();
  const imgs = {}; for (const r of rows) for (const w of Object.keys(WAYS)) imgs[`${r.name}-${w}`] = fs.readFileSync(path.join(OUT, `${r.name}-${w}${sfx}.png`)).toString('base64');
  const url = await q.evaluate(async ([imgs, rows, ways, title]) => {
    const W = 640, H = 360, c = document.createElement('canvas'); c.width = 2 * W + 170 + 12; c.height = 50 + rows.length * (H + 4);
    const g = c.getContext('2d'); g.fillStyle = '#0b0d12'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#e8edf5'; g.font = 'bold 18px sans-serif'; g.fillText(title, 8, 22);
    g.font = '14px sans-serif'; g.fillText('BEFORE (EVERY SCALE)', 170, 42); g.fillText('AFTER (RULED TILES BROKEN AT COARSE SCALES)', 174 + W, 42);
    for (let r = 0; r < rows.length; r++) {
      g.fillStyle = '#e8edf5'; g.font = '13px sans-serif'; const words = rows[r].what.split(' '); let line = '', y = 70 + r * (H + 4);
      for (const w of words) { if (g.measureText(`${line} ${w}`).width > 155) { g.fillText(line, 8, y); y += 16; line = w; } else line = line ? `${line} ${w}` : w; } g.fillText(line, 8, y);
      for (let i = 0; i < ways.length; i++) { const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${imgs[`${rows[r].name}-${ways[i]}`]}`)).blob()); g.drawImage(bm, 170 + i * (W + 4), 50 + r * (H + 4), W, H); }
    }
    return c.toDataURL('image/png').split(',')[1];
  }, [imgs, rows.map((r) => ({ name: r.name, what: r.what })), Object.keys(WAYS), `The ground materials' ruled tiles on versions 1 to 3, 1x (${REAL ? 'the real card' : 'SwiftShader'})`]);
  fs.writeFileSync(path.join(OUT, `sheet${sfx}.png`), Buffer.from(url, 'base64'));
  await ctx.close();
}
await browser.close(); srv.close();
