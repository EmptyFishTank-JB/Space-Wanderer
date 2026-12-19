// The handoff from the world's ball to the near mesh (min(300 km, 8% of the radius) over the ground), as pairs of pictures in the real game (index.html in headless Chromium on the card, SwiftShader
// here): the same ground target seen from 320, 305, 295 and 280 km (a share of the switch height), by day, at low sun and at dusk, "before" (?nearair=0: the mesh as it was, the processor's own haze
// and light) and "after" (the mesh with the ball's aerial perspective and light). The eye slides along the line of sight so the same ground stays in the middle of the picture at every height.
// Prints the mean and the spread (std of the luma) of the land and of the sea in the middle of the picture (the same pixels in every picture of a case: the mask from the ball's picture at 305 km),
// and the step across the switch (the mesh at 295 against the ball at 305) per case.
//   node tools/near-handoff.mjs [--out docs/worlds/near/handoff] [--worlds earth1:mw1:-1.-7.3.2:p4,...] [--suns day,low,dusk] [--looks old,new] [--full day] [--json file]
//   -> <out>/<world>-strip.png (one per world: a row a sun and look, the four heights across), <out>/<world>-<sun>-<look>-<height>.png for the suns in --full (305 and 295 km only)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'worlds', 'near', 'handoff')));
const WORLDS = opt('--worlds', 'earth1:mw1:-1.-7.3.2:p4,earth2:mw1:6.-4.6.4:p2,rocky1:mw1:4.-7.1.3:p1,icy1:mw1:6.-4.6.4:p9').split(',').map((s) => { const [name, ...r] = s.split(':'); return { name, body: r.pop(), system: r.join(':') }; });
// (the star's elevation as the dot of the up and the sun's direction: day, low sun, dusk)
const SUNS = { day: 0.75, low: 0.3, dusk: 0.06 };
const SUNLIST = opt('--suns', 'day,low,dusk').split(',');
const LOOKS = opt('--looks', 'old,new').split(',');
const FULL = opt('--full', 'day').split(',');
const HEIGHTS = [320, 305, 295, 280]; // (km at a 300 km switch; scaled by the world's own switch height)
const PITCH = 0.62;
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
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.type() === 'error' || /shader|compile|near ground/i.test(m.text())) console.log('console:', m.text().slice(0, 600)); });

/** A spot on land `sun` (the dot of up and the star's direction) with the sea ahead (the heading toward it), a few km inland of the coast; none of the sea on a world without: any land at the sun. */
const findSpot = (BODY, sun) => p.evaluate(async ([BODY, sun]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, body = pl.session.scene.byId[BODY], V = W.v3;
  const Lb = W.toBody(body, V.norm(V.mul(body.c, -1)));
  const km = (d) => d / body.R, mv = (n, t, d) => V.norm(V.add(V.mul(n, Math.cos(km(d))), V.mul(t, Math.sin(km(d)))));
  let best = null;
  if (body.seas) {
    for (let li = 0; li < 28 && !best; li++) for (let k = 0; k < 360 && !best; k++) {
      const lat = [0.35, 0.2, 0.5, 0.05, -0.15, 0.7, -0.35, 0.85, -0.55][li % 9] + Math.floor(li / 9) * 0.013, lon = (k / 360) * 2 * Math.PI, n = W.atLatLon(body, lat, lon);
      if (Math.abs(V.dot(n, Lb) - sun) > 0.06 || W.wetAt(body, n)) continue;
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
  }
  if (!best) {
    for (let k = 0; k < 720 && !best; k++) for (const lat of [0.3, -0.3, 0.6, -0.6, 0.1]) {
      const lon = (k / 720) * 2 * Math.PI, n = W.atLatLon(body, lat, lon);
      if (Math.abs(V.dot(n, Lb) - sun) < 0.03) { const east = V.norm(V.cross([0, 1, 0], n)); best = { n, head: V.norm(V.add(V.mul(east, 0.8), V.mul(V.cross(n, east), 0.6))), coast: null }; break; }
    }
  }
  window.__spot = best;
  return best && { coast: best.coast, R: body.R, sun: +V.dot(best.n, Lb).toFixed(2) };
}, [BODY, sun]);

/** The free camera `alt` km over the ground, looking `pitch` down at the spot's ground: the eye slides along the line of sight with the height, so the same ground is in the middle. */
const put = (BODY, kind, pitch) => p.evaluate(async ([BODY, kind, pitch]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], sh = pl.session.ship, V = W.v3;
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  if (!pl.session.fcam) pl.enterFreeCam();
  const { n, head } = window.__spot, sw = Math.min(300, body.R * 0.08), alt = sw * kind / 300;
  const tp = V.mul(n, body.R + W.relief(body, n)), fwd = V.norm(V.sub(head, V.mul(n, V.dot(head, n))));
  const back = alt / Math.tan(pitch), ang = back / body.R, ne = V.norm(V.add(V.mul(n, Math.cos(ang)), V.mul(fwd, -Math.sin(ang))));
  const P = V.add(V.mul(ne, body.R + W.relief(body, ne) + alt), [0, 0, 0]);
  const look = V.norm(V.sub(tp, P)), rr = V.norm(V.cross(look, ne)), uu = V.cross(rr, look), fc = pl.session.fcam;
  Object.assign(fc, { p: V.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, V.cross(look, uu)), u: W.fromBody(body, uu), hud: false, note: null });
  sh.p = V.add(P, V.mul(rr, 1.5)); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false;
  return { alt: +alt.toFixed(1), sw: +sw.toFixed(1) };
}, [BODY, kind, pitch]);

