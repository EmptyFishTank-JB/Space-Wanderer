// The clouds across the handoff from the world's ball to the near mesh (min(300 km, 8% of the radius) over the ground), as pairs of pictures in the real game (index.html in headless Chromium on
// the card, SwiftShader here): the same ground target seen from 320, 305, 295 and 280 km, by day, at low sun and at dusk, with the clouds' one layer ("new") and without it ("old", ?nearcloud=0:
// the ball's sheet alone, the mesh with none). The spot is chosen where the world's own cloud field covers the ground in part, so there is cloud, a clear sky and a shadow in the same picture.
// Prints, per picture, the mean RGB and the spread (std of the luma) of three kinds of ground in the middle of the picture, classed by the game's own cloudAt for THAT picture's camera:
// "cloud" (the sheet over the pixel is past 0.6), "shadow" (no cloud over it, but the sun's ray meets the sheet: lit under 0.6) and "clear" (neither), each over land and over sea; and the step across the
// switch (the mesh at 295 against the ball at 305). Then the descent: 50 km, 10 km, just over the deck, in it, just under it, and on the ground looking up.
//   node tools/near-clouds.mjs [--out docs/worlds/near/clouds] [--worlds earth1:mw1:-1.-7.3.2:p4,...] [--suns day,low,dusk] [--looks old,new] [--full day] [--descent day] [--json file]
//   -> <out>/<world>-strip.png (a row a sun and look, the four heights across), <out>/<world>-<sun>-<look>-<height>.png (305 and 295 km for the suns in --full), <out>/<world>-descent.png
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'worlds', 'near', 'clouds')));
const WORLDS = opt('--worlds', 'earth1:mw1:-1.-7.3.2:p4,earth2:mw1:6.-4.6.4:p2').split(',').map((s) => { const [name, ...r] = s.split(':'); return { name, body: r.pop(), system: r.join(':') }; });
// (the star's elevation as the dot of the up and the sun's direction: day, low sun, dusk)
const SUNS = { day: 0.75, low: 0.3, dusk: 0.06 };
const SUNLIST = opt('--suns', 'day,low,dusk').split(',');
const LOOKS = opt('--looks', 'old,new').split(',');
// (the looks' addresses: old = the ball's sheet alone, the mesh with none; sheet = the one flat sheet to the ground (?cloud3d=0); new = the volume (the default); low = its cheaper quality)
const LOOKURL = { old: '&nearcloud=0', sheet: '&cloud3d=0', new: '', low: '&cloud3d=low' };
const LOOKNAME = { old: 'old (none)', sheet: 'sheet', new: 'volume', low: 'volume low' };
const ONLYDESCENT = args.includes('--only-descent');
const SHADOW = [+opt('--shadow-lit', '0.85'), +opt('--shadow-cover', '0.15')]; // (what counts as shadow: the sun's ray finds the sheet with the lit share under the first, no more cloud than the second over the pixel)
const DESCENT = opt('--descent', 'day').split(',').filter(Boolean);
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
  const W = await import('/src/flight/world3d.js'), SD = await import('/src/flight/sea-draw.js'), CT = await import('/src/render/celestial.js'), pl = window.__pilot, body = pl.session.scene.byId[BODY], V = W.v3;
  const K = SD.cloudsOf(body, CT.bodyTexture(body.b, body.texSeed)), off = ((body.spin * 0.35) / (Math.PI * 2)) * 384, UV0 = [0, 0], [E1, E2, AX] = body.basis;
  // (the world's own cloud cover over a ground point at 3 km: a spot where it is partial -- cloud, clear sky and shadow in one picture -- is wanted)
  const cover = (n) => { const tx = V.dot(n, E1), ty = V.dot(n, E2), tz = V.dot(n, AX); SD.texUV(tx, ty, tz, UV0); return SD.cloudAt(K, off, UV0[0], UV0[1], tx, ty, tz, 3000, 5); };
  const cloudy = (n, t) => { let lo = 1, hi = 0, m = 0; for (const d of [-60, -30, 0, 30, 60]) for (const e of [-60, -30, 0, 30, 60]) { const c = cover(V.norm(V.add(V.add(n, V.mul(t, d / body.R)), V.mul(V.cross(n, t), e / body.R)))); lo = Math.min(lo, c); hi = Math.max(hi, c); m += c / 25; } return hi - lo > 0.5 && m > 0.25 && m < 0.7; };
  const Lb = W.toBody(body, V.norm(V.mul(body.c, -1)));
  const km = (d) => d / body.R, mv = (n, t, d) => V.norm(V.add(V.mul(n, Math.cos(km(d))), V.mul(t, Math.sin(km(d)))));
  let best = null;
  if (body.seas) {
    for (let li = 0; li < 28 && !best; li++) for (let k = 0; k < 360 && !best; k++) {
      const lat = [0.35, 0.2, 0.5, 0.05, -0.15, 0.7, -0.35, 0.85, -0.55][li % 9] + Math.floor(li / 9) * 0.013, lon = (k / 360) * 2 * Math.PI, n = W.atLatLon(body, lat, lon);
      if (Math.abs(V.dot(n, Lb) - sun) > 0.06 || W.wetAt(body, n)) continue;
      const east = V.norm(V.cross([0, 1, 0], n));
      if (!cloudy(n, east)) continue;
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
      if (Math.abs(V.dot(n, Lb) - sun) < 0.03 && cloudy(n, V.norm(V.cross([0, 1, 0], n)))) { const east = V.norm(V.cross([0, 1, 0], n)); best = { n, head: V.norm(V.add(V.mul(east, 0.8), V.mul(V.cross(n, east), 0.6))), coast: null }; break; }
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

/** The free camera `alt` km over the spot's ground: pitch > 0.05 looks down at it from behind (as put), else straight over it, looking `-pitch` up from the horizon (the descent: over the deck, in it, under it, on the ground). */
const putAlt = (BODY, alt, pitch) => p.evaluate(async ([BODY, alt, pitch]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], sh = pl.session.ship, V = W.v3;
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  if (!pl.session.fcam) pl.enterFreeCam();
  const { n, head } = window.__spot, fwd = V.norm(V.sub(head, V.mul(n, V.dot(head, n)))), tp = V.mul(n, body.R + W.relief(body, n));
  let ne = n, look;
  if (pitch > 0.05) { const ang = alt / Math.tan(pitch) / body.R; ne = V.norm(V.add(V.mul(n, Math.cos(ang)), V.mul(fwd, -Math.sin(ang)))); }
  const P = V.mul(ne, body.R + W.relief(body, ne) + alt);
  if (pitch > 0.05) look = V.norm(V.sub(tp, P)); else look = V.norm(V.add(V.mul(fwd, Math.cos(-pitch)), V.mul(ne, Math.sin(-pitch))));
  const rr = V.norm(V.cross(look, ne)), uu = V.cross(rr, look), fc = pl.session.fcam;
  Object.assign(fc, { p: V.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, V.cross(look, uu)), u: W.fromBody(body, uu), hud: false, note: null });
  sh.p = V.add(P, V.mul(rr, 1.5)); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false;
}, [BODY, alt, pitch]);

