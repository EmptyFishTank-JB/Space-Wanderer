// A continuous descent from the world's switch height (300 km) to the ground (2 m), in the real game (index.html in headless Chromium on the card, SwiftShader here), as a log-spaced run of
// frames over one coast, and the numbers that say whether detail comes in smoothly: the difference between each frame and the next (the coarse one, a 16-pixel block's mean: a ring or a level
// that pops shows as a spike over the frames either side; the fine one, a pixel's), a contact sheet, and the chart of the diffs. "before" is ?seamless=0 (--look old), "after" the default.
//   node tools/near-descent.mjs [--out docs/worlds/near/seamless] [--look new|old] [--worlds earth1:mw1:-1.-7.3.2:p4,...] [--frames 40] [--sheet 40] [--from 1.05] [--to 0.002]
//        [--close] (the three close shots, 500 m, 50 m and 5 m from a low angle; --closes 500,50,5 the heights in meters, --closepitch, --glide heights back, --tag name) [--spot city] (the world's city, if it has one) [--json file] [--keep] (keep every frame as a PNG)
//   -> <out>/<world>-descent-<look>.png (the contact sheet), <out>/<world>-diff-<look>.json, <out>/<world>-close-<m>-<look>.png
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'worlds', 'near', 'seamless'))), LOOK = opt('--look', 'new'), N = +opt('--frames', 40), SHEET = +opt('--sheet', 40);
const FROM = +opt('--from', 1.05), TO = +opt('--to', 0.002), KEEP = args.includes('--keep'), CLOSE = args.includes('--close'), VW = +opt('--w', 640), VH = +opt('--h', 360);
const EXTRA = opt('--url', ''), SPOT = opt('--spot', ''), CLOSES = opt('--closes', '500,50,5').split(',').map(Number), CPITCH = +opt('--closepitch', 0.05), CGLIDE = +opt('--glide', 0), TAG = opt('--tag', 'close');
const WORLDS = opt('--worlds', 'earth1:mw1:-1.-7.3.2:p4,rocky1:mw1:4.-7.1.3:p1,icy1:mw1:6.-4.6.4:p9').split(',').map((s) => { const [name, ...r] = s.split(':'); return { name, body: r.pop(), system: r.join(':') }; });
// (the eye's pitch down by the height, km: high up it looks out over the coast, near the ground along it; and the glide: how far back of the spot it is, in heights)
const PITCHES = [[300, 0.62], [100, 0.5], [20, 0.38], [2, 0.26], [0.03, 0.06], [0.002, 0.05]];
const pitchAt = (km) => { for (let i = 0; i < PITCHES.length - 1; i++) { const [a, pa] = PITCHES[i], [b, pb] = PITCHES[i + 1]; if (km <= a && km >= b) { const t = Math.log(a / km) / Math.log(a / b); return pa + (pb - pa) * t; } } return km > 300 ? 0.62 : 0.05; };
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
const ctx = await browser.newContext({ viewport: { width: VW, height: VH } });
// (the film grain off, unless --film: it moves from frame to frame and would drown what a difference between two pictures is looking for)
const FILM = args.includes('--film') ? '1' : '0';
await ctx.addInitScript((film) => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.filmLook', film); } catch { /* fine */ } }, FILM);
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.type() === 'error' || /shader|near ground/i.test(m.text())) console.log('console:', m.text().slice(0, 400)); });

const findSpot = (BODY) => p.evaluate(async ([BODY, SPOT]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, body = pl.session.scene.byId[BODY], V = W.v3;
  const Lb = W.toBody(body, V.norm(V.mul(body.c, -1)));
  const km = (d) => d / body.R, mv = (n, t, d) => V.norm(V.add(V.mul(n, Math.cos(km(d))), V.mul(t, Math.sin(km(d)))));
  let best = null;
  const city = SPOT === 'city' && (body.flats || []).find((f) => f.city);
  if (city) { const n = V.norm(city.n), east = V.norm(V.cross([0, 1, 0], n)); best = { n, head: V.norm(V.cross(n, east)), coast: null }; }
  for (let li = 0; li < 28 && !best && body.seas; li++) for (let k = 0; k < 360 && !best; k++) {
    const lat = [0.35, 0.2, 0.5, 0.05, -0.15, 0.7, -0.35, 0.85, -0.55][li % 9] + Math.floor(li / 9) * 0.013, lon = (k / 360) * 2 * Math.PI, n = W.atLatLon(body, lat, lon);
    if (Math.abs(V.dot(n, Lb) - 0.6) > 0.12 || W.wetAt(body, n)) continue;
    const east = V.norm(V.cross([0, 1, 0], n));
    for (let a = 0; a < 8 && !best; a++) {
      const t = V.norm(V.add(V.mul(east, Math.cos(a * 0.785)), V.mul(V.cross(n, east), Math.sin(a * 0.785))));
      if (!W.wetAt(body, mv(n, t, 40))) continue;
      let lo = 0, hi = 40; for (let q = 0; q < 14; q++) { const m = (lo + hi) / 2; if (W.wetAt(body, mv(n, t, m))) hi = m; else lo = m; }
      if (lo < 12) continue;
      const spot = mv(n, t, lo - 9); if (W.wetAt(body, spot)) continue;
      best = { n: spot, head: V.norm(V.sub(t, V.mul(spot, V.dot(t, spot)))), coast: lo };
    }
  }
  if (!best) for (let k = 0; k < 720; k++) { const lon = (k / 720) * 2 * Math.PI, n = W.atLatLon(body, 0.3, lon); if (Math.abs(V.dot(n, Lb) - 0.6) < 0.05) { const east = V.norm(V.cross([0, 1, 0], n)); best = { n, head: V.norm(V.add(V.mul(east, 0.8), V.mul(V.cross(n, east), 0.6))), coast: null }; break; } }
  window.__spot = best;
  return best && { coast: best.coast, R: body.R };
}, [BODY, SPOT]);

