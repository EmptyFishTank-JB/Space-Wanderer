// The clouds' ten genera in three layers (src/flight/weather.js, gpu-cloud-layers-glsl.js) in the real game (index.html in headless Chromium on the card, SwiftShader here), as pictures and numbers.
//   node tools/cloud-layers-shots.mjs [--out docs/worlds/clouds] [--worlds earth1:mw1:-1.-7.3.2:p4,earth2:mw1:6.-4.6.4:p2] --set <name>[,<name>...] [--look layers|low|sheet] [--json file]
// Sets: probe (one picture from --pose lat,lon(deg),alt km,heading deg,pitch deg --sun elevation), descent (orbit to the ground at a spot with every layer), gallery (one picture a genus at the spot the
// weather field says it dominates), oro (a range with clouds banking on one side), front (a system from orbit), entry (flying into a cumulus, frame differences), handoff (305/295 km and the 120/20 km
// crossfade), perf (ms a frame, layers against the old deck and the sheet).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'worlds', 'clouds')));
const WORLDS = opt('--worlds', 'earth1:mw1:-1.-7.3.2:p4,earth2:mw1:6.-4.6.4:p2').split(',').map((s) => { const [name, ...r] = s.split(':'); return { name, body: r.pop(), system: r.join(':') }; });
const SETS = opt('--set', 'probe').split(','), EXTRA_Q = opt('--q', ''); // (--q '&wxhash=2': more of the page's address, e.g. the noise before round 2 for a comparison: docs/engine/d3d-shaders.md)
const LOOK = opt('--look', 'layers'), LOOKURL = { layers: '', low: '&cloudlayers=low', sheet: '&cloud3d=0', lowq: '&cloud3d=low' };
const W = +opt('--w', '960'), H = +opt('--h', '540');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
fs.mkdirSync(OUT, { recursive: true });
let opened = '';
const ctx = await browser.newContext({ viewport: { width: W, height: H } });
await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
let p = null;
const freshPage = async () => {
  if (p) await p.close().catch(() => {});
  p = await ctx.newPage(); opened = '';
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text()) || m.type() === 'warning' && /cloud|shader/i.test(m.text()) || /shader|compile/i.test(m.text())) console.log('console:', m.text().slice(0, 1500)); });
};