/** What is under every 6th pixel (160 x 90) of the picture the camera now takes, by the game's own wetAt and cloudAt: surface 0 land, 1 sea, -1 none; kind 0 clear, 1 cloud (the sheet over the pixel past 0.6), 2 shadow (no cloud, the sun's ray meets the sheet: lit under 0.6), 3 neither (the edge cases). One byte: surface + 4 * kind (255: none). */
const maskOf = (BODY) => p.evaluate(async ([BODY, SHADOW]) => {
  const W = await import('/src/flight/world3d.js'), SD = await import('/src/flight/sea-draw.js'), CT = await import('/src/render/celestial.js');
  const pl = window.__pilot, body = pl.session.scene.byId[BODY], V = W.v3, fc = pl.session.fcam, Wd = 960, Ht = 540, F = Wd / 2 / Math.tan(1.25 / 2);
  const K = SD.cloudsOf(body, CT.bodyTexture(body.b, body.texSeed)), off = ((body.spin * 0.35) / (Math.PI * 2)) * 384, [E1, E2, AX] = body.basis, UV = [0, 0], OT = [0, 0];
  const Lb = W.toBody(body, V.norm(V.mul(body.c, -1))), Lx = V.dot(Lb, E1), Ly = V.dot(Lb, E2), Lz = V.dot(Lb, AX), km = K.rKm, CH = SD.CLOUD_H / 1000;
  const o = V.sub(fc.p, body.c), out = [];
  const hit = (R, d) => { const b = V.dot(o, d), c = V.dot(o, o) - R * R, disc = b * b - c; if (disc < 0) return null; const t = -b - Math.sqrt(disc); return t < 0 ? null : t; };
  for (let j = 0; j < 90; j++) for (let i = 0; i < 160; i++) {
    const px = i * 6 + 3, py = j * 6 + 3, x = (px - Wd / 2) / F, y = -(py - Ht / 2) / F, d = V.norm(V.add(fc.f, V.add(V.mul(fc.r, x), V.mul(fc.u, y))));
    const t = hit(body.R, d); if (t === null) { out.push(255); continue; }
    const g = V.norm(V.add(o, V.mul(d, t))), gb = W.toBody(body, g), wet = W.wetAt(body, gb) ? 1 : 0;
    // the sheet over the pixel: the ray's own hit on the sphere CH km over the sea (as the card finds it), at the pixel's footprint
    const ts = hit(body.R + CH, d); let a = 0;
    if (ts !== null && ts < t) { const s = V.norm(V.add(o, V.mul(d, ts))), sb = W.toBody(body, s), tx = V.dot(sb, E1), ty = V.dot(sb, E2), tz = V.dot(sb, AX); SD.texUV(tx, ty, tz, UV); a = SD.cloudAt(K, off, UV[0], UV[1], tx, ty, tz, (ts * 1000) / F, 5); }
    // the shadow: the sun's ray from the ground up to the sheet (gpu-clouds.js)
    const gx = V.dot(gb, E1), gy = V.dot(gb, E2), gz = V.dot(gb, AX), lam = Lx * gx + Ly * gy + Lz * gz; let lit = 1;
    if (lam > 0.02) { const ss = Math.min(CH / lam, 165); SD.texUV(gx, gy, gz, UV); SD.offTexel(gx, gy, gz, Lx * ss, Ly * ss, Lz * ss, km, OT); lit = 1 - 0.72 * SD.cloudAt(K, off, UV[0] + OT[0], UV[1] + OT[1], gx + (Lx * ss) / km, gy + (Ly * ss) / km, gz + (Lz * ss) / km, Math.max(700, (t * 1000) / F), 2); }
    out.push(wet + 4 * (a > 0.6 ? 1 : a < SHADOW[1] && lit < SHADOW[0] ? 2 : a < 0.05 && lit > 0.97 ? 0 : 3));
  }
  return out;
}, [BODY, SHADOW]);

