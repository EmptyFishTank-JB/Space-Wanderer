// The clouds' thin edges before and after the cloud-speck fix (gpu-cloud-layers-glsl.js: the march's jitter as interleaved gradient noise and the upsample's soft edge filter; ?cloudsmooth=0 the old
// look), photographed in the real game: index.html in headless Chromium on the card (SwiftShader here, the machine's own card with --realgpu), the game held still for each picture, the two looks of
// one held frame switched by window.__cloudSmooth (so the clouds, the light and the moment are the same bytes but for the fix), with the speckle measured (tools/speck-metric.mjs: the luma's
// high-frequency energy and the share of specks at the thin cloud's pixels, at 320 x 180, the mask from the march's own half-size opacity read back for the measurement only).
//   node tools/cloud-speck-shots.mjs [--realgpu] [--out docs/worlds/cloud-specks] [--only ground,cab,...] [--system real:sol --body earth] [--T 7200.25] [--lat 0.2] [--sun 0.5] [--time] [--plain] [--json file]
// The picture is the owner's: the HIGH preset at 1X (320 x 180). --plain: its bloom, light shafts, depth of field and FXAA off (the specks' own bloom brightened a thin field at HIGH: with them off the
// fix's mean is the old one's, the filter keeps the cloud's light). Each view's numbers: hf, speckE, specks and mean on the screenshot at 320 x 180, preSpeckE and preMean on the frame before the film's look.
//   -> <out>/<view>-before.png, <out>/<view>-after.png, <out>/<view>-pair.png (the two side by side, at 320 x 180 doubled), and a line of numbers a view
// Views: ground (the free camera 1.7 m up by the parked Beetle, looking a little up at the sky), cab (the Beetle's driver's seat), cockpit (a Kestrel's on the ground), km1_5 (1.5 km up, level: the
// cumulus's bases), km4 (4 km, among the tops), km10 (10 km, looking down on them), km60 (60 km, oblique), orbit (150 km, looking down: the volume's share is small there, the sheet the rest).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { decodePng, encodePng } from './png.mjs';
import { luma320, edgeMask, speck } from './speck-metric.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const REAL = realGpu(args), OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'worlds', 'cloud-specks'))), TIME = args.includes('--time'), JSON_OUT = opt('--json', '');
const SYSTEM = opt('--system', 'real:sol'), BODY = opt('--body', 'earth'), T_SHOT = +opt('--T', '7200.25'), LAT = +opt('--lat', '0.2'), SUN = +opt('--sun', '0.5');
const PLAIN = args.includes('--plain'), ONLY = opt('--only', '') ? opt('--only', '').split(',') : null;
// alt: km over the ground at the rover; pitch: deg (up positive); head: deg from the rover's heading (east)
const VIEWS = [
  { n: 'ground', cam: [-9, 3.5, 1.7], look: [14, 1, 4.2] },
  { n: 'cab', seat: 'cockpit' },
  { n: 'cockpit', ship: 'kestrel' },
  { n: 'km1_5', alt: 1.5, pitch: 2, head: 0 },
  { n: 'km4', alt: 4, pitch: -4, head: 30 },
  { n: 'km10', alt: 10, pitch: -28, head: 60 },
  { n: 'km60', alt: 60, pitch: -45, head: 0 },
  { n: 'orbit', alt: 150, pitch: -70, head: 0 },
].filter((v) => !ONLY || ONLY.includes(v.n));

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.wasm': 'application/wasm' };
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
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => {
  try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.filmGrain', '0'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu', renderScale: 1 })); localStorage.setItem('space-wanderer.renderScale', '1'); } catch { /* fine */ }
  let s = 0x2545f491; Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
});
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.type() === 'error' || /shader|cloud|watchdog|processor/i.test(m.text())) console.log('console:', m.text().slice(0, 600)); });