/** The free camera `km` over the ground, a glide of `glide` heights back of the spot, `pitch` rad down along its heading; low down, the ship parked on the ground behind it. */
const put = (BODY, km, pitch, glide) => p.evaluate(async ([BODY, km, pitch, glide]) => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], sh = pl.session.ship, V = W.v3;
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  if (!pl.session.fcam) pl.enterFreeCam();
  const { n, head } = window.__spot, sw = Math.min(300, body.R * 0.08), alt = typeof km === 'string' ? sw * Number(km.split('*')[1]) : km;
  const fwd = V.norm(V.sub(head, V.mul(n, V.dot(head, n)))), ang = Math.min(0.2, alt * glide / body.R), ne = V.norm(V.add(V.mul(n, Math.cos(ang)), V.mul(fwd, -Math.sin(ang))));
  const P = V.mul(ne, body.R + W.relief(body, ne) + alt);
  const look = V.norm(V.add(V.mul(fwd, Math.cos(pitch)), V.mul(ne, -Math.sin(pitch))));
  const lk = V.norm(V.sub(look, V.mul(ne, 0))), rr = V.norm(V.cross(lk, ne)), uu = V.cross(rr, lk), fc = pl.session.fcam;
  Object.assign(fc, { p: V.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, lk), r: W.fromBody(body, V.cross(lk, uu)), u: W.fromBody(body, uu), hud: false, note: null });
  if (alt >= 0.5) { sh.p = V.add(P, V.mul(rr, 1.5)); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false; }
  else { const far = V.norm(V.add(V.add(ne, V.mul(fwd, -0.4 / body.R)), V.mul(rr, 0.3 / body.R))); sh.gear = true; C.placeOnGround(sc, sh, body.id, far, head); sh.v = [0, 0, 0]; }
  return { alt: +alt.toFixed(4), sw: +sw.toFixed(1) };
}, [BODY, km, pitch, glide]);

const frames = (n) => p.evaluate(async (n) => {
  const { SpaceRenderer } = await import('/src/flight/render.js'), P = SpaceRenderer.prototype;
  if (!P.__count) { P.__count = true; window.__frames = 0; const f0 = P.render; P.render = function (...a) { window.__frames++; return f0.apply(this, a); }; }
  const goal = window.__frames + n;
  await new Promise((ok) => { const t = () => (window.__frames >= goal ? ok() : setTimeout(t, 50)); t(); });
}, n);

/** Differences between consecutive PNGs (base64): the mean absolute luma difference of the whole picture (fine), and of its 16-pixel blocks' means (coarse: shape, shading and color, not grain). */
const diffs = (pngs) => p.evaluate(async (pngs) => {
  const load = async (b64) => { const bm = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob()); const c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0); const d = g.getImageData(0, 0, bm.width, bm.height).data, w = bm.width, h = bm.height; const L = new Float32Array(w * h); for (let i = 0; i < w * h; i++) L[i] = 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]; return { L, w, h }; };
  const blocks = (im, B) => { const bw = Math.floor(im.w / B), bh = Math.floor(im.h / B), o = new Float32Array(bw * bh); for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { let s = 0; for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) s += im.L[(y * B + j) * im.w + x * B + i]; o[y * bw + x] = s / (B * B); } return o; };
  let prev = null, prevB = null, prevB4 = null; const out = [];
  for (const b of pngs) {
    const im = await load(b), B = blocks(im, 16), B4 = blocks(im, 4);
    if (prev) { let f = 0; for (let i = 0; i < im.L.length; i++) f += Math.abs(im.L[i] - prev.L[i]); let c = 0; for (let i = 0; i < B.length; i++) c += Math.abs(B[i] - prevB[i]); let c4 = 0; for (let i = 0; i < B4.length; i++) c4 += Math.abs(B4[i] - prevB4[i]); const bd = []; for (let i = 0; i < B.length; i++) bd.push(Math.abs(B[i] - prevB[i])); bd.sort((x, y) => x - y); out.push({ fine: f / im.L.length, mid: c4 / B4.length, coarse: c / B.length, peak: bd[bd.length - 1], p99: bd[Math.floor(bd.length * 0.99)] }); }
    prev = im; prevB = B; prevB4 = B4;
  }
  return out;
}, pngs);