/** The numbers of a case's four pictures (base64 PNGs) with each one's own mask (maskOf): the mean RGB and the luma's spread of land and sea, each clear / cloud / shadow, in the middle of the picture (a cell's 3 x 3 neighbors all of its class); the 320 x 180 cells. */
const measure = (pngs, masks) => p.evaluate(async ([pngs, masks]) => {
  const load = async (b64) => { const bm = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob()); const c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0); return { c, g, w: bm.width, h: bm.height, d: g.getImageData(0, 0, bm.width, bm.height).data }; };
  const ims = []; for (const b of pngs) ims.push(await load(b));
  const { w, h } = ims[0], x0 = Math.floor(w * 0.2), x1 = Math.floor(w * 0.8), y0 = Math.floor(h * 0.25), y1 = Math.floor(h * 0.75), MW = 160, NAMES = ['clear', 'cloud', 'shadow'];
  const out = [];
  ims.forEach((im, k) => {
    const mask = masks[k], at = (i, j) => (i < 0 || j < 0 || i >= MW || j >= 90 ? 255 : mask[j * MW + i]);
    const inner = (i, j) => { const m = at(i, j); if (m === 255 || m >> 2 === 3) return -1; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (at(i + di, j + dj) !== m) return -1; return m; };
    const acc = {};
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const m = inner((x / 6) | 0, (y / 6) | 0); if (m < 0) continue;
      const key = (m & 3 ? 'sea' : 'land') + '-' + NAMES[m >> 2], a = acc[key] || (acc[key] = { n: 0, r: 0, g: 0, b: 0, l: 0, l2: 0 }), i = (y * w + x) * 4, r = im.d[i], g = im.d[i + 1], b = im.d[i + 2], l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      a.n++; a.r += r; a.g += g; a.b += b; a.l += l; a.l2 += l * l;
    }
    const st = {};
    for (const [key, a] of Object.entries(acc)) if (a.n >= 25) st[key] = { n: a.n, rgb: [a.r, a.g, a.b].map((v) => Math.round(v / a.n)), sd: +Math.sqrt(Math.max(0, a.l2 / a.n - (a.l / a.n) ** 2)).toFixed(1) };
    out.push(st);
  });
  const cells = [];
  for (const im of ims) { const c = new OffscreenCanvas(320, 180), g = c.getContext('2d'); g.drawImage(im.c, 0, 0, 320, 180); const b = await c.convertToBlob({ type: 'image/png' }); const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); cells.push(btoa(s)); }
  return { stats: out, cells };
}, [pngs, masks]);

