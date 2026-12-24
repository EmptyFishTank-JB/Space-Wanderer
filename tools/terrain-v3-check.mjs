// Terrain version 3 in the running game, two measurements (docs/terrain/stage1/README.md), at the cameras of docs/terrain/stage1/views.json (tools/mountain-shots.mjs --stage1 --plan):
//   frames: the whole frame's ms (the gap between animation frames, the card's drawing included) standing at each view, version 1 (the default path) against version 3; and the unified surface's
//           own stats (patches).
//   pops:   a descent toward the ridge view's target from 6 km out to the view itself, the camera's way to go shrinking by a fixed share a step; each step's picture differenced with the one before
//           (mean |difference| of the grey levels). A pop is a step that stands out of its neighbors: reported as the largest ratio of a step's difference to the median of the seven round it.
// The film grain, fringes and dark corners are off and the materials left out (&terrainmat=0): the pictures differ only by what moved.
//   cold:   a jump from the far view to the valley view (new ground, nothing made): every frame's gap and new height passes until nothing waits, with the cap a frame (gpu-terrain.js
//           FRESH_PER_FRAME) and without it (window.__terrainCap): the worst frame and how many frames the ground takes to arrive.
//   node tools/terrain-v3-check.mjs [--frames] [--pops] [--cold] [--world tamsin,mars,earth] [--ways v1,v2,v3] [--steps 90] [--realgpu] [--out docs/terrain/stage1]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'terrain', 'stage1'))), REAL = realGpu(args), STEPS = Number(opt('--steps', 90));
const some = ['--frames', '--pops', '--cold'].some((a) => args.includes(a)), [FRAMES, POPS, COLD] = ['--frames', '--pops', '--cold'].map((a) => !some || args.includes(a));
const WORLDS = opt('--world', 'tamsin,mars,earth').split(',');
const WAYS = { v1: 'terrainv=1', v2: 'terrain=unified&terrainv=2&terrainmat=0', v3: 'terrain=unified&terrainv=3&terrainmat=0' };
const ways = opt('--ways', 'v1,v2,v3').split(',');
const plans = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'terrain', 'stage1', 'views.json'), 'utf8')).worlds.map((w) => [w.world, w]));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); }
    // (a software card's frames take seconds: the game's watchdogs, which would drop the card for the processor, are held off; on a real card they stand, and a step not drawn is reported)
    if (!REAL && u === '/src/render/gpu/context.js') buf = Buffer.from(String(buf).replace('FRAME_STALL_MS = 1500', 'FRAME_STALL_MS = 1e9').replace('WARM_LIMIT_MS = 150000, STEP_LIMIT_MS = 45000, BUDGET_MS = 60000', 'WARM_LIMIT_MS = 1e9, STEP_LIMIT_MS = 1e9, BUDGET_MS = 1e9'));
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));

