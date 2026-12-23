// Terrain landforms stage 2 (scale and light), photographed and measured (docs/terrain/stage2). Terrain version 3 (?terrain=unified&terrainv=3) at 1x on the HIGH preset, before (?terrainlight=0: stage 1's
// picture) and after, at a low sun.
//   views:    far, flank, valley, ridge (the four of docs/terrain/stage1, round the same peaks, the cameras planned again for the low sun), high (16 km over the range) and orbit (1,800 km up).
//   --shots:  the pictures, a contact sheet a world (rows the views, columns before and after).
//   --frames: the whole frame's ms standing at each view, before and after.
//   --shadows: the shadow maps read back at the flank view (a tool's readback; the game makes none): the longest shadow along the star's way at each level, and the ms of a slice (a row of heights, a row of march).
//   --pan:    60 steps of an eye flying across at the flank view: the share of fixed places on the ground whose shadow changes when a window is made again round the eye (crawl).
//   --resume: the pictures already there are left.
//   node tools/terrain-light-shots.mjs [--shots] [--frames] [--shadows] [--pan] [--world tamsin,earth,mars] [--views far,...] [--out docs/terrain/stage2] [--mats] [--realgpu] [--plan]
// SwiftShader unless --realgpu (tools/browser-launch.mjs). Without --mats the terrain materials are left out (a software card takes many minutes to bake them).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, advance, relief, wetAt, toBody, v3 } from '../src/flight/world3d.js';
import { getSystem } from '../src/space/system.js';
import { data } from '../tests/helpers.mjs';
import { heightSmooth3 } from '../src/flight/terrain3.js';
import { pickSunTime, viewPoses, localFrame, sunBearing, offsetDir, lookFrame } from './mountain-shots-lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'terrain', 'stage2'))), REAL = realGpu(args), MATS = args.includes('--mats') || REAL;
const some = ['--shots', '--frames', '--shadows', '--pan', '--plan'].some((a) => args.includes(a)), [SHOTS, FRAMES, SHADOWS, PAN] = ['--shots', '--frames', '--shadows', '--pan'].map((a) => !some || args.includes(a));
const WORLDS = opt('--world', 'tamsin,earth,mars').split(',');
const VIEWS = ['far', 'flank', 'valley', 'ridge', 'high', 'orbit'], WANT = opt('--views', VIEWS.join(',')).split(',');
const WAYS = { before: '&terrainlight=0', after: '' };
const SUN = Number(opt('--sun', 0.17)); // (sin of the star's height over the peak: about 10 degrees)

// ───────── the plan (Node) ─────────
const stage1 = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'terrain', 'stage1', 'views.json'), 'utf8')).worlds.map((w) => [w.world, w]));
function planWorld(name) {
  const w = stage1[name], sys = w.system.startsWith('real:') ? getSystem(MW1_SEED, w.system, data.space) : null, mt0 = sys ? sys.startMt : 0;
  const sc = systemScene(MW1_SEED, w.system, data.space, mt0); advance(sc, mt0);
  const body = sc.byId[w.body], R = body.R, pole = body.basis[2];
  body.terrainVersion = 3;
  const h = (n) => heightSmooth3(body, n, 40)[0], wet = (n) => !!wetAt(body, n);
  const sunAt = (t) => { advance(sc, t); return toBody(body, v3.norm(v3.mul(body.c, -1))); };
  const n = w.peak.n, s = pickSunTime(n, sunAt, mt0, body.period || 86400, { steps: 960, want: SUN }), sun = sunAt(s.t), fr = localFrame(n, pole), sunB = sunBearing(fr, sun);
  const poses = viewPoses(h, R, { n, h: h(n) }, sunB, { axis: pole, wet });
  const views = {};
  const put = (k, q) => { const d = v3.norm(q.p), low = R + relief(body, d) + 0.002; views[k] = { p: v3.len(q.p) < low ? v3.mul(d, low) : q.p, f: q.f, u: q.u }; };
  for (const k of ['far', 'flank', 'valley', 'ridge']) if (poses[k]) put(k, poses[k]);
  // (the high view: 28 km to the side of the star's way and 16 km up, looking over the range: the shadows lie across the picture)
  { const b = (sunB + 90) % 360, at = offsetDir(n, fr, b, 28, R), p = v3.mul(at, R + Math.max(0, h(n)) + 16); put('high', lookFrame(p, v3.mul(offsetDir(n, fr, (b + 180) % 360, 4, R), R + h(n) * 0.3), at)); }
  { const b = (sunB + 150) % 360, at = offsetDir(n, fr, b, 900, R), p = v3.mul(at, R + 1800); put('orbit', lookFrame(p, v3.mul(n, R), offsetDir(n, fr, 0, 1, R))); }
  return { world: name, system: w.system, body: w.body, R, mt: s.t, sunSin: +s.sin.toFixed(3), sunBearing: +sunB.toFixed(0), peak: w.peak, views };
}
fs.mkdirSync(OUT, { recursive: true });
const planFile = path.join(OUT, 'views.json');
let plans = {};
if (fs.existsSync(planFile)) plans = Object.fromEntries(JSON.parse(fs.readFileSync(planFile, 'utf8')).worlds.map((w) => [w.world, w]));
for (const wn of WORLDS) if (!plans[wn]) { plans[wn] = planWorld(wn); console.log(`plan ${wn}: sun sin ${plans[wn].sunSin}, bearing ${plans[wn].sunBearing}`); }
fs.writeFileSync(planFile, JSON.stringify({ note: 'positions (km from the world\'s middle), f and u in the body\'s own frame; mt is the mission clock (s)', worlds: Object.values(plans) }, null, 1));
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