/** A strip: rows of cells (base64 PNGs, 320 x 180) with a label a row, as one PNG. */
const strip = (rows) => p.evaluate(async (rows) => {
  const NC = rows[0].cells.length, W = 320 * NC + 120, c = new OffscreenCanvas(W, 180 * rows.length), g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#ddd'; g.font = '14px sans-serif';
  for (let r = 0; r < rows.length; r++) {
    g.fillText(rows[r].label[0], 8, r * 180 + 24); g.fillText(rows[r].label[1], 8, r * 180 + 44);
    for (let k = 0; k < NC; k++) { const bm = await createImageBitmap(await (await fetch('data:image/png;base64,' + rows[r].cells[k])).blob()); g.drawImage(bm, 120 + k * 320, r * 180); }
    g.fillStyle = '#f0c040'; for (let k = 0; k < NC; k++) g.fillText(rows[r].heights[k], 124 + k * 320, r * 180 + 172);
    g.fillStyle = '#ddd';
  }
  const b = await c.convertToBlob({ type: 'image/png' }), u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s);
}, rows);

/** Wait for the game to draw `n` more frames (a ball with its sea takes seconds a frame on a software card: a picture taken too soon is the last place's). */
const frames = (n) => p.evaluate(async (n) => {
  const { SpaceRenderer } = await import('/src/flight/render.js'), P = SpaceRenderer.prototype;
  if (!P.__count) { P.__count = true; window.__frames = 0; const f0 = P.render; P.render = function (...a) { window.__frames++; window.__rend = this; return f0.apply(this, a); }; }
  const goal = window.__frames + n;
  await new Promise((ok) => { const t = () => (window.__frames >= goal ? ok() : setTimeout(t, 100)); t(); });
}, n);