/** Land (0), sea (1) or sky (-1) under every 6th pixel (160 x 90) of the picture the camera now takes, by the game's own wetAt on the sphere the ray meets. */
const maskOf = (BODY) => p.evaluate(async ([BODY]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, body = pl.session.scene.byId[BODY], V = W.v3, fc = pl.session.fcam, Wd = 960, Ht = 540, F = Wd / 2 / Math.tan(1.25 / 2);
  const o = V.sub(fc.p, body.c), out = [];
  for (let j = 0; j < 90; j++) for (let i = 0; i < 160; i++) {
    const px = i * 6 + 3, py = j * 6 + 3, x = (px - Wd / 2) / F, y = -(py - Ht / 2) / F, d = V.norm(V.add(fc.f, V.add(V.mul(fc.r, x), V.mul(fc.u, y))));
    const b = V.dot(o, d), c = V.dot(o, o) - body.R * body.R, disc = b * b - c;
    if (disc < 0) { out.push(-1); continue; }
    const t = -b - Math.sqrt(disc); if (t < 0) { out.push(-1); continue; }
    out.push(W.wetAt(body, W.toBody(body, V.norm(V.add(o, V.mul(d, t))))) ? 1 : 0);
  }
  return out;
}, [BODY]);

/** The numbers of a case's four pictures (base64 PNGs): the mask from the ball's at the second height, the mean RGB and the luma's spread of the land and of the sea in the middle of the picture; the 320 x 180 cells. */
const measure = (pngs, mask) => p.evaluate(async ([pngs, mask]) => {
  const load = async (b64) => { const bm = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob()); const c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0); return { c, g, w: bm.width, h: bm.height, d: g.getImageData(0, 0, bm.width, bm.height).data }; };
  const ims = []; for (const b of pngs) ims.push(await load(b));
  const { w, h } = ims[0], x0 = Math.floor(w * 0.25), x1 = Math.floor(w * 0.75), y0 = Math.floor(h * 0.3), y1 = Math.floor(h * 0.7);
  // the sea from the land: the game's own wetAt under each pixel (maskOf), a cell 6 pixels square; -1 where the pixel misses the ground
  // (eroded by 3 cells: the ball's shore and the mesh's are not the same line, and a pixel beside the other's coast would be measured against the wrong ground)
  const cls = new Int8Array(w * h).fill(-1), MW = 160; let nL = 0, nS = 0;
  const at = (i, j) => (i < 0 || j < 0 || i >= MW || j >= 90 ? -1 : mask[j * MW + i]);
  const inner = (i, j) => { const m = at(i, j); if (m < 0) return -1; for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) if (at(i + di, j + dj) !== m) return -1; return m; };
  const eroded = new Int8Array(MW * 90); for (let j = 0; j < 90; j++) for (let i = 0; i < MW; i++) eroded[j * MW + i] = inner(i, j);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const m = eroded[((y / 6) | 0) * MW + ((x / 6) | 0)]; cls[y * w + x] = m; if (m === 0) nL++; else if (m === 1) nS++; }
  const tot = nL + nS, two = nL > 0.04 * tot && nS > 0.04 * tot;
  const out = [];
  for (const im of ims) {
    const acc = [0, 1].map(() => ({ n: 0, r: 0, g: 0, b: 0, l: 0, l2: 0 }));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const k = cls[y * w + x]; if (k < 0) continue;
      const a = acc[two ? k : 0], i = (y * w + x) * 4, r = im.d[i], g = im.d[i + 1], b = im.d[i + 2], l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      a.n++; a.r += r; a.g += g; a.b += b; a.l += l; a.l2 += l * l;
    }
    const sum = (a) => a.n ? { n: a.n, rgb: [a.r, a.g, a.b].map((v) => Math.round(v / a.n)), sd: +Math.sqrt(Math.max(0, a.l2 / a.n - (a.l / a.n) ** 2)).toFixed(1) } : null;
    out.push({ land: sum(acc[0]), sea: two ? sum(acc[1]) : null });
  }
  // the 320 x 180 cells, as PNGs
  const cells = [];
  for (const im of ims) { const c = new OffscreenCanvas(320, 180), g = c.getContext('2d'); g.drawImage(im.c, 0, 0, 320, 180); const b = await c.convertToBlob({ type: 'image/png' }); const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); cells.push(btoa(s)); }
  return { stats: out, two, cells };
}, [pngs, mask]);

