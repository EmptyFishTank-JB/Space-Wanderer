// The helm's bridge view with its effects on the card (src/walk/render.js compose: the interior laid over the view in the card's frame, render-post.js gpuTail o.cover) against the
// old way (walk/render.js COVER off: the interior drawn on the canvas after the card's picture, the picture read back for the processor's bloom, FXAA, sharpening and palette): the real
// game at the helm in flight over p4, the clock stopped, one picture each way from the same state, their difference, the readbacks a frame each way (the audit's probe,
// tools/gpu-audit-lib.mjs) and the frame's time each way (medians over frames closed by gl.finish; SwiftShader: shape only).
//
//   node tools/bridge-card-check.mjs [--out docs/gpu-everything/bridge] [--scale 3] [--set id=value,...] [--realgpu]
//   -> <out>/bridge.png (old left, card right, at --scale), numbers.json; PASS when the card's frames read nothing back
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
    for (const [id, v] of SET) G.setGfx(id, Number.isNaN(Number(v)) ? v : Number(v));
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
  const setCover = (on) => p.evaluate(async (on) => { const M = await import('/src/walk/render.js'); M.COVER.on = on; }, on);
  const tail = () => p.evaluate(() => { const g = window.__pilot.dev.stats().gpuFrame; return g ? { tail: g.tail, cover: !!window.__pilot.renderer.coverDrawn, passes: g.passes, uploads: g.uploads, readbacks: g.readbacks, pictures: g.pictures, sent: g.sentPictures } : null; });
  const grab = () => p.evaluate(() => { const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]; return c.toDataURL('image/png'); });
  out.cardFrames = await count(16);
  out.cardMs = await timed();
  out.cardTail = await tail();
  await setCover(false); await frames(4);
  out.oldFrames = await count(16);
  out.oldMs = await timed();
  // the same state both ways, the clock stopped (a few frames each: the app's effects follow what the card did the frame before)
  await p.evaluate(() => window.__still(true));
  await frames(4);
  const old = await grab();
  out.oldTail = await tail();
  await setCover(true); await frames(4);
  const card = await grab();
  out.cardTailStill = await tail();
  const cmp = await p.evaluate(async ([a, b, K]) => {
    const load = (u) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = u; });
    const A = await load(a), B = await load(b), w = A.width, h = A.height, c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'), px = (I) => { g.clearRect(0, 0, w, h); g.drawImage(I, 0, 0); return g.getImageData(0, 0, w, h).data; };
    const pa = px(A), pb = px(B);
    let n = 0, sum = 0, max = 0, o8 = 0, o32 = 0;
    for (let k = 0; k < pa.length; k += 4) { let d = 0; for (let j = 0; j < 3; j++) d = Math.max(d, Math.abs(pa[k + j] - pb[k + j])); n++; sum += d; max = Math.max(max, d); if (d > 8) o8++; if (d > 32) o32++; }
    const big = document.createElement('canvas'); big.width = (w * 2 + 4) * K; big.height = h * K; const G = big.getContext('2d'); G.imageSmoothingEnabled = false; G.fillStyle = '#fff'; G.fillRect(0, 0, big.width, big.height);
    G.drawImage(A, 0, 0, w * K, h * K); G.drawImage(B, (w + 4) * K, 0, w * K, h * K);
    return { size: [w, h], meanDiff: +(sum / n).toFixed(2), maxDiff: max, pctOver8: +((100 * o8) / n).toFixed(2), pctOver32: +((100 * o32) / n).toFixed(2), url: big.toDataURL('image/png') };
  }, [old, card, K]);
  fs.writeFileSync(path.join(OUT, 'bridge.png'), Buffer.from(cmp.url.split(',')[1], 'base64'));
  delete cmp.url; out.compare = cmp;
} finally { await browser.close(); srv.close(); }
const brief = (v) => v && { ok: v.ok, frames: v.frames, readbacks: v.perFrame.readbacks, readPixels: v.perFrame.readPixels, cpuReads: v.perFrame.cpuReads, why: v.why };
const line = `BRIDGE ON THE CARD: ${out.cardFrames && out.cardFrames.ok ? 'PASS' : 'FAIL'} (card: ${out.cardFrames ? out.cardFrames.readbackFrames : '?'} of ${out.cardFrames ? out.cardFrames.frames : '?'} frames with a readback, frame ${out.cardMs && out.cardMs.median} ms; old: ${out.oldFrames ? out.oldFrames.readbackFrames : '?'} of ${out.oldFrames ? out.oldFrames.frames : '?'} frames with a readback, frame ${out.oldMs && out.oldMs.median} ms; picture difference mean ${out.compare && out.compare.meanDiff} levels)`;
fs.writeFileSync(path.join(OUT, 'numbers.json'), JSON.stringify({ ...out, cardFrames: brief(out.cardFrames), oldFrames: brief(out.oldFrames), summary: line }, null, 1) + '\n');
console.log(JSON.stringify({ ...out, cardFrames: brief(out.cardFrames), oldFrames: brief(out.oldFrames) }));
console.log(line + (REAL ? '' : ' [SwiftShader]'));
process.exit(line.includes('PASS') ? 0 : 1);