// the game held still (wx-ground-shots.mjs's way): the clock frozen inside each frame, the mission's time put at one moment
const HOLD = `
  window.__holdReady = (async () => {
    const A = await import('/src/render/app.js'), P = A.TerrariumRenderer.prototype;
    if (P.__held) return true;
    P.__held = true;
    const f0 = P.frame, pn = performance.now.bind(performance);
    P.frame = function (...a) {
      if (window.__T) window.__T.push(pn());
      if (!window.__still) return f0.apply(this, a);
      const at = window.__stillAt ?? (window.__stillAt = pn());
      performance.now = () => at;
      this.last = at / 1000;
      try { return f0.apply(this, a); } finally { performance.now = pn; }
    };
    return true;
  })();
  window.__atMoment = async (T) => {
    const W = await import('/src/flight/world3d.js'), s = window.__pilot.session, sc = s.scene;
    s.t = T; sc.t = T; W.advance(sc, s.mt0 + T);
    return sc.mt;
  };
`;

/** The rover put down where the star stands SUN high (once), then the view. */
const scene = (q) => p.evaluate(async ([q, BODY, LAT, SUN]) => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), T = await import('/src/vehicles/trailglass.js');
  const pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], sh = pl.session.ship, V = W.v3;
  await T.loadBeetle();
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  const Lb = W.toBody(body, V.norm(V.mul(body.c, -1)));
  if (!pl.session.rover || q.fresh) {
    let start = window.__speckAt || null;
    for (let li = 0; li < 40 && !start; li++) {
      const lat = LAT + (li >> 1) * 0.02 * (li & 1 ? -1 : 1);
      for (let k = 0; k < 1440 && !start; k++) {
        const n = W.atLatLon(body, lat, (k / 1440) * 2 * Math.PI);
        if (Math.abs(V.dot(n, Lb) - SUN) > 0.03 || W.wetAt(body, n)) continue;
        let dry = true; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const m = W.atLatLon(body, lat + a * 0.002, (k / 1440) * 2 * Math.PI + b * 0.002); if (W.wetAt(body, m)) dry = false; }
        const h0 = W.relief(body, n), h1 = W.relief(body, W.atLatLon(body, lat + 0.00002, (k / 1440) * 2 * Math.PI));
        if (dry && Math.abs(h1 - h0) * 1000 < 1.2 && h0 > 0.02) start = n;
      }
    }
    window.__speckAt = start;
    const r = C.makeCraft('rover', [0, 0, 0]);
    C.placeOnGround(sc, r, body.id, start, V.norm(V.cross(start, [0, 0, 1])));
    r.roverKit = 'empty'; r.roverUtility = 'survey'; r.lights = false;
    pl.session.rover = r;
    const far = V.norm(V.add(start, V.mul(r.r, -0.25 / body.R)));
    sh.gear = true; C.placeOnGround(sc, sh, body.id, far, r.f); sh.v = [0, 0, 0];
  }
  const r = pl.session.rover;
  pl.session.suit = null;
  if (q.seat) { if (pl.session.fcam) pl.leaveFreeCam(); pl.dev.flying = 'rover'; pl.session.views.rover = q.seat; return { seat: q.seat }; }
  if (q.ship) {
    if (pl.session.fcam) pl.leaveFreeCam();
    sh.type = q.ship; if (pl.dev && pl.dev.applyShip) pl.dev.applyShip(sh);
    const P = V.norm(V.add(r.p, V.mul(r.r, 0.03 / body.R)));
    sh.gear = true; C.placeOnGround(sc, sh, body.id, P, r.f); sh.v = [0, 0, 0];
    pl.dev.flying = 'ship'; pl.session.views.ship = 'bridge';
    return { ship: sh.type };
  }
  if (!pl.session.fcam) pl.enterFreeCam();
  const n = V.norm(r.p);
  let P, look;
  if (q.alt) {
    const hh = (q.head || 0) * Math.PI / 180, d = V.norm(V.add(V.mul(r.f, Math.cos(hh)), V.mul(r.r, Math.sin(hh)))), pi = q.pitch * Math.PI / 180;
    P = V.add(r.p, V.mul(n, q.alt)); look = V.norm(V.add(V.mul(d, Math.cos(pi)), V.mul(n, Math.sin(pi))));
  } else {
    const m = (a) => V.add(r.p, V.mul(V.add(V.add(V.mul(r.f, a[0]), V.mul(r.r, a[1])), V.mul(n, a[2])), 0.001));
    P = m(q.cam); look = V.norm(V.sub(m(q.look), P));
  }
  const rr = V.norm(V.cross(look, n)), uu = V.cross(rr, look), fc = pl.session.fcam;
  Object.assign(fc, { p: V.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, V.cross(look, uu)), u: W.fromBody(body, uu), hud: false, note: null });
  return { alt: q.alt || 0 };
}, [q, BODY, LAT, SUN]);

