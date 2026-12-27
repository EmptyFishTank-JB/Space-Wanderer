// The Beetle's aft camera tile, drawn by the card (src/flight/card-feed.js; the models' shader reads its picture where the tile has the key, feed-tiles.js) against the processor's
// (src/ui/pilot.js rearView, read back for the tile): the real game in the Beetle's cab on p4 by day, the clock stopped, the tile's texels taken both ways from the same state (the card's:
// the tile's label read from the models' atlas and the feed's picture from its own frame by this tool, never by the game, and laid together as the shader does), the readbacks a frame
// each way (the audit's probe, tools/gpu-audit-lib.mjs), the frame's time each way (medians over frames closed by gl.finish; SwiftShader: shape only), and where the time goes
// (tools/aft-feed-lib.mjs: frames with and without a feed draw, the processor's time and the card's where the browser times it, the GL calls that switch targets, make textures or wait).
//
//   node tools/aft-feed-check.mjs [--out docs/gpu-everything/aft] [--scale 6] [--realgpu]
//   -> <out>/aft-tile.png (processor left, card right, the tile's texels at --scale), <out>/aft-cab.png (the cab, card feed), numbers.json; PASS when the card's frames read nothing back,
//      never draw into the models' atlas and make no texture or framebuffer in a steady run
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { auditProbe, auditVerdict } from './gpu-audit-lib.mjs';
import { feedProbe, feedBreakdown, feedStructure } from './aft-feed-lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'gpu-everything', 'aft'))), K = Number(opt('--scale', 6)), REAL = realGpu(args);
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
const out = { card: REAL ? 'real GPU' : 'SwiftShader (?gpureal=1)' };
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
  await ctx.addInitScript(feedProbe);
  const p = await ctx.newPage();
  p.setDefaultTimeout(600000);
  p.on('pageerror', (e) => console.log('page error:', e.message));
  await p.goto(`http://127.0.0.1:${srv.address().port}/?${Q}&system=mw1:0.-1.-1.4`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.evaluate(async () => {
    const G = await import('/src/render/graphics.js');
    for (const [id, v] of Object.entries(G.PRESETS.HIGH)) G.setGfx(id, v);
    G.setGfx('renderScale', 1); G.setGfx('renderer', 'gpu');
    for (const id of ['grain', 'fringes', 'corners']) G.setGfx(id, 0);
    G.setCabHud('glass'); // (the tiles on the glass, not the hologram's panels: the tile as the layout places it)
  });
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 300000 });
  // the Beetle's cab on p4 by day, looking ahead (tools/gpu-audit.mjs's placing), the cab HUD on the glass (not the hologram: the tile as the glass shows it)
  await p.evaluate(async () => {
    const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), T = await import('/src/vehicles/trailglass.js');
    const pl = window.__pilot, sc = pl.session.scene, body = sc.byId.p4, sh = pl.session.ship;
    await T.loadBeetle();
    if (pl.flying !== 'ship') pl.takeHelm();
    sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
    const Lb = W.toBody(body, W.v3.norm(W.v3.mul(body.c, -1)));
    let lon = 0, best = 9;
    for (let k = 0; k < 720; k++) { const d = Math.abs(W.v3.dot(W.atLatLon(body, 0.2, (k / 720) * 2 * Math.PI), Lb) - 0.5); if (d < best) { best = d; lon = (k / 720) * 2 * Math.PI; } }
    const start = W.atLatLon(body, 0.2, lon), r = C.makeCraft('rover', [0, 0, 0]);
    C.placeOnGround(sc, r, body.id, start, W.v3.norm(W.v3.cross(start, [0, 0, 1])));
    r.roverKit = 'empty'; r.roverUtility = 'survey'; r.lights = true; pl.session.rover = r;
    // (the ship parked behind the rover, so the aft camera has it to show)
    sh.gear = true; C.placeOnGround(sc, sh, body.id, W.v3.norm(W.v3.add(start, W.v3.mul(r.f, -0.06 / body.R))), r.f); sh.v = [0, 0, 0]; sh.mode = 'landed';
    if (pl.session.fcam) pl.leaveFreeCam();
    pl.dev.flying = 'rover'; pl.session.views.rover = 'cockpit'; pl.session.look = null;
  });
  await p.waitForTimeout(12000);
  const frames = (n) => p.evaluate(async (n) => { for (let i = 0; i < n; i++) await new Promise((ok) => requestAnimationFrame(ok)); }, n);
  // the readbacks a frame, the card's feed on (the clock running: the feed drawn at its rate)
  const count = async (n) => { await p.evaluate(() => window.__audit.start()); await p.waitForFunction((n) => window.__audit.frames.length >= n, n, { timeout: 180000, polling: 500 }); return auditVerdict(await p.evaluate(() => window.__audit.stop())); };
  const timed = () => p.evaluate(async () => {
    const X = await import('/src/render/gpu/context.js'), gl = X.gpuDevice().gl, T = [];
    for (let i = 0; i < 14; i++) { await new Promise((ok) => requestAnimationFrame(ok)); const t0 = window.__realNow(); await new Promise((ok) => requestAnimationFrame(ok)); gl.finish(); T.push(window.__realNow() - t0); }
    T.sort((a, b) => a - b);
    return { median: +T[7].toFixed(1), worst: +T[13].toFixed(1) };
  });
  // where a frame's time goes, with and without a feed draw (the probe's records over 90 frames; the card's times where the browser has the timer query)
  const breakdown = async () => {
    await p.evaluate(async () => {
      const X = await import('/src/render/gpu/context.js'), M = await import('/src/flight/gpu-models-draw.js'), C = await import('/src/flight/card-feed.js'), gl = X.gpuDevice().gl, P = window.__feedProbe, D = M.gpuModels();
      P.gl = gl; P.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); P.atlas = D ? D.atlas : null; P.frames = []; P.pending = [];
      // (the processor's feed: its own SpaceRenderer's draws, counted here; the main view's renderer is a GraphicsRenderer)
      const SR = (await import('/src/flight/render.js')).SpaceRenderer;
      if (!SR.prototype.__counted) { const o = SR.prototype.render; SR.prototype.render = function (...a) { if (this.constructor === SR) window.__cpuFeedDraws = (window.__cpuFeedDraws || 0) + 1; return o.apply(this, a); }; SR.prototype.__counted = true; }
      P.feedDraws = () => { if (!C.CARD_FEED.on) return window.__cpuFeedDraws || 0; const S = window.__pilot.session.roverScreens, f = S && S.tex.aft_camera.feed; return f ? f.draws : null; };
      P.on = true;
    });
    await p.waitForFunction(() => window.__feedProbe.frames.length >= 90, null, { timeout: 600000, polling: 500 });
    await frames(4); // (the last queries' answers in)
    const F = await p.evaluate(() => { const P = window.__feedProbe; P.on = false; return { frames: P.frames, timer: !!P.ext }; });
    return { ...feedBreakdown(F.frames), timer: F.timer };
  };
  out.cardFrames = await count(20);
  out.cardMs = await timed();
  out.cardBreakdown = await breakdown();
  out.structure = feedStructure(out.cardBreakdown);
  const feedStats = () => p.evaluate(() => { const S = window.__pilot.session.roverScreens, f = S && S.tex.aft_camera.feed; return f ? f.stats && { draws: f.stats.draws, ms: f.stats.ms, every: f.stats.every, ok: f.stats.ok, passes: f.stats.frame && f.stats.frame.passes, uploads: f.stats.frame && f.stats.frame.uploads } : null; });
  out.feed = await feedStats();
  // the same state both ways: the clock stopped, the card's tile read from the atlas, then the processor's feed drawn and its tile taken
  await p.evaluate(() => window.__still(true));
  await frames(4);
  // (the card's tile as its shader shows it: the label from the atlas, the feed's picture from its own frame, laid together by the shader's rule, feed-tiles.js composeFeedTile)
  const cardTile = await p.evaluate(async () => {
    const M = await import('/src/flight/gpu-models-draw.js'), T = await import('/src/flight/feed-tiles.js'), D = M.gpuModels(), gl = D.gl, S = window.__pilot.session.roverScreens, tex = S.tex.aft_camera;
    const e = D.store.atlas.entries.find((x) => x.tex === tex), pic = tex.feed && tex.feed.picture(D.dev);
    if (!e || !pic) return null;
    const read = (t, x, y, w, h) => {
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      const px = new Uint8Array(w * h * 4); gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb);
      return px;
    };
    const label = read(D.atlas, e.x, e.y, e.w, e.h), P = read(pic.tex, 0, 0, pic.w, pic.h);
    return { w: e.w, h: e.h, px: Array.from(T.composeFeedTile(label, e.w, e.h, P, pic.w, pic.h)) };
  });
  await p.evaluate(async () => { const C = await import('/src/flight/card-feed.js'); C.CARD_FEED.on = false; const S = window.__pilot.session.roverScreens; S.lastT = undefined; S.keys.aft_camera = null; });
  await frames(3);
  await p.evaluate(() => { const S = window.__pilot.session.roverScreens; S.lastT = undefined; S.keys.aft_camera = null; }); // (drawn again with the processor's picture now made)
  await frames(3);
  const cpuTile = await p.evaluate(() => { const t = window.__pilot.session.roverScreens.tex.aft_camera, d = t.data; return { w: t.w, h: t.h, px: Array.from(new Uint8Array(d.buffer, d.byteOffset, d.byteLength)) }; });
  await p.evaluate(() => window.__still(false));
  out.cpuFrames = await count(20);
  out.cpuMs = await timed();
  out.cpuBreakdown = await breakdown();
  await p.evaluate(async () => { const C = await import('/src/flight/card-feed.js'); C.CARD_FEED.on = true; });
  await frames(6);
  // the tiles side by side, and the cab as the page shows it
  if (cardTile && cpuTile) {
    let sum = 0, n = 0, max = 0;
    for (let i = 0; i < cardTile.px.length; i += 4) { let d = 0; for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(cardTile.px[i + c] - cpuTile.px[i + c])); sum += d; n++; max = Math.max(max, d); }
    out.tile = { w: cardTile.w, h: cardTile.h, meanDiff: +(sum / n).toFixed(2), maxDiff: max };
    const url = await p.evaluate(([A, B, K]) => {
      const c = document.createElement('canvas'); c.width = (A.w * 2 + 2) * K; c.height = A.h * K; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      [B, A].forEach((T, k) => { for (let y = 0; y < T.h; y++) for (let x = 0; x < T.w; x++) { const i = (y * T.w + x) * 4; g.fillStyle = `rgb(${T.px[i]},${T.px[i + 1]},${T.px[i + 2]})`; g.fillRect((k * (T.w + 2) + x) * K, y * K, K, K); } });
      return c.toDataURL('image/png');
    }, [cardTile, cpuTile, K]);
    fs.writeFileSync(path.join(OUT, 'aft-tile.png'), Buffer.from(url.split(',')[1], 'base64'));
  }
  const cab = await p.evaluate(() => { const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]; return c.toDataURL('image/png'); });
  fs.writeFileSync(path.join(OUT, 'aft-cab.png'), Buffer.from(cab.split(',')[1], 'base64'));
} finally { await browser.close(); srv.close(); }
const brief = (v) => v && { ok: v.ok, frames: v.frames, readbacks: v.perFrame.readbacks, readPixels: v.perFrame.readPixels, why: v.why };
const B = (b) => b && `${b.plain.js} ms processor${b.plain.gpu != null ? ` / ${b.plain.gpu} ms card` : ''} a plain frame, ${b.feed.js} ms${b.feed.gpu != null ? ` / ${b.feed.gpu} ms` : ''} with a feed draw (1 in ${b.feedEvery})`;
const pass = !!(out.cardFrames && out.cardFrames.ok && out.structure && out.structure.ok);
const line = `AFT FEED: ${pass ? 'PASS' : 'FAIL'} (card feed: ${out.cardFrames ? out.cardFrames.readbackFrames : '?'} of ${out.cardFrames ? out.cardFrames.frames : '?'} frames with a readback, frame ${out.cardMs && out.cardMs.median} ms; processor feed: ${out.cpuFrames ? out.cpuFrames.readbackFrames : '?'} of ${out.cpuFrames ? out.cpuFrames.frames : '?'} frames with a readback, frame ${out.cpuMs && out.cpuMs.median} ms)`
  + `\n  card feed: ${B(out.cardBreakdown)}\n  processor feed: ${B(out.cpuBreakdown)}${out.structure && !out.structure.ok ? `\n  structure: ${out.structure.why.join('; ')}` : ''}`;
fs.writeFileSync(path.join(OUT, 'numbers.json'), JSON.stringify({ ...out, cardFrames: brief(out.cardFrames), cpuFrames: brief(out.cpuFrames), summary: line }, null, 1) + '\n');
console.log(JSON.stringify({ ...out, cardFrames: brief(out.cardFrames), cpuFrames: brief(out.cpuFrames) }));
console.log(line + (REAL ? '' : ' [SwiftShader]'));
process.exit(pass ? 0 : 1);