/** A contact sheet of the frames (thumbnails, labeled), as base64. */
const sheet = (pngs, labels, cols) => p.evaluate(async ([pngs, labels, cols]) => {
  const tw = 240, th = 135, rows = Math.ceil(pngs.length / cols), c = new OffscreenCanvas(cols * tw, rows * th), g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.font = '11px sans-serif';
  for (let i = 0; i < pngs.length; i++) {
    const bm = await createImageBitmap(await (await fetch('data:image/png;base64,' + pngs[i]) ).blob()), x = (i % cols) * tw, y = Math.floor(i / cols) * th;
    g.drawImage(bm, x, y, tw, th); g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x, y + th - 14, 78, 14); g.fillStyle = '#f0c040'; g.fillText(labels[i], x + 3, y + th - 3);
  }
  const b = await c.convertToBlob({ type: 'image/png' }), u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s);
}, [pngs, labels, cols]);

const results = {};
try {
  for (const w of WORLDS) {
    await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${w.system}&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1${LOOK === 'old' ? '&seamless=0' : ''}${EXTRA}`);
    await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 90000 });
    await p.waitForTimeout(2500);
    await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
    await p.evaluate(async () => { try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 40; P.PREP.nearK = 1; } catch { /* (before world-prep.js) */ } });
    // (no weather: the clouds move between frames, and what is measured is the ground's)
    await p.evaluate(async ([BODY]) => { const S = await import('/src/flight/sea-draw.js'), C = await import('/src/render/celestial.js'), body = window.__pilot.session.scene.byId[BODY], K = S.cloudsOf(body, C.bodyTexture(body.b, body.texSeed)); K.C = null; K.cu = 0; K.storm = null; }, [w.body]).catch(() => {});
    const spot = await findSpot(w.body);
    console.log(w.name, LOOK, 'spot', JSON.stringify(spot));
    if (!spot) continue;
    const first = await put(w.body, 'x*1.05'.replace('x', '300'), 0.62, 1.5);
    await put(w.body, `switch*${FROM}`, 0.62, 1.5);
    await p.waitForFunction(async ([BODY]) => { let P; try { P = await import('/src/flight/world-prep.js'); } catch { return true; } const b = window.__pilot.session.scene.byId[BODY]; return P.prepState(b).hi || (b.b.type === 'gas_giant'); }, [w.body], { timeout: 120000, polling: 500 }).catch(() => console.log('no fine map for', w.body));
    await frames(8);
    const sw = first.sw, from = sw * FROM, pngs = [], alts = [];
    if (!CLOSE) {
      for (let i = 0; i < N; i++) {
        const alt = from * (TO / from) ** (i / (N - 1)), r = await put(w.body, alt, pitchAt(alt), 1.5);
        await frames(2);
        const png = (await p.screenshot()).toString('base64');
        pngs.push(png); alts.push(r.alt);
        if (KEEP) fs.writeFileSync(path.join(OUT, `${w.name}-f${String(i).padStart(3, '0')}-${LOOK}.png`), Buffer.from(png, 'base64'));
      }
      const d = await diffs(pngs);
      results[w.name] = { alts, diffs: d };
      fs.writeFileSync(path.join(OUT, `${w.name}-diff-${LOOK}.json`), JSON.stringify({ world: w.name, look: LOOK, alts, diffs: d }));
      // (the contact sheet: SHEET frames, evenly)
      const pick = [...Array(Math.min(SHEET, N)).keys()].map((k) => Math.round((k * (N - 1)) / (Math.min(SHEET, N) - 1)));
      const lab = pick.map((k) => (alts[k] >= 1 ? `${alts[k].toFixed(alts[k] > 20 ? 0 : 1)} km` : `${(alts[k] * 1000).toFixed(alts[k] * 1000 > 20 ? 0 : 1)} m`));
      fs.writeFileSync(path.join(OUT, `${w.name}-descent-${LOOK}.png`), Buffer.from(await sheet(pick.map((k) => pngs[k]), lab, 8), 'base64'));
      const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1], worst = (key) => { let m = 0, at = 0; for (let i = 0; i < d.length; i++) { const nb = []; for (let k = Math.max(0, i - 3); k <= Math.min(d.length - 1, i + 3); k++) if (k !== i) nb.push(d[k][key]); const s = d[i][key] / Math.max(0.05, med(nb)); if (s > m) { m = s; at = i; } } return { ratio: +m.toFixed(2), at, alt: alts[at + 1] }; };
      console.log(`${w.name} ${LOOK}: coarse spike ${JSON.stringify(worst('coarse'))} mid spike ${JSON.stringify(worst('mid'))} mean coarse ${(d.reduce((s, v) => s + v.coarse, 0) / d.length).toFixed(2)}`);
    } else {
      for (const m of CLOSES) {
        const r = await put(w.body, m / 1000, CPITCH, CGLIDE);
        await frames(4);
        const file = path.join(OUT, `${w.name}-${TAG}-${m}m-${LOOK}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file), JSON.stringify(r));
      }
    }
  }
} finally { await browser.close(); srv.close(); }
if (opt('--json', '')) fs.writeFileSync(path.resolve(opt('--json', '')), JSON.stringify(results));