/** The march's half-size opacity (the measurement's mask; a readback for the tool only, never the game's): the main view's target (the larger of the pair). */
const halfAlpha = () => p.evaluate(async () => {
  const { gpuSea } = await import('/src/flight/gpu-sea-draw.js'), S = gpuSea();
  if (!S) return null;
  const hf = [S.hf, S.hfSpare].filter(Boolean).sort((a, b) => b.w - a.w)[0];
  if (!hf) return null;
  const gl = S.gl, buf = new Float32Array(hf.w * hf.h * 4), prev = gl.getParameter(gl.FRAMEBUFFER_BINDING);
  gl.bindFramebuffer(gl.FRAMEBUFFER, hf.fb); gl.readBuffer(gl.COLOR_ATTACHMENT0);
  gl.readPixels(0, 0, hf.w, hf.h, gl.RGBA, gl.FLOAT, buf);
  const a = []; for (let i = 3; i < buf.length; i += 4) a.push(+buf[i].toFixed(4));
  // (and the finished frame's depth, its second target: the inverse distance, 0 the sky; far past 3 km: what is drawn after the clouds, the rover, a hull, the plants, is near)
  const { frameOf } = await import('/src/render/gpu/frame.js'), Fr = frameOf(S.dev), sl = Fr.read(), fw = Fr.w, fh = Fr.h, far = [];
  gl.bindFramebuffer(gl.FRAMEBUFFER, sl.fb); gl.readBuffer(gl.COLOR_ATTACHMENT1);
  if (Fr.mode === 'float') { const z = new Float32Array(fw * fh * 4); gl.readPixels(0, 0, fw, fh, gl.RGBA, gl.FLOAT, z); for (let i = 0; i < fw * fh; i++) far.push(z[i * 4] <= 0 || 1 / z[i * 4] > 3000 ? 1 : 0); }
  else { const z = new Uint8Array(fw * fh * 4), f = new Float32Array(z.buffer); gl.readPixels(0, 0, fw, fh, gl.RGBA, gl.UNSIGNED_BYTE, z); for (let i = 0; i < fw * fh; i++) far.push(f[i] <= 0 || 1 / f[i] > 3000 ? 1 : 0); }
  // (and the finished frame's color before the film's look, the bloom, the tone and the scaling: the clouds as drawn, to show the fix keeps their mean)
  gl.readBuffer(gl.COLOR_ATTACHMENT0);
  const pre = [];
  if (Fr.colorMode === 'hdr') { const c = new Float32Array(fw * fh * 4); gl.readPixels(0, 0, fw, fh, gl.RGBA, gl.FLOAT, c); for (let i = 0; i < fw * fh; i++) pre.push(255 * (0.299 * c[i * 4] + 0.587 * c[i * 4 + 1] + 0.114 * c[i * 4 + 2])); }
  else { const c = new Uint8Array(fw * fh * 4); gl.readPixels(0, 0, fw, fh, gl.RGBA, gl.UNSIGNED_BYTE, c); for (let i = 0; i < fw * fh; i++) pre.push(0.299 * c[i * 4] + 0.587 * c[i * 4 + 1] + 0.114 * c[i * 4 + 2]); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, prev);
  return { w: hf.w, h: hf.h, a, far, fw, fh, pre: pre.map((v) => +v.toFixed(2)) };
});
const setSmooth = async (v) => { await p.evaluate((v) => { window.__cloudSmooth = v; }, v); await p.waitForTimeout(REAL ? 800 : 4000); };
/** The frame's median milliseconds over n held frames. */
const frameMs = (n) => p.evaluate(async (n) => {
  window.__T = [];
  while (window.__T.length < n + 2) await new Promise((ok) => setTimeout(ok, 20));
  const T = window.__T; window.__T = null;
  const d = []; for (let i = 2; i < T.length; i++) d.push(T[i] - T[i - 1]);
  d.sort((x, y) => x - y);
  return +d[d.length >> 1].toFixed(1);
}, n);
/**
 * What the fix adds to the frame's work, timed over the held frame's targets (the card waited on by a pixel read: the measurement's sync, never the game's; the median of five batches of 16, ms): `old`,
 * the upsample's color draw from the march's own color; `soft`, the soft filter at the half size and the same upsample from its color. And `layersOld` / `layersSoft`: the layers' draws whole (the march
 * included: drawCloudL as the frame makes them), with the switch off and on. The extra draws go to the spare targets (the next frame draws over them).
 */