/** A strip: rows of cells (base64 PNGs, 320 x 180) with a label a row, as one PNG. */
const strip = (rows) => p.evaluate(async (rows) => {
  const W = 320 * 4 + 120, c = new OffscreenCanvas(W, 180 * rows.length), g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#ddd'; g.font = '14px sans-serif';
  for (let r = 0; r < rows.length; r++) {
    g.fillText(rows[r].label[0], 8, r * 180 + 24); g.fillText(rows[r].label[1], 8, r * 180 + 44);
    for (let k = 0; k < 4; k++) { const bm = await createImageBitmap(await (await fetch('data:image/png;base64,' + rows[r].cells[k])).blob()); g.drawImage(bm, 120 + k * 320, r * 180); }
    g.fillStyle = '#f0c040'; for (let k = 0; k < 4; k++) g.fillText(rows[r].heights[k] + ' km', 124 + k * 320, r * 180 + 172);
    g.fillStyle = '#ddd';
  }
  const b = await c.convertToBlob({ type: 'image/png' }), u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s);
}, rows);

/** Wait for the game to draw `n` more frames (a ball with its sea takes seconds a frame on a software card: a picture taken too soon is the last place's). */
const frames = (n) => p.evaluate(async (n) => {
  const { SpaceRenderer } = await import('/src/flight/render.js'), P = SpaceRenderer.prototype;
  if (!P.__count) { P.__count = true; window.__frames = 0; const f0 = P.render; P.render = function (...a) { window.__frames++; return f0.apply(this, a); }; }
  const goal = window.__frames + n;
  await new Promise((ok) => { const t = () => (window.__frames >= goal ? ok() : setTimeout(t, 100)); t(); });
}, n);

const fmt = (s) => (s ? `${s.rgb.join(',')} sd${s.sd}` : '-');
const results = [];
try {
  for (const w of WORLDS) {
    const rows = [];
    for (const look of LOOKS) {
      await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${w.system}&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1${look === 'old' ? '&nearair=0' : look === 'sea0' ? '&nearshelf=0' : look === 'nc0' ? '&nearcloud=0' : ''}`);
      await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 90000 });
      await p.waitForTimeout(2500);
      await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
      await p.evaluate(async () => { try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 40; P.PREP.nearK = 1; } catch { /* (before world-prep.js) */ } });
      // (the ball's cloud sheet is not what is measured here: the mesh has none, so a cloud over the coast is another step; --clouds keeps the weather)
      if (!args.includes('--clouds')) await p.evaluate(async ([BODY]) => {
        const S = await import('/src/flight/sea-draw.js'), C = await import('/src/render/celestial.js'), sc = window.__pilot.session.scene, body = sc.byId[BODY];
        const tex = C.bodyTexture(body.b, body.texSeed), K = S.cloudsOf(body, tex); K.C = null; K.cu = 0; K.storm = null;
      }, [w.body]);
      for (const sun of SUNLIST) {
        const spot = await findSpot(w.body, SUNS[sun]);
        console.log(w.name, sun, look, 'spot', JSON.stringify(spot));
        if (!spot) continue;
        const pngs = [], alts = []; let mask = null;
        await put(w.body, HEIGHTS[0], PITCH); await frames(12); // (a few frames at the ball's height first: the fine map reaches the card in slices, and a first picture would show the coarse one)
        for (const h of HEIGHTS) {
          const r = await put(w.body, h, PITCH); alts.push(r.alt);
          await p.waitForFunction(async ([BODY]) => { let P; try { P = await import('/src/flight/world-prep.js'); } catch { return true; } const b = window.__pilot.session.scene.byId[BODY]; return P.prepState(b).hi || (b.b.type === 'gas_giant'); }, [w.body], { timeout: 120000, polling: 500 }).catch(() => console.log('no fine map for', w.body));
          await frames(1); await frames(3);
          if (h === 295) mask = await maskOf(w.body);
          pngs.push((await p.screenshot()).toString('base64'));
          if (FULL.includes(sun) && (h === 305 || h === 295)) fs.writeFileSync(path.join(OUT, `${w.name}-${sun}-${look}-${h}.png`), Buffer.from(pngs[pngs.length - 1], 'base64'));
        }
        const m = await measure(pngs, mask);
        results.push({ world: w.name, sun, look, alts, two: m.two, stats: m.stats });
        rows.push({ label: [`${w.name} ${sun}`, look === 'new' ? 'after' : 'before'], heights: alts.map((a) => Math.round(a)), cells: m.cells });
        const step = (k) => (m.stats[2][k] && m.stats[1][k] ? m.stats[2][k].rgb.map((v, i) => v - m.stats[1][k].rgb[i]) : null);
        console.log(`  ${w.name} ${sun} ${look}: ` + HEIGHTS.map((h, i) => `${h}km land ${fmt(m.stats[i].land)} | sea ${fmt(m.stats[i].sea)}`).join('\n      '));
        console.log(`    step 305->295 land ${JSON.stringify(step('land'))} sea ${JSON.stringify(step('sea'))}`);
      }
    }
    if (rows.length) fs.writeFileSync(path.join(OUT, `${w.name}-strip.png`), Buffer.from(await strip(rows), 'base64'));
  }
} finally { await browser.close(); srv.close(); }
if (opt('--json', '')) fs.writeFileSync(path.resolve(opt('--json', '')), JSON.stringify(results, null, 1));