const open = async (w, extra = '') => {
  if (opened === w.name + extra) return;
  opened = w.name + extra;
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${w.system}&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1${LOOKURL[LOOK] || ''}${extra}${EXTRA_Q}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
  await p.evaluate(async () => { try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 40; P.PREP.nearK = 1; } catch { /* fine */ } });
  await p.evaluate(async () => { const { SpaceRenderer } = await import('/src/flight/render.js'), P = SpaceRenderer.prototype; if (!P.__count) { P.__count = true; window.__frames = 0; const f0 = P.render; P.render = function (...a) { window.__frames++; window.__rend = this; return f0.apply(this, a); }; } });
};
const frames = (n) => p.evaluate(async (n) => { const goal = window.__frames + n; await new Promise((ok) => { const t = () => (window.__frames >= goal ? ok() : setTimeout(t, 60)); t(); }); }, n);
/** The sun's elevation (the dot of up and the star's direction) at a lat/lon (deg). */
const sunAt = (BODY, lat, lon) => p.evaluate(async ([BODY, lat, lon]) => { const W = await import('/src/flight/world3d.js'), V = W.v3, body = window.__pilot.session.scene.byId[BODY]; const n = W.atLatLon(body, lat * Math.PI / 180, lon * Math.PI / 180); return V.dot(n, W.toBody(body, V.norm(V.mul(body.c, -1)))); }, [BODY, lat, lon]);
/** The free camera at lat/lon (deg), alt km over the ground, heading (deg from north), pitch (deg, up positive). */
const pose = (BODY, lat, lon, alt, head, pitch, sunOff = 0, back = 0) => p.evaluate(async ([BODY, lat, lon, alt, head, pitch, sunOff, back]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], sh = pl.session.ship, V = W.v3;
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  if (!pl.session.fcam) pl.enterFreeCam();
  let n = W.atLatLon(body, lat * Math.PI / 180, lon * Math.PI / 180);
  if (back) { // (the camera `back` km behind the spot along the reverse of the heading)
    const ax = body.basis[2], e0 = V.norm(V.cross(ax, n)), n0 = V.cross(n, e0), hh = (head === 'sun' ? 0 : head) * Math.PI / 180, d = V.add(V.mul(n0, Math.cos(hh)), V.mul(e0, Math.sin(hh))), a = back / body.R;
    n = V.norm(V.add(V.mul(n, Math.cos(a)), V.mul(d, -Math.sin(a))));
  }
  const east = V.norm(V.cross(body.basis[2], n)), north = V.cross(n, east), h = (head === 'sun' ? 0 : head) * Math.PI / 180, pi = (pitch === 'sun' ? 0 : pitch) * Math.PI / 180;
  const P = V.mul(n, body.R + Math.max(0, W.relief(body, n)) + alt);
  let hd = V.add(V.mul(north, Math.cos(h)), V.mul(east, Math.sin(h))), pit = pi;
  if (head === 'sun' || pitch === 'sun') { const Lb = W.toBody(body, V.norm(V.mul(body.c, -1))), up = V.dot(Lb, n), Lh = V.sub(Lb, V.mul(n, up)); if (head === 'sun') hd = V.norm(Lh); if (pitch === 'sun') pit = Math.asin(Math.max(-1, Math.min(1, up))) + (sunOff || 0) * Math.PI / 180; }
  const look = V.norm(V.add(V.mul(hd, Math.cos(pit)), V.mul(n, Math.sin(pit))));
  const rr = V.norm(V.cross(look, n)), uu = V.cross(rr, look), fc = pl.session.fcam;
  Object.assign(fc, { p: V.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, V.cross(look, uu)), u: W.fromBody(body, uu), hud: false, note: null });
  sh.p = V.add(P, V.mul(rr, 1.5)); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false;
}, [BODY, lat, lon, alt, head, pitch, sunOff, back]);
const shot = async (file, settle = 3) => { await frames(settle); const buf = await p.screenshot(); fs.writeFileSync(path.join(OUT, file), buf); return buf; };
/** The weather field on the card (GpuSea.debugWeather): a grid of the genera's cover over a lat/lon box, deg. */
const wxGrid = (BODY, lat0, lat1, lon0, lon1, nx, ny, sun = 0.7) => p.evaluate(async ([lat0, lat1, lon0, lon1, nx, ny, sun]) => { const { gpuSea } = await import('/src/flight/gpu-sea-draw.js'), S = gpuSea(); return S && S.debugWeather ? Array.from(S.debugWeather(lat0, lat1, lon0, lon1, nx, ny, sun)) : null; }, [lat0, lat1, lon0, lon1, nx, ny, sun]);
const lumaDiff = (a, b, x0 = 0, x1 = 1, y0 = 0, y1 = 1) => p.evaluate(async ([a, b, x0, x1, y0, y1]) => {
  let bw = 0, bh = 0; const load = async (x) => { const bm = await createImageBitmap(await (await fetch('data:image/png;base64,' + x)).blob()); bw = bm.width; bh = bm.height; const c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0); return g.getImageData(0, 0, bm.width, bm.height).data; };
  const A = await load(a), B = await load(b); let s = 0, mx = 0, n = 0;
  for (let i = 0; i < A.length; i += 4) { const px = (i / 4) % bw, py = ((i / 4) / bw) | 0; if (px < x0 * bw || px >= x1 * bw || py < y0 * bh || py >= y1 * bh) continue; const d = Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]); s += d / 3; if (d / 3 > mx) mx = d / 3; n++; }
  return { mean: +(s / n).toFixed(3), max: +mx.toFixed(1) };
}, [a.toString('base64'), b.toString('base64'), x0, x1, y0, y1]);
/** The sun's elevation at many lat/lon (deg) at once. */
const sunMany = (BODY, pts) => p.evaluate(async ([BODY, pts]) => { const W = await import('/src/flight/world3d.js'), V = W.v3, body = window.__pilot.session.scene.byId[BODY], Lb = W.toBody(body, V.norm(V.mul(body.c, -1))); return pts.map(([lat, lon]) => V.dot(W.atLatLon(body, lat * Math.PI / 180, lon * Math.PI / 180), Lb)); }, [BODY, pts]);
/** The weather grid of the whole world (cached a page): { g, nx, ny, lat0, lat1, cell(i, j), at(lat, lon) } at the sun height 0.7. Cells are 16 numbers (GpuSea.debugWeather). */
const gridCache = {};
const grid = async (w, nx = 144, ny = 56, lat0 = -70, lat1 = 70) => {
  const key = `${opened}:${nx}:${ny}`;
  if (!gridCache[key]) { const g = await wxGrid(w.body, lat0, lat1, 0, 360, nx, ny, 0.7); gridCache[key] = { g, nx, ny, lat0, lat1, cell: (i, j) => g.slice((j * nx + i) * 16, (j * nx + i) * 16 + 16), latOf: (j) => lat0 + ((j + 0.5) / ny) * (lat1 - lat0), lonOf: (i) => ((i + 0.5) / nx) * 360 }; }
  return gridCache[key];
};
/** The best cells of the grid by score(v, i, j) (a number, or <= 0 to skip), in daylight near `sun` (+-tol), as { lat, lon, score, sun, v }. */
const spots = async (w, score, { sun = 0.7, tol = 0.15, n = 3, sep = 12 } = {}) => {
  const G = await grid(w), cand = [];
  for (let j = 2; j < G.ny - 2; j++) for (let i = 0; i < G.nx; i++) { const v = G.cell(i, j), sc = score(v, i, j, G); if (sc > 0) cand.push({ lat: G.latOf(j), lon: G.lonOf(i), score: sc, v }); }
  cand.sort((a, b) => b.score - a.score);
  const top = cand.slice(0, 400), suns = top.length ? await sunMany(w.body, top.map((q) => [q.lat, q.lon])) : [];
  const out = [];
  top.forEach((q, k) => { q.sun = suns[k]; if (Math.abs(q.sun - sun) <= tol && out.every((o) => Math.hypot(o.lat - q.lat, (o.lon - q.lon) * Math.cos(q.lat * Math.PI / 180)) > sep)) out.push(q); });
  return out.slice(0, n);
};
/** Pictures (files in OUT) as one strip: rows [{ label: [a, b], files: [...], captions: [...] }], each cell scaled to `cw` wide. */
const strip = async (name, rows, cw = 320) => {
  const ch = Math.round((cw * H) / W);
  const data = rows.map((r) => ({ ...r, b64: r.files.map((f) => fs.readFileSync(path.join(OUT, f)).toString('base64')) }));
  const b64 = await p.evaluate(async ([data, cw, ch]) => {
    const NC = Math.max(...data.map((r) => r.b64.length)), c = new OffscreenCanvas(NC * cw + 120, ch * data.length), g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.font = '13px sans-serif';
    for (let r = 0; r < data.length; r++) {
      g.fillStyle = '#ddd'; g.fillText(data[r].label[0], 6, r * ch + 22); g.fillText(data[r].label[1] || '', 6, r * ch + 40);
      for (let k = 0; k < data[r].b64.length; k++) { const bm = await createImageBitmap(await (await fetch('data:image/png;base64,' + data[r].b64[k])).blob()); g.drawImage(bm, 120 + k * cw, r * ch, cw, ch); g.fillStyle = '#f0c040'; g.fillText(data[r].captions[k] || '', 124 + k * cw, r * ch + ch - 6); }
    }
    const b = await c.convertToBlob({ type: 'image/png' }), u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s);
  }, [data, cw, ch]);
  fs.writeFileSync(path.join(OUT, name), Buffer.from(b64, 'base64'));
};
const ms = (n = 8) => p.evaluate(async (n) => { const f0 = window.__frames, t0 = performance.now(); await new Promise((ok) => { const t = () => (window.__frames >= f0 + n ? ok() : setTimeout(t, 20)); t(); }); return (performance.now() - t0) / (window.__frames - f0); }, n);
export { };
/** The mean luma of a picture's middle part (a cloud in the way is bright against the blue sky). */
const lumaMean = (a, x0 = 0.35, x1 = 0.65, y0 = 0.35, y1 = 0.65) => p.evaluate(async ([a, x0, x1, y0, y1]) => {
  const bm = await createImageBitmap(await (await fetch('data:image/png;base64,' + a)).blob()), c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0);
  const d = g.getImageData(Math.floor(x0 * bm.width), Math.floor(y0 * bm.height), Math.floor((x1 - x0) * bm.width), Math.floor((y1 - y0) * bm.height)).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; return s / (d.length / 4);
}, [a.toString('base64'), x0, x1, y0, y1]);
const ctxo = { lumaMean, strip, grid, spots, sunMany, get p() { return p; }, open, frames, sunAt, pose, shot, wxGrid, lumaDiff, ms, OUT, W, H, fs, path, args, opt, WORLDS, LOOK };

try {
  await freshPage();
  for (const set of SETS) {
    const mod = path.join(ROOT, 'tools', 'cloud-sets', `${set}.mjs`);
    if (!fs.existsSync(mod)) { console.log('no such set:', set); continue; }
    const { run } = await import(pathToFileURL(mod).href);
    for (let attempt = 0; attempt < 2; attempt++) {
      try { await run(ctxo); break; } catch (e) { console.log(`set ${set} failed (attempt ${attempt + 1}):`, String(e.message || e).split('\n')[0]); await freshPage(); }
    }
  }
} finally { await browser.close(); srv.close(); }