const upMs = () => p.evaluate(async () => {
  const { gpuSea } = await import('/src/flight/gpu-sea-draw.js'), { frameOf } = await import('/src/render/gpu/frame.js'), S = gpuSea();
  if (!S || !S.cloudUp) return null;
  const hf = [S.hf, S.hfSpare].filter(Boolean).sort((a, b) => b.w - a.w)[0], gl = S.gl, Fr = frameOf(S.dev), px = new Uint8Array(4), pf = new Float32Array(4);
  if (!hf) return null;
  const draw = (sm) => {
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(S.vao);
    if (sm && S.cloudSoft) {
      gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, hf.fbS); gl.drawBuffers([gl.COLOR_ATTACHMENT0]); gl.viewport(0, 0, hf.w, hf.h);
      gl.useProgram(S.cloudSoft);
      gl.activeTexture(gl.TEXTURE0 + 14); gl.bindTexture(gl.TEXTURE_2D, hf.z);
      gl.activeTexture(gl.TEXTURE0 + 15); gl.bindTexture(gl.TEXTURE_2D, hf.c);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, Fr.write().fb); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]); gl.viewport(0, 0, Fr.w, Fr.h);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.useProgram(S.cloudUp); gl.uniform1i(S.clMode, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, Fr.read().z);
    gl.activeTexture(gl.TEXTURE0 + 15); gl.bindTexture(gl.TEXTURE_2D, sm && S.cloudSoft ? hf.s : hf.c);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  // (a float frame is read as floats)
  const wait = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, Fr.write().fb); if (Fr.colorMode === 'hdr') gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, pf); else gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
  const time = (fn, n = 16, batches = 5) => { fn(); wait(); const ms = []; for (let b = 0; b < batches; b++) { const t = performance.now(); for (let i = 0; i < n; i++) fn(); wait(); ms.push((performance.now() - t) / n); } ms.sort((x, y) => x - y); return +ms[batches >> 1].toFixed(3); };
  const out = { old: time(() => draw(0)), soft: time(() => draw(1)) };
  const whole = (sm) => { window.__cloudSmooth = sm; S.drawCloudL(); };
  out.layersOld = time(() => whole(0), 4, 3); out.layersSoft = time(() => whole(1), 4, 3); out.err = gl.getError();
  window.__cloudSmooth = 1;
  gl.disable(gl.BLEND); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  for (const u of [1, 14, 15]) { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, null); }
  return out;
});
/** Two pictures side by side at 640 x 360 each (the game's 320 x 180 doubled, nearest). */
function pair(a, b) {
  const k = 1.5, cw = (a.w / k) | 0, ch = (a.h / k) | 0, Wd = cw * 2 + 4, out = new Uint8Array(Wd * ch * 4).fill(255);
  [a, b].forEach((im, n) => { for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const s = (((y * k) | 0) * im.w + ((x * k) | 0)) * 4, d = (y * Wd + n * (cw + 4) + x) * 4; out[d] = im.data[s]; out[d + 1] = im.data[s + 1]; out[d + 2] = im.data[s + 2]; out[d + 3] = 255; } });
  return encodePng({ w: Wd, h: ch, data: out });
}

