// The helm's bridge on the card. Three ways from the same state, the real game at the helm in flight over p4, the clock stopped for the pictures:
//   card    the interior drawn by the card itself (src/walk/interior-gl.js: the raster's triangles recorded, the hull's too, drawn, AO'd, fogged and tinted on the card inside the flight's
//           GPU frame, laid over the view outside; walk/render.js INTERIOR on);
//   canvas  the interior filled by the processor's raster and laid over the view as a canvas inside the card's frame (INTERIOR off: the 2026-12-26 way);
//   old     the interior drawn on the canvas after the card's picture, the picture read back for the processor's effects (COVER off).
// For each: the readbacks a frame (the audit's probe, tools/gpu-audit-lib.mjs), the frame's time (medians over frames closed by gl.finish; SwiftShader: shape only), and a breakdown: the walk's
// own time a frame (WalkView.render, wrapped), the triangles the raster filled and the hull pictures the processor made (the structural test: none of either with the card's interior on),
// the card's interior pass (triangles, hull triangles, textures sent, passes, its submit time), the GPU frame's passes and uploads. Pictures: card and canvas against old.
//
//   node tools/bridge-card-check.mjs [--out docs/gpu-everything/bridge] [--scale 3] [--set id=value,...] [--realgpu]
//   -> <out>/bridge.png (old left, card right, at --scale), bridge-canvas.png (old left, canvas right), bridge-diff.png (card against old, the levels x4), numbers.json
//   PASS when the card's frames read nothing back, the structural test holds (no processor raster of the helm, every frame's interior the card's), the picture is the old one's (mean
//   difference under 1 level) and, on a real card, the card's frame is faster than the old one's
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { auditProbe, auditVerdict } from './gpu-audit-lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'gpu-everything', 'bridge'))), K = Number(opt('--scale', 3)), REAL = realGpu(args);
const SET = opt('--set', '').split(',').filter(Boolean).map((kv) => kv.split('='));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));
fs.mkdirSync(OUT, { recursive: true });
const Q = `skipmenu=1&renderer=gpu${REAL ? '' : '&gpuframe=1&gpuground=1&gpusea=1&gpufx=1&gputrack=1&gpureal=1'}`;
const out = { card: REAL ? 'real GPU' : 'SwiftShader (?gpureal=1)', set: Object.fromEntries(SET) };
try {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu' })); } catch { /* fine */ }
    let at = null;
    const now = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window);
    performance.now = () => (at ?? now());
    window.requestAnimationFrame = (cb) => raf((ts) => cb(at ?? ts));
    window.__still = (on) => { at = on ? now() : null; };
    window.__realNow = now;
  });
  await ctx.addInitScript(auditProbe);
  const p = await ctx.newPage();
  p.setDefaultTimeout(600000);
  p.on('pageerror', (e) => console.log('page error:', e.message));
  await p.goto(`http://127.0.0.1:${srv.address().port}/?${Q}&system=mw1:0.-1.-1.4&hudshot=1`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.evaluate(async (SET) => {
    const G = await import('/src/render/graphics.js');
    for (const [id, v] of Object.entries(G.PRESETS.HIGH)) G.setGfx(id, v);
    G.setGfx('renderScale', 1); G.setGfx('renderer', 'gpu');
    for (const id of ['grain', 'fringes', 'corners', 'motionBlur']) G.setGfx(id, 0); // (the grain is random every frame; the trail is the last frames')
    for (const [id, v] of SET) G.setGfx(id, v === 'true' ? true : v === 'false' ? false : Number.isNaN(Number(v)) ? v : Number(v));
  }, SET);
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 300000 });
  // at the helm in open flight over p4's day side, the canopy toward it (tools/gpu-audit.mjs flyAt)
  await p.evaluate(async () => {
    const W = await import('/src/flight/world3d.js'), pl = window.__pilot, s = pl.session, sc = s.scene, body = sc.byId.p4, sh = s.ship, V = W.v3;
    if (pl.flying !== 'ship') pl.takeHelm();
    const sun = V.norm(V.mul(body.c, -1)), side = V.norm(V.cross(sun, [0, 0, 1])), o = V.norm(V.add(sun, V.mul(side, 0.6)));
    sh.dock = null; sh.atSpire = null; sh.dockSpire = null; s.inside = false; s.look = null;
    sh.fr = { kind: 'spin', id: body.id }; sh.mode = 'normal'; sh.gear = false; sh.v = [0, 0, 0]; sh.throttle = 0;
    const P = V.mul(W.toBody(body, o), body.R * 2.5), f = V.norm(V.mul(P, -1)), r = V.norm(V.cross(f, [0, 0, 1])), u = V.cross(r, f);
    sh.p = P; Object.assign(sh, { f, r, u });
    pl.dev.setView('ship', 'bridge');
  });
  await p.waitForTimeout(8000);
  const frames = (n) => p.evaluate(async (n) => { for (let i = 0; i < n; i++) await new Promise((ok) => requestAnimationFrame(ok)); }, n);
  const count = async (n) => { await p.evaluate(() => window.__audit.start()); await p.waitForFunction((n) => window.__audit.frames.length >= n, n, { timeout: 180000, polling: 500 }); return auditVerdict(await p.evaluate(() => window.__audit.stop())); };
  const timed = () => p.evaluate(async () => {
    const X = await import('/src/render/gpu/context.js'), gl = X.gpuDevice().gl, T = [];
    for (let i = 0; i < 14; i++) { await new Promise((ok) => requestAnimationFrame(ok)); const t0 = window.__realNow(); await new Promise((ok) => requestAnimationFrame(ok)); gl.finish(); T.push(window.__realNow() - t0); }
    T.sort((a, b) => a - b);
    return { median: +T[7].toFixed(1), worst: +T[13].toFixed(1) };
  });
  const setMode = (mode) => p.evaluate(async (mode) => { const M = await import('/src/walk/render.js'); M.COVER.on = mode !== 'old'; M.INTERIOR.on = mode === 'card'; }, mode);
  const tail = () => p.evaluate(() => { const g = window.__pilot.dev.stats().gpuFrame; return g ? { tail: g.tail, cover: !!window.__pilot.renderer.coverDrawn, passes: g.passes, uploads: g.uploads, readbacks: g.readbacks, pictures: g.pictures, sent: g.sentPictures } : null; });
  const grab = () => p.evaluate(() => { const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]; return c.toDataURL('image/png'); });
  // the breakdown's probe: the walk's render wrapped (its time, the raster's fills, the hull's processor pictures, the card's interior stats), frame by frame
  await p.evaluate(async () => {
    const H = await import('/src/render/hull3d.js'), I = await import('/src/walk/interior-gl.js'), V = window.__pilot.walkUI.view, orig = V.render;
    I.INTERIOR_TIMER.on = true;
    window.__walkProbe = { on: false, rows: [] };
    V.render = function (...a) {
      const P = window.__walkProbe, f0 = this.raster.fills, h0 = H.hullStats.rasters, t0 = window.__realNow();
      const r = orig.apply(this, a);
      if (P.on) P.rows.push({ ms: window.__realNow() - t0, out: this.outsideMs || 0, fills: this.raster.fills - f0, hull: H.hullStats.rasters - h0, card: this.cardStats ? { ...this.cardStats } : null, outside: !!this.outsideDrawn });
      return r;
    };
  });
  const breakdown = async (n) => {
    await p.evaluate(() => { window.__walkProbe.rows = []; window.__walkProbe.on = true; });
    await frames(n);
    const rows = await p.evaluate(() => { window.__walkProbe.on = false; return window.__walkProbe.rows; });
    const med = (a) => { const b = a.filter((x) => Number.isFinite(x)).sort((x, y) => x - y); return b.length ? +b[b.length >> 1].toFixed(2) : null; };
    const cs = rows.map((r) => r.card).filter(Boolean), last = cs[cs.length - 1] || null;
    return {
      frames: rows.length, walkMs: med(rows.map((r) => r.ms)), outsideMs: med(rows.map((r) => r.out)), walkOwnMs: med(rows.map((r) => r.ms - r.out)), cardGpuMs: med(cs.map((c) => c.gpuMs)), fills: med(rows.map((r) => r.fills)), fillsMax: Math.max(0, ...rows.map((r) => r.fills)), hullRasters: rows.reduce((s, r) => s + r.hull, 0),
      cardFrames: cs.filter((c) => c.card).length, fallbacks: cs.filter((c) => c.fallback).length, recordMs: med(cs.map((c) => c.recordMs)), cardSubmitMs: med(cs.map((c) => c.ms)),
      tris: last && last.tris, hullTris: last && last.hull, passes: last && last.passes, draws: last && last.draws, texturesSent: med(cs.map((c) => c.sent)), texelsSent: med(cs.map((c) => c.sentPx)), atlasResets: last && last.resets, size: last && last.size, ao: last && last.ao, fog: last && last.fog,
    };
  };
  for (const mode of ['card', 'canvas', 'old']) {
    await setMode(mode); await frames(4);
    out[mode] = { frames: await count(16), ms: await timed(), tail: await tail(), breakdown: await breakdown(12) };
  }
  // the same state each way, the clock stopped (a few frames each: the app's effects follow what the card did the frame before)
  await p.evaluate(() => window.__still(true));
  const shots = {};
  for (const mode of ['old', 'canvas', 'card']) { await setMode(mode); await frames(4); shots[mode] = await grab(); }
  await setMode('card');
  const compare = (a, b, diff) => p.evaluate(async ([a, b, K, diff]) => {
    const load = (u) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = u; });
    const A = await load(a), B = await load(b), w = A.width, h = A.height, c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'), px = (I) => { g.clearRect(0, 0, w, h); g.drawImage(I, 0, 0); return g.getImageData(0, 0, w, h).data; };
    const pa = px(A), pb = px(B), dd = g.createImageData(w, h);
    let n = 0, sum = 0, max = 0, o8 = 0, o32 = 0;
    for (let k = 0; k < pa.length; k += 4) { let d = 0; for (let j = 0; j < 3; j++) d = Math.max(d, Math.abs(pa[k + j] - pb[k + j])); n++; sum += d; max = Math.max(max, d); if (d > 8) o8++; if (d > 32) o32++; dd.data[k] = dd.data[k + 1] = dd.data[k + 2] = Math.min(255, d * 4); dd.data[k + 3] = 255; }
    const big = document.createElement('canvas'); big.width = (w * 2 + 4) * K; big.height = h * K; const G = big.getContext('2d'); G.imageSmoothingEnabled = false; G.fillStyle = '#fff'; G.fillRect(0, 0, big.width, big.height);
    G.drawImage(A, 0, 0, w * K, h * K); G.drawImage(B, (w + 4) * K, 0, w * K, h * K);
    let durl = null;
    if (diff) { const d2 = document.createElement('canvas'); d2.width = w; d2.height = h; d2.getContext('2d').putImageData(dd, 0, 0); durl = d2.toDataURL('image/png'); }
    return { size: [w, h], meanDiff: +(sum / n).toFixed(2), maxDiff: max, pctOver8: +((100 * o8) / n).toFixed(2), pctOver32: +((100 * o32) / n).toFixed(2), url: big.toDataURL('image/png'), durl };
  }, [a, b, K, diff]);
  const png = (name, url) => fs.writeFileSync(path.join(OUT, name), Buffer.from(url.split(',')[1], 'base64'));
  const cc = await compare(shots.old, shots.card, true), cv = await compare(shots.old, shots.canvas, false);
  png('bridge.png', cc.url); png('bridge-diff.png', cc.durl); png('bridge-canvas.png', cv.url);
  delete cc.url; delete cc.durl; delete cv.url; delete cv.durl;
  out.compare = cc; out.compareCanvas = cv;
} finally { await browser.close(); srv.close(); }
const brief = (v) => v && { ok: v.ok, frames: v.frames, readbackFrames: v.readbackFrames, readbacks: v.perFrame.readbacks, readPixels: v.perFrame.readPixels, cpuReads: v.perFrame.cpuReads, why: v.why };
for (const m of ['card', 'canvas', 'old']) if (out[m]) out[m].frames = brief(out[m].frames);
const C = out.card || {}, O = out.old || {}, B = C.breakdown || {};
const structural = !!B.frames && B.fillsMax === 0 && B.hullRasters === 0 && B.cardFrames === B.frames && B.fallbacks === 0;
const faster = !!(C.ms && O.ms && C.ms.median < O.ms.median);
const same = !!out.compare && out.compare.meanDiff < 1;
const ok = !!(C.frames && C.frames.ok) && structural && same && (!REAL || faster);
out.verdict = { ok, readbacksNone: !!(C.frames && C.frames.ok), structural, samePicture: same, faster };
const line = `BRIDGE ON THE CARD: ${ok ? 'PASS' : 'FAIL'} (card: ${C.frames ? C.frames.readbackFrames : '?'} of ${C.frames ? C.frames.frames : '?'} frames with a readback, frame ${C.ms && C.ms.median} ms, the walk's own ${B.walkOwnMs} ms (the interior pass ${B.cardSubmitMs} ms to send, ${B.cardGpuMs ?? '?'} ms on the card), ${B.fillsMax} triangles and ${B.hullRasters} hull pictures on the processor, ${B.cardFrames}/${B.frames} interiors the card's (${B.tris} triangles, ${B.hullTris} hull, ${B.passes} passes, ${B.texturesSent} textures sent a frame); canvas: frame ${out.canvas && out.canvas.ms && out.canvas.ms.median} ms, the walk's own ${out.canvas && out.canvas.breakdown.walkOwnMs} ms; old: ${O.frames ? O.frames.readbackFrames : '?'} of ${O.frames ? O.frames.frames : '?'} frames with a readback, frame ${O.ms && O.ms.median} ms, the walk's own ${O.breakdown && O.breakdown.walkOwnMs} ms; picture difference card/old mean ${out.compare && out.compare.meanDiff} levels, canvas/old ${out.compareCanvas && out.compareCanvas.meanDiff})`;
fs.writeFileSync(path.join(OUT, 'numbers.json'), JSON.stringify({ ...out, summary: line }, null, 1) + '\n');
console.log(JSON.stringify(out));
console.log(line + (REAL ? '' : ' [SwiftShader]'));
process.exit(ok ? 0 : 1);