const placeJs = async ([plan, v]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, s = pl.session, sc = s.scene, body = sc.byId[plan.body], V = W.v3, fc = pl.freeCam, sh = s.ship;
  s.mt0 = plan.mt - s.t; W.advance(sc, plan.mt);
  const wp = (b) => V.add(body.c, W.fromBody(body, b)), wd = (b) => W.fromBody(body, b);
  fc.p = wp(v.p); fc.f = wd(v.f); fc.u = wd(v.u); fc.r = V.norm(V.cross(fc.f, fc.u)); fc.v = [0, 0, 0]; fc.hud = false; fc.note = null; fc.lock = true; fc.attach = 'world'; fc.rel = null; fc.fov = 1.25;
  s.look = null; sh.dock = null; sh.fr = { kind: 'spin', id: body.id }; sh.gear = false; sh.v = [0, 0, 0]; sh.throttle = 0; sh.mode = 'normal'; sh.flash = 0; // (a move leaves the jump's white flash up while the game is held still: it would veil the whole picture)
   sh.p = V.add(v.p, V.mul(v.f, -0.6));
};
const settledJs = () => { const t = (window.__pilot.renderer.stats || {}).terrain; return !!t && t.fresh === 0 && !t.pending && (!t.shade || t.shade.idle); };
const statsJs = () => { const t = (window.__pilot.renderer.stats || {}).terrain; return t ? { ok: t.ok, reason: t.reason, patches: t.patches, alt: t.alt, cover: t.cover, relief: t.relief, shade: t.shade } : null; };
const twoFrames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const gapsJs = (n) => new Promise((ok) => { const out = []; let last = null; const tick = (t) => { if (last != null) out.push(t - last); last = t; if (out.length >= n) ok(out); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
const median = (a) => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };

async function open(way, system, extra = '') {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });
  await ctx.addInitScript((real) => { try { for (const [k, v] of [['uiSize', '1'], ['hudStyle', 'classic'], ['renderScale', '1'], ['filmGrain', '0'], ['colorFringes', '0'], ['darkCorners', '0']]) localStorage.setItem(`space-wanderer.${k}`, v);
    localStorage.setItem('space-wanderer.graphics', JSON.stringify({ tone: 'filmic', bakedLight: true, aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: 'high', dof: true, renderScale: 1 })); } catch { /* fine */ } if (!real) window.__terrainShadowRows = 384; }, REAL);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if ((m.type() === 'error' && !/404/.test(m.text())) || (m.type() === 'warning' && /terrain|shader/i.test(m.text()) && !/GL Driver/.test(m.text()))) console.log(`console ${m.type()}:`, m.text().slice(0, 600)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&hudshot=1&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gputrack=1&gpureal=1&system=${encodeURIComponent(system)}&terrain=unified&terrainv=3&nearcloud=0&cloud3d=0&cloudlayers=low&cloudshadow=0${MATS ? '' : '&terrainmat=0'}${WAYS[way]}${extra}`);
  await p.waitForFunction((x) => window.__pilot && window.__pilot.session && window.__pilot.session.systemId === x && window.__pilot.session.scene, system, { timeout: 180000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => { const pl = window.__pilot; pl.devOcean({ mode: 'ground' }); if (!pl.freeCam) pl.enterFreeCam(); });
  return { ctx, p };
}
const settle = async (p, label) => {
  if (args.includes('--verbose')) { const t = setInterval(async () => { try { console.log(`  ${label}`, JSON.stringify(await p.evaluate(statsJs))); } catch { /* gone */ } }, 60000); try { await settle0(p, label); } finally { clearInterval(t); } } else await settle0(p, label);
};
const settle0 = async (p, label) => {
  await p.evaluate(twoFrames);
  try { await p.waitForFunction(settledJs, null, { timeout: REAL ? 60000 : 600000, polling: 200 }); } catch { console.log(`  ${label}: not settled`, JSON.stringify(await p.evaluate(statsJs))); }
  await p.evaluate(twoFrames);
};
const file = path.join(OUT, `check${REAL ? '-realgpu' : ''}.json`);
const result = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
Object.assign(result, { card: REAL ? 'the real card' : 'SwiftShader', viewport: '640x360, render scale 1', materials: MATS });
const save = () => fs.writeFileSync(file, JSON.stringify(result, null, 1));
const keep = (key, row) => { const list = (result[key] ??= []), same = (a) => ['world', 'view', 'way', 'level'].every((k) => a[k] === row[k]); const i = list.findIndex(same); if (i >= 0) list[i] = row; else list.push(row); console.log(JSON.stringify(row)); save(); };

for (const wn of WORLDS) {
  const plan = plans[wn], views = VIEWS.filter((v) => WANT.includes(v) && plan.views[v]);
  for (const way of Object.keys(WAYS)) {
    if (!SHOTS && !FRAMES) break;
    const { ctx, p } = await open(way, plan.system);
    for (const view of views) {
      const t0 = Date.now();
      if (args.includes('--resume') && fs.existsSync(path.join(OUT, wn, `${view}-${way}.png`)) && (!FRAMES || (result.frames || []).some((r) => r.world === wn && r.view === view && r.way === way))) continue;
      await p.evaluate(placeJs, [plan, plan.views[view]]);
      // (stage 1's picture from orbit is the world's ball alone: the terrain is not drawn there, so there is nothing of it to wait for)
      const wait = async () => { if (way === 'before' && view === 'orbit') for (let k = 0; k < 4; k++) await p.evaluate(twoFrames); else await settle(p, `${wn} ${view} ${way}`); };
      await wait(); await p.waitForTimeout(800); await wait();
      if (SHOTS) {
        const dir = path.join(OUT, wn); fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, `${view}-${way}.png`), await p.screenshot({ timeout: 240000 }));
        console.log(`${wn} ${view} ${way}: ${((Date.now() - t0) / 1000).toFixed(0)} s ${JSON.stringify(await p.evaluate(statsJs))}`);
      }
      if (FRAMES) {
        const gaps = await p.evaluate(gapsJs, REAL ? 120 : 9), t = await p.evaluate(statsJs);
        keep('frames', { world: wn, view, way, medianMs: +median(gaps).toFixed(1), patches: t && t.patches });
      }
    }
    await ctx.close();
  }
  if (SHADOWS) {
    const { ctx, p } = await open('after', plan.system);
    await p.evaluate(placeJs, [plan, plan.views.flank]); await settle(p, `${wn} shadows`);
    const out = await p.evaluate(async () => {
      const G = (await import('/src/flight/gpu-terrain-draw.js')).gpuTerrain(), S = G.shadow, gl = G.gl, { NW, LEVELS, HEIGHT_ROWS, MARCH_ROWS } = await import('/src/flight/gpu-terrain-shadow.js');
      const W = await import('/src/flight/world3d.js'), pl = window.__pilot, sc = pl.session.scene, body = sc.byId[pl.session.ship.fr.id], V = W.v3;
      const sun = W.toBody(body, V.norm(V.mul(body.c, -1)));
      const rows = [], fb = gl.createFramebuffer(), px = new Float32Array(NW * NW * 4), one = new Float32Array(4);
      const finish = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, S.sFbo); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, one); gl.bindFramebuffer(gl.FRAMEBUFFER, null); };
      for (let lv = 0; lv < LEVELS; lv++) {
        const L = S.state[lv];
        if (!L.sWin || !L.on) continue;
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, S.shad, 0, lv);
        gl.readPixels(0, 0, NW, NW, gl.RGBA, gl.FLOAT, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        // (the star's way over the window's grid, from a step toward it at the window's middle)
        const { faceDir, dirToFace } = await import('/src/flight/cubesphere.js');
        const w = L.sWin, mid = faceDir(w.f, -1 + (w.i0 + NW / 2) * w.du, -1 + (w.j0 + NW / 2) * w.du);
        const tg = V.norm(V.sub(sun, V.mul(mid, V.dot(sun, mid)))), a = dirToFace(V.norm(V.add(mid, V.mul(tg, 1e-4)))), b = dirToFace(mid);
        let si = a.u - b.u, sj = a.v - b.v; const sl = Math.hypot(si, sj); si /= sl; sj /= sl;
        const dark = (i, j) => { const k = (j * NW + i) * 4; return px[k + 2] < px[k] - px[k + 1]; };
        let longest = 0, shaded = 0;
        for (let j = 0; j < NW; j++) for (let i = 0; i < NW; i++) {
          if (!dark(i, j)) continue;
          shaded++;
          let n = 1;
          for (; n < NW; n++) { const x = Math.round(i + si * n), y = Math.round(j + sj * n); if (x < 0 || y < 0 || x >= NW || y >= NW || !dark(x, y)) break; }
          longest = Math.max(longest, n);
        }
        // (a slice's cost: the level's heights and march made again whole, the card waited on)
        const step = (what, n) => { S.job = { lv, what, row: 0, win: w, sun: [sun[0], sun[1], sun[2]] }; finish(); const t0 = performance.now(); while (S.job) S.step({ eye: mid, sun, altM: 1e4, rowsAt: n }); finish(); return (performance.now() - t0) / (NW / n); };
        const heightMs = step('height', HEIGHT_ROWS), marchMs = step('march', MARCH_ROWS);
        rows.push({ level: lv, spacingM: +S.steps[lv].sM.toFixed(0), longestKm: +(longest * S.steps[lv].sM / 1000).toFixed(2), shadedShare: +(shaded / (NW * NW)).toFixed(3), heightSliceMs: +heightMs.toFixed(1), marchSliceMs: +marchMs.toFixed(1), heightRows: HEIGHT_ROWS, marchRows: MARCH_ROWS });
      }
      return rows;
    });
    for (const r of out) keep('shadows', { world: wn, ...r });
    await ctx.close();
  }
  if (PAN) {
    // (60 steps of an eye flying across: the shadow of fixed places on the ground, read back after each, level by level. A crawl is a place whose shadow changes while the star stands still.)
    const { ctx, p } = await open('after', plan.system);
    await p.evaluate(placeJs, [plan, plan.views.flank]); await settle(p, `${wn} pan`);
    const out = await p.evaluate(async () => {
      const G = (await import('/src/flight/gpu-terrain-draw.js')).gpuTerrain(), S = G.shadow, gl = G.gl, { NW, activeLevels } = await import('/src/flight/gpu-terrain-shadow.js');
      const { faceDir } = await import('/src/flight/cubesphere.js');
      const W = await import('/src/flight/world3d.js'), pl = window.__pilot, sc = pl.session.scene, body = sc.byId[pl.session.ship.fr.id], V = W.v3;
      const sun = W.toBody(body, V.norm(V.mul(body.c, -1))), fb = gl.createFramebuffer(), px = new Float32Array(NW * NW * 4);
      const read = (lv) => { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, S.shad, 0, lv); gl.readPixels(0, 0, NW, NW, gl.RGBA, gl.FLOAT, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return { w: S.state[lv].sWin, d: px.slice() }; };
      const vis = (d, k) => { const t = Math.max(0, Math.min(1, (d[k + 2] - d[k] + 1.5 * d[k + 1]) / (2 * d[k + 1]))); return t * t * (3 - 2 * t); };
      const alt = 2000, levels = activeLevels(alt), w0 = S.state[levels[0]].sWin, rows = levels.map((level) => ({ level, windows: 1, compared: 0, changed: 0, worstStepShare: 0 }));
      const settleAt = (eye) => { for (let n = 0; n < 40; n++) if (S.step({ eye, sun, altM: alt, rowsAt: NW }).idle) return; };
      const eyeAt = (k) => faceDir(w0.f, -1 + (w0.i0 + NW / 2 + k * 2) * w0.du, -1 + (w0.j0 + NW / 2 + k) * w0.du); // (two of the finest points a frame: about 30 m, 2 km in all)
      settleAt(eyeAt(0));
      let last = levels.map(read);
      for (let step = 1; step <= 60; step++) {
        settleAt(eyeAt(step));
        levels.forEach((lv, n) => {
          const L = S.state[lv], a = last[n];
          if (L.sWin === a.w) return;
          const now = read(lv), r = rows[n], di = now.w.i0 - a.w.i0, dj = now.w.j0 - a.w.j0;
          let c = 0, m = 0;
          if (now.w.f === a.w.f) for (let j = Math.max(0, -dj); j < NW - Math.max(0, dj); j++) for (let i = Math.max(0, -di); i < NW - Math.max(0, di); i++) {
            const k = (j * NW + i) * 4, o = ((j + dj) * NW + i + di) * 4;
            c++; if (Math.abs(vis(now.d, k) - vis(a.d, o)) > 0.1) m++;
          }
          r.windows++; r.compared += c; r.changed += m; r.worstStepShare = Math.max(r.worstStepShare, m / Math.max(1, c)); last[n] = now;
        });
      }
      return rows.map((r) => ({ ...r, share: +(r.changed / Math.max(1, r.compared)).toFixed(5), worstStepShare: +r.worstStepShare.toFixed(5) }));
    });
    for (const r of out) keep('pan', { world: wn, frames: 60, ...r });
    await ctx.close();
  }
}

// ───────── a contact sheet a world ─────────
if (SHOTS) for (const wn of WORLDS) {
  const have = VIEWS.filter((v) => Object.keys(WAYS).every((w) => fs.existsSync(path.join(OUT, wn, `${v}-${w}.png`))));
  if (!have.length) continue;
  const ctx = await browser.newContext(), q = await ctx.newPage();
  const imgs = {}; for (const v of have) for (const w of Object.keys(WAYS)) imgs[`${v}-${w}`] = fs.readFileSync(path.join(OUT, wn, `${v}-${w}.png`)).toString('base64');
  const url = await q.evaluate(async ([imgs, have, ways, title]) => {
    const W = 640, H = 360, c = document.createElement('canvas'); c.width = 2 * W + 100 + 12; c.height = 50 + have.length * (H + 4);
    const g = c.getContext('2d'); g.fillStyle = '#0b0d12'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#e8edf5'; g.font = 'bold 18px sans-serif'; g.fillText(title, 8, 22);
    g.font = '14px sans-serif'; g.fillText('BEFORE (STAGE 1)', 100, 42); g.fillText('AFTER (SCALE AND LIGHT)', 104 + W, 42);
    for (let r = 0; r < have.length; r++) { g.fillStyle = '#e8edf5'; g.fillText(have[r].toUpperCase(), 8, 70 + r * (H + 4)); for (let i = 0; i < ways.length; i++) { const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${imgs[`${have[r]}-${ways[i]}`]}`)).blob()); g.drawImage(bm, 100 + i * (W + 4), 50 + r * (H + 4), W, H); } }
    return c.toDataURL('image/png').split(',')[1];
  }, [imgs, have, Object.keys(WAYS), `${wn.toUpperCase()}, terrain version 3, star ${Math.round(Math.asin(plans[wn].sunSin) * 57.3)} degrees up, 1x`]);
  fs.writeFileSync(path.join(OUT, `sheet-${wn}.png`), Buffer.from(url, 'base64'));
  await ctx.close();
}
await browser.close(); srv.close();