const rows = [];
try {
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&renderer=gpu&system=${SYSTEM}&gpureal=1&gpuframe=1&gpuground=1&gpusea=1&hdrlook=1`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 180000 });
  await p.evaluate(async () => { try { (await import('/src/render/gpu/context.js')).setWarmLimitsForTest(36e5, 9e5, 36e5); } catch { /* fine */ } });
  // the owner's picture: the HIGH preset at 1X (320 x 180), the film's grain and fringes off so the numbers are the clouds'
  await p.evaluate(async (PLAIN) => { const G = await import('/src/render/graphics.js'); for (const [id, v] of Object.entries(G.PRESETS.HIGH)) G.setGfx(id, v); G.setGfx('renderScale', 1); G.setGfx('renderer', 'gpu'); for (const id of ['grain', 'fringes', 'corners']) G.setGfx(id, 0); if (PLAIN) { G.setGfx('bloom', 0); G.setGfx('shafts', false); G.setGfx('dof', false); G.setGfx('aa', 'off'); } }, PLAIN);
  await p.evaluate(HOLD);
  await p.evaluate(() => window.__holdReady);
  await p.waitForTimeout(2500);
  await p.evaluate(() => window.__pilot.devOcean && window.__pilot.devOcean({ mode: 'ground' })).catch(() => null);
  await p.evaluate(async () => { try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 40; P.PREP.nearK = 1; } catch { /* fine */ } });
  let first = true;
  for (const v of VIEWS) {
    await p.evaluate(() => { window.__still = false; window.__stillAt = null; window.__cloudSmooth = 1; window.__wx = { rain: 0, snow: 0, fall: 0, wet: 0, puddle: 0, snowCover: 0, snowCm: 0, overcast: 0 }; });
    await p.evaluate((T) => window.__atMoment(T), T_SHOT);
    await scene({ ...v, fresh: first }); first = false;
    await p.waitForFunction(async ([BODY]) => { let P; try { P = await import('/src/flight/world-prep.js'); } catch { return true; } const b = window.__pilot.session.scene.byId[BODY]; return P.prepState(b).hi; }, [BODY], { timeout: 120000, polling: 500 }).catch(() => console.log('no fine map for', BODY));
    await p.waitForTimeout(REAL ? 3000 : 6000);
    await p.evaluate((T) => window.__atMoment(T), T_SHOT);
    await scene({ ...v, fresh: false });
    await p.evaluate(() => { window.__still = true; window.__stillAt = null; });
    await p.waitForTimeout(REAL ? 1500 : 3000);
    const got = {};
    let mask = null;
    for (const [tag, sm] of [['before', 0], ['after', 1]]) {
      await setSmooth(sm);
      const buf = await p.screenshot();
      fs.writeFileSync(path.join(OUT, `${v.n}-${tag}.png`), buf);
      const ha = await halfAlpha();
      got[tag] = { img: decodePng(buf), ha };
      if (TIME) got[tag].frameMs = await frameMs(10);
    }
    // the mask: the thin cloud where either look has it (each look's opacity box-blurred), so neither is favored
    if (got.before.ha && got.after.ha) {
      const { w, h } = got.before.ha, A = new Float32Array(w * h);
      for (let i = 0; i < A.length; i++) A[i] = 0.5 * (got.before.ha.a[i] + got.after.ha.a[i]);
      mask = edgeMask(A, w, h, 320, 180, false, 0.03, 0.9, got.before ? got.before.ha.far : got.v0.ha.far); // (the game draws its frame top row first: the read rows are the picture's from the top)
    }
    const row = { view: v.n };
    for (const tag of ['before', 'after']) {
      const Y = luma320(got[tag].img);
      row[tag] = mask ? speck(Y, mask) : null;
      if (mask && got[tag].ha && got[tag].ha.pre && got[tag].ha.fw === 320) { const q = speck(Float32Array.from(got[tag].ha.pre), mask); row[tag].preSpeckE = q.speckE; row[tag].preMean = q.mean; } // (the frame before the film's look)
      if (TIME) row[tag].frameMs = got[tag].frameMs;
    }
    if (row.before && row.after && row.before.hf > 0) { row.hfRatio = +(row.after.hf / row.before.hf).toFixed(3); row.speckERatio = +(row.after.speckE / Math.max(row.before.speckE, 1e-9)).toFixed(3); row.speckRatio = row.before.specks > 0 ? +(row.after.specks / row.before.specks).toFixed(3) : null; row.maskPx = row.before.n; }
    if (TIME) row.upsampleMs = await upMs();
    fs.writeFileSync(path.join(OUT, `${v.n}-pair.png`), pair(got.before.img, got.after.img));
    console.log(' ', v.n, JSON.stringify(row));
    rows.push(row);
  }
  await p.evaluate(() => { window.__still = false; delete window.__cloudSmooth; });
  if (JSON_OUT) fs.writeFileSync(path.resolve(JSON_OUT), JSON.stringify({ realGpu: REAL, system: SYSTEM, body: BODY, T: T_SHOT, rows }, null, 1));
} finally { await browser.close(); srv.close(); }