/** The free camera at a pose (body frame, km) at the plan's mission time: mountain-shots.mjs's own placing. */
const placeJs = async ([plan, v]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, s = pl.session, sc = s.scene, body = sc.byId[plan.body], V = W.v3, fc = pl.freeCam, sh = s.ship;
  s.mt0 = plan.mt - s.t; W.advance(sc, plan.mt);
  const wp = (b) => V.add(body.c, W.fromBody(body, b)), wd = (b) => W.fromBody(body, b);
  fc.p = wp(v.p); fc.f = wd(v.f); fc.u = wd(v.u); fc.r = V.norm(V.cross(fc.f, fc.u)); fc.v = [0, 0, 0]; fc.hud = false; fc.note = null; fc.lock = true; fc.attach = 'world'; fc.rel = null; fc.fov = 1.25;
  s.look = null; sh.dock = null; sh.fr = { kind: 'spin', id: body.id }; sh.gear = false; sh.v = [0, 0, 0]; sh.throttle = 0; sh.mode = 'normal'; sh.flash = 0; sh.p = V.add(v.p, V.mul(v.f, -0.6));
};
const settledJs = () => { const s = window.__pilot.renderer.stats || {}, t = s.terrain; return !t || (t.fresh === 0 && !t.pending && (!t.shade || t.shade.idle)); };
const coldJs = () => new Promise((ok) => { // (from the next frame on, until three in a row made nothing and nothing waits)
  const out = []; let last = performance.now(), quiet = 0;
  const tick = (t) => { const s = (window.__pilot.renderer.stats || {}).terrain; if (s) { out.push([t - last, s.fresh]); quiet = s.fresh === 0 && !s.pending ? quiet + 1 : 0; } last = t; if (quiet >= 3 || out.length > 600) ok(out); else requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
});
const statsJs = () => { const t = (window.__pilot.renderer.stats || {}).terrain; return t ? { patches: t.patches, tau: t.tau, ok: t.ok } : null; };
const twoFrames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const gapsJs = (n) => new Promise((ok) => { const out = []; let last = null; const tick = (t) => { if (last != null) out.push(t - last); last = t; if (out.length >= n) ok(out); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
const median = (a) => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };

async function open(way, system) {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });
  await ctx.addInitScript(() => { try { for (const [k, v] of [['uiSize', '1'], ['hudStyle', 'classic'], ['renderScale', '1'], ['filmGrain', '0'], ['colorFringes', '0'], ['darkCorners', '0']]) localStorage.setItem(`space-wanderer.${k}`, v);
    localStorage.setItem('space-wanderer.graphics', JSON.stringify({ aa: 'off', bloom: 1, fog: 'faces', shafts: false, ao: false, shadows: true, detail: 'high', clouds3d: 'sheet', dof: false, renderScale: 1 })); } catch { /* fine */ } });
  await ctx.addInitScript(() => { // (the JS side of each frame: every animation-frame callback timed, less the calls that wait for the card: golden-run.mjs's way)
    window.__wait = 0; window.__js = [];
    const wrap = (proto, name) => { const f = proto && proto[name]; if (!f) return; proto[name] = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { window.__wait += performance.now() - t; } }; };
    wrap(CanvasRenderingContext2D.prototype, 'drawImage'); wrap(CanvasRenderingContext2D.prototype, 'getImageData');
    for (const n of ['readPixels', 'finish', 'getError', 'getSyncParameter', 'clientWaitSync']) wrap(WebGL2RenderingContext.prototype, n);
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => raf((t) => { const t0 = performance.now(), w0 = window.__wait; try { cb(t); } finally { if (String(cb).length) window.__js.push(Math.max(0, performance.now() - t0 - (window.__wait - w0))); if (window.__js.length > 5000) window.__js.splice(0, 2500); } });
  });
  if (!REAL) await ctx.addInitScript(() => { window.__terrainShadowRows = 384; }); // (a software card: the shadow maps a level a frame, or a step takes minutes to settle)
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&hudshot=1&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gputrack=1&gpureal=1&system=${encodeURIComponent(system)}&${WAYS[way]}&nearcloud=0&cloud3d=0&cloudlayers=low&cloudshadow=0`);
  await p.waitForFunction((x) => window.__pilot && window.__pilot.session && window.__pilot.session.systemId === x && window.__pilot.session.scene, system, { timeout: 180000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => { const pl = window.__pilot; pl.devOcean({ mode: 'ground' }); if (!pl.freeCam) pl.enterFreeCam(); });
  return { ctx, p };
}
const settle = async (p) => { await p.evaluate(twoFrames); await p.waitForFunction(settledJs, null, { timeout: 600000, polling: 200 }); await p.evaluate(twoFrames); };

const result = { card: REAL ? 'the real card' : 'SwiftShader', viewport: '640x360', frames: [], pops: [], cold: [] };
const file = path.join(OUT, `check${REAL ? '-realgpu' : ''}.json`);
const save = () => fs.writeFileSync(file, JSON.stringify(result, null, 1));
for (const wn of WORLDS) for (const way of ways) {
  const plan = plans[wn], { ctx, p } = await open(way, plan.system);
  if (FRAMES) for (const [view, v] of Object.entries(plan.views)) {
    await p.evaluate(placeJs, [plan, v]); await settle(p); await p.waitForTimeout(1500);
    await p.evaluate(() => { window.__js = []; });
    const gaps = await p.evaluate(gapsJs, REAL ? 60 : 7), js = await p.evaluate(() => window.__js.filter((x) => x > 0.5)), row = { world: wn, view, way, medianMs: +median(gaps).toFixed(1), jsMs: js.length ? +median(js).toFixed(1) : 0, ...(await p.evaluate(statsJs)) };
    result.frames.push(row); console.log(JSON.stringify(row)); save();
  }
  if (COLD && way !== 'v1') for (const cap of way === 'v3' ? [0, 1e9] : [0]) {
    await p.evaluate((c) => { window.__terrainCap = c || undefined; }, cap);
    await p.evaluate(placeJs, [plan, plan.views.far]); await settle(p);
    // (another world's worth of ground: the tables dropped, so every patch of the new view is new)
    // (dropped, moved and timed in one go, so no frame slips in between)
    const f = await p.evaluate(`(async () => { const G = (await import('/src/flight/gpu-terrain-draw.js')).gpuTerrain(); G.slots.clear(); G.owner.fill(null); await (${placeJs})(${JSON.stringify([plan, plan.views.valley])}); return (${coldJs})(); })()`), row = { world: wn, way, cap: way === 'v3' ? (cap ? 'none' : 32) : '-', frames: f.filter((x) => x[1] > 0).length, patchesMade: f.reduce((a, x) => a + x[1], 0), mostInAFrame: Math.max(...f.map((x) => x[1])), worstFrameMs: +Math.max(...f.map((x) => x[0])).toFixed(0), totalS: +(f.reduce((a, x) => a + x[0], 0) / 1000).toFixed(1) };
    result.cold.push(row); console.log(JSON.stringify(row)); save();
  }
  if (POPS && way !== 'v1') {
    // (all in the game's own window: a second window over it, on a real card, leaves it covered and undrawn, and the screenshots stale)
    const v = plan.views.ridge, far = 6, diffs = [], info = [], log = [];
    const note = (m) => { if ((m.type() === 'error' && !/404/.test(m.text())) || (m.type() === 'warning' && !/GL Driver/.test(m.text()))) log.push({ step: info.length, text: m.text().slice(0, 200) }); };
    p.on('console', note);
    await p.bringToFront();
    let prev = null, prevShot = null;
    for (let k = 0; k < STEPS; k++) {
      const left = far * (0.01 / far) ** (k / (STEPS - 1)) - 0.01, pose = { p: v.p.map((x, i) => x - v.f[i] * left + v.u[i] * left * 0.25), f: v.f, u: v.u }; // (6 km back and up, to the view: the way to go shrinking by a share a step)
      await p.evaluate(placeJs, [plan, pose]); await settle(p); await p.evaluate(twoFrames);
      const shot = (await p.screenshot({ timeout: 240000 })).toString('base64');
      const at = await p.evaluate(async () => {
        const G = (await import('/src/flight/gpu-terrain-draw.js')).gpuTerrain(), t = (window.__pilot.renderer.stats || {}).terrain, s = window.__pilot.session;
        return { frames: G ? G.totals.frames : -1, drawn: !!t, patches: t && t.patches, fresh: t && t.fresh, pending: t && t.pending, layers: t && t.layers, shade: t && t.shade && { idle: t.shade.idle, on: t.shade.on }, flash: s.ship.flash || 0, lost: !!(G && G.dev.lost), error: G && G.error, hidden: document.hidden };
      });
      const d = await p.evaluate(async ([a, b]) => {
        const px = async (s) => { const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob()), c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext('2d'); g.drawImage(bm, 0, 0); return g.getImageData(0, 0, bm.width, bm.height).data; };
        const y = await px(b), x = a ? await px(a) : null; let s = 0, m = 0, n = 0;
        for (let i = 0; i < y.length; i += 4) { m += (y[i] + y[i + 1] + y[i + 2]) / 3; if (x) { const e = Math.abs((x[i] + x[i + 1] + x[i + 2]) - (y[i] + y[i + 1] + y[i + 2])) / 3; s += e; if (e > 24) n++; } }
        return { diff: s / (y.length / 4), mean: m / (y.length / 4), changed: n / (y.length / 4) };
      }, [prev, shot]);
      const row = { step: k, leftKm: +left.toFixed(4), mean: +d.mean.toFixed(1), changed: +d.changed.toFixed(3), ...at, stale: !!info.length && at.frames === info[info.length - 1].frames };
      if (prev) diffs.push(d.diff);
      // (a step that changes much, or a frame that did not move on: its two pictures are kept, so it can be seen)
      if (prev && (d.diff > 8 || d.changed > 0.25)) {
        const dir = path.join(OUT, 'pops'); fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, `${wn}-${way}-${k - 1}.png`), Buffer.from(prevShot, 'base64')); fs.writeFileSync(path.join(dir, `${wn}-${way}-${k}.png`), Buffer.from(shot, 'base64'));
        console.log(`  ${wn} ${way} step ${k}: diff ${d.diff.toFixed(1)} ${JSON.stringify(info[info.length - 1])} -> ${JSON.stringify(row)}`);
      }
      info.push(row);
      prev = prevShot = shot;
      if (k % 30 === 0) console.log(`  ${wn} ${way} pops step ${k} ${JSON.stringify(row)}`);
    }
    p.off('console', note);
    const spikes = diffs.map((d, i) => d / Math.max(0.05, median(diffs.slice(Math.max(0, i - 3), i + 4)))), worstAt = spikes.indexOf(Math.max(...spikes)) + 1;
    const row = { world: wn, way, steps: diffs.length, medianDiff: +median(diffs).toFixed(3), maxDiff: +Math.max(...diffs).toFixed(3), maxAt: diffs.indexOf(Math.max(...diffs)) + 1, worstSpike: +Math.max(...spikes).toFixed(2), worstAt, stepsOver1_5: spikes.filter((s) => s > 1.5).length, staleSteps: info.filter((x) => x.stale).map((x) => x.step), undrawnSteps: info.filter((x) => !x.drawn).map((x) => x.step), diffs: diffs.map((d) => +d.toFixed(2)) };
    result.pops.push({ ...row, info, log }); console.log(JSON.stringify({ ...row, diffs: undefined })); if (log.length) console.log('  console:', JSON.stringify(log.slice(0, 10))); save();
  }
  await ctx.close();
}
await browser.close(); srv.close();