const fmt = (s) => (s ? `${s.rgb.join(',')} sd${s.sd}` : '-');
const results = [], timing = [];
// (--strips-only: the descent strips rebuilt from the single pictures already in the folder, no game run)
if (args.includes('--strips-only')) {
  const names = ['50 km', '10 km', 'over the deck', 'among the towers', 'in the deck', 'under the deck', 'on the ground'];
  for (const w of WORLDS) {
    const descent = [];
    for (const look of LOOKS) for (const sun of DESCENT) {
      const pngs = names.map((n) => fs.readFileSync(path.join(OUT, `${w.name}-${sun}-${look}-${n.replace(/ /g, '-')}.png`)).toString('base64'));
      const cm = await measure(pngs, pngs.map(() => new Array(160 * 90).fill(255)));
      descent.push({ label: [`${w.name} ${sun}`, LOOKNAME[look]], heights: names, cells: cm.cells });
    }
    fs.writeFileSync(path.join(OUT, `${w.name}-descent.png`), Buffer.from(await strip(descent), 'base64'));
  }
  await browser.close(); srv.close(); process.exit(0);
}
try {
  for (const w of WORLDS) {
    const rows = [], descent = [];
    for (const look of LOOKS) {
      await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${w.system}&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1${LOOKURL[look] || ''}`);
      await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 90000 });
      await p.waitForTimeout(2500);
      await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
      await p.evaluate(async () => { try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 40; P.PREP.nearK = 1; } catch { /* (before world-prep.js) */ } });
      for (const sun of SUNLIST) {
        const spot = await findSpot(w.body, SUNS[sun]);
        console.log(w.name, sun, look, 'spot', JSON.stringify(spot));
        if (!spot) continue;
        const pngs = [], alts = [], masks = [];
        if (!ONLYDESCENT) await put(w.body, HEIGHTS[0], PITCH);
        if (!ONLYDESCENT) await frames(12); // (a few frames at the ball's height first: the fine map reaches the card in slices, and a first picture would show the coarse one)
        for (const h of ONLYDESCENT ? [] : HEIGHTS) {
          const r = await put(w.body, h, PITCH); alts.push(r.alt);
          await p.waitForFunction(async ([BODY]) => { let P; try { P = await import('/src/flight/world-prep.js'); } catch { return true; } const b = window.__pilot.session.scene.byId[BODY]; return P.prepState(b).hi || (b.b.type === 'gas_giant'); }, [w.body], { timeout: 120000, polling: 500 }).catch(() => console.log('no fine map for', w.body));
          await frames(1); await frames(3);
          if (args.includes('--debug')) console.log('   gpuSea', JSON.stringify(await p.evaluate(() => window.__rend && window.__rend.stats && window.__rend.stats.gpuSea)));
          if (args.includes('--time') && (h === 295 || h === 280)) { // (ms a frame over 16 frames: SwiftShader's, so the two looks' ratio is what means anything)
            const ms = await p.evaluate(async () => { const f0 = window.__frames, t0 = performance.now(); await new Promise((ok) => { const t = () => (window.__frames >= f0 + 16 ? ok() : setTimeout(t, 20)); t(); }); return (performance.now() - t0) / (window.__frames - f0); });
            console.log(`   frame ${w.name} ${sun} ${look} ${h} km: ${ms.toFixed(0)} ms`); timing.push({ world: w.name, sun, look, h, ms: +ms.toFixed(1) });
          }
          masks.push(await maskOf(w.body));
          pngs.push((await p.screenshot()).toString('base64'));
          if (FULL.includes(sun) && (h === 305 || h === 295)) fs.writeFileSync(path.join(OUT, `${w.name}-${sun}-${look}-${h}.png`), Buffer.from(pngs[pngs.length - 1], 'base64'));
        }
        const m = ONLYDESCENT ? { stats: [], cells: [] } : await measure(pngs, masks);
        if (!ONLYDESCENT) { results.push({ world: w.name, sun, look, alts, stats: m.stats });
        rows.push({ label: [`${w.name} ${sun}`, LOOKNAME[look]], heights: alts.map((a) => Math.round(a) + ' km'), cells: m.cells }); }
        console.log(`  ${w.name} ${sun} ${look}:`);
        for (const key of ONLYDESCENT ? [] : ['land-clear', 'land-cloud', 'land-shadow', 'sea-clear', 'sea-cloud', 'sea-shadow']) {
          const row = HEIGHTS.map((h, i) => `${h}: ${fmt(m.stats[i][key])}`).join(' | ');
          if (m.stats.some((q) => q[key])) console.log(`      ${key.padEnd(11)} ${row}`);
          const a = m.stats[1][key], b = m.stats[2][key];
          if (a && b) console.log(`      ${''.padEnd(11)} step 305->295 mean ${b.rgb.map((v, i) => v - a.rgb[i]).join(',')} sd ${(b.sd - a.sd).toFixed(1)}`);
        }
        // the descent: the same spot from 50 km down to the ground
        if (DESCENT.includes(sun)) {
          const DS = [[50, 0.5, '50 km'], [10, 0.4, '10 km'], [3.2, 0.12, 'over the deck'], [2.2, -0.02, 'among the towers'], [1.7, 0.0, 'in the deck'], [0.9, -0.3, 'under the deck'], [0.003, -0.5, 'on the ground']], dp = [];
          for (const [alt, pitch, name] of DS) {
            await putAlt(w.body, alt, pitch); await frames(2); await frames(2);
            if (args.includes('--time')) { // (ms a frame over 8 frames at this height: SwiftShader's, so the looks' ratio is what means anything)
              const ms = await p.evaluate(async () => { const f0 = window.__frames, t0 = performance.now(); await new Promise((ok) => { const t = () => (window.__frames >= f0 + 8 ? ok() : setTimeout(t, 20)); t(); }); return (performance.now() - t0) / (window.__frames - f0); });
              console.log(`   frame ${w.name} ${sun} ${look} ${name}: ${ms.toFixed(0)} ms`); timing.push({ world: w.name, sun, look, h: name, ms: +ms.toFixed(1) });
            }
            const png = (await p.screenshot()).toString('base64'); dp.push(png);
            fs.writeFileSync(path.join(OUT, `${w.name}-${sun}-${look}-${name.replace(/ /g, '-')}.png`), Buffer.from(png, 'base64'));
          }
          const cm = await measure(dp, dp.map(() => new Array(160 * 90).fill(255)));
          descent.push({ label: [`${w.name} ${sun}`, LOOKNAME[look]], heights: DS.map((d) => d[2]), cells: cm.cells });
        }
      }
    }
    if (descent.length) fs.writeFileSync(path.join(OUT, `${w.name}-descent.png`), Buffer.from(await strip(descent), 'base64'));
    if (rows.length) fs.writeFileSync(path.join(OUT, `${w.name}-strip.png`), Buffer.from(await strip(rows), 'base64'));
  }
} finally { await browser.close(); srv.close(); }
if (opt('--json', '')) fs.writeFileSync(path.resolve(opt('--json', '')), JSON.stringify({ results, timing }, null, 1));
