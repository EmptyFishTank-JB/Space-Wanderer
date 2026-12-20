// The popping test: pairs of pictures that differ by a hair of the eye's position, taken where the near ground's meshes change (the finest ring swapped for a coarser one by the eye's height: ground.js baseCell,
// and the rings' windows moving a cell as the eye does: the finest ring's, the next, the next) and, for a control, in between, where nothing changes. The camera keeps its own orientation, so a pair differs by a tiny
// translation and nothing else: where the pictures differ more than the control's, something popped. Prints the mean difference of the pair (the fine one: every pixel; the coarse one: 16-pixel blocks) and the ratio over the
// controls', per case. "before" is ?seamless=0 (--look old), "after" the default.
//   node tools/near-pops.mjs [--out docs/worlds/near/seamless] [--look new|old] [--worlds earth1:mw1:-1.-7.3.2:p4,...] [--json file]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'worlds', 'near', 'seamless'))), LOOK = opt('--look', 'new'), N = +opt('--frames', 40), SHEET = +opt('--sheet', 40);
const FROM = +opt('--from', 1.05), TO = +opt('--to', 0.002), KEEP = args.includes('--keep'), CLOSE = args.includes('--close'), VW = +opt('--w', 480), VH = +opt('--h', 270);
const EXTRA = opt('--url', '');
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

const findSpot = (BODY) => p.evaluate(async ([BODY]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, body = pl.session.scene.byId[BODY], V = W.v3;
  const Lb = W.toBody(body, V.norm(V.mul(body.c, -1)));
  const km = (d) => d / body.R, mv = (n, t, d) => V.norm(V.add(V.mul(n, Math.cos(km(d))), V.mul(t, Math.sin(km(d)))));
  let best = null;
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
}, [BODY]);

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


/** Where the eye is for a case: the spot's face coordinates (u, v) moved by du, dv (cube-face units), `alt` km over the ground there, looking along a fixed direction (so a pair differs by a translation alone). */
const at = (BODY, du, dv, alt, pitch) => p.evaluate(async ([BODY, du, dv, alt, pitch]) => {
  const W = await import('/src/flight/world3d.js'), Gd = await import('/src/flight/ground.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], sh = pl.session.ship, V = W.v3;
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  if (!pl.session.fcam) pl.enterFreeCam();
  const { n, head } = window.__spot, F = Gd.faceOf(n), ne = Gd.dirOn(F, F.u + du, F.v + dv);
  const fwd = V.norm(V.sub(head, V.mul(n, V.dot(head, n)))), look = V.norm(V.add(V.mul(fwd, Math.cos(pitch)), V.mul(n, -Math.sin(pitch))));
  const rr = V.norm(V.cross(look, n)), uu = V.cross(rr, look), fc = pl.session.fcam;
  const P = V.mul(ne, body.R + W.relief(body, ne) + alt);
  Object.assign(fc, { p: V.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, V.cross(look, uu)), u: W.fromBody(body, uu), hud: false, note: null });
  if (alt >= 0.5) { sh.p = V.add(P, V.mul(rr, 1.5)); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false; }
  else { const far = V.norm(V.add(V.add(n, V.mul(fwd, -0.4 / body.R)), V.mul(rr, 0.3 / body.R))); sh.gear = true; C.placeOnGround(sc, sh, body.id, far, head); sh.v = [0, 0, 0]; }
  return { u: F.u, v: F.v, R: body.R };
}, [BODY, du, dv, alt, pitch]);

/** The two diffs of a pair of PNGs. */
const pair = async (a, b) => (await diffs([a, b]))[0];
const baseCell = (altKm) => 2 ** Math.round(Math.log2(Math.min(4, Math.max(0.003, altKm * 0.06))));
const out = {};
try {
  for (const w of WORLDS) {
    await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${w.system}&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1${LOOK === 'old' ? '&seamless=0' : ''}${EXTRA}`);
    await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 90000 });
    await p.waitForTimeout(2500);
    await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
    await p.evaluate(async () => { try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 40; P.PREP.nearK = 1; } catch { /* (before world-prep.js) */ } });
    await p.evaluate(async ([BODY]) => { const S = await import('/src/flight/sea-draw.js'), C = await import('/src/render/celestial.js'), body = window.__pilot.session.scene.byId[BODY], K = S.cloudsOf(body, C.bodyTexture(body.b, body.texSeed)); K.C = null; K.cu = 0; K.storm = null; }, [w.body]).catch(() => {});
    let spot = await findSpot(w.body);
    // (the roughest lit ground within reach: a flat spot shows no popping of a mesh that only has detail to lose where there is relief)
    spot = await p.evaluate(async ([BODY]) => {
      const W = await import('/src/flight/world3d.js'), body = window.__pilot.session.scene.byId[BODY], V = W.v3, Lb = W.toBody(body, V.norm(V.mul(body.c, -1)));
      let best = null, bs = -1;
      for (let li = 0; li < 24; li++) for (let k = 0; k < 90; k++) {
        const n = W.atLatLon(body, -1.2 + li * 0.1, (k / 90) * 2 * Math.PI);
        if (V.dot(n, Lb) < 0.4 || V.dot(n, Lb) > 0.85 || W.wetAt(body, n)) continue;
        const east = V.norm(V.cross([0, 1, 0], n)), north = V.cross(n, east); let sd = 0, m = 0; const hs = [];
        for (const d of [0.3, 3, 20]) for (let a = 0; a < 6; a++) { const t = V.add(V.mul(east, Math.cos(a * 1.047)), V.mul(north, Math.sin(a * 1.047))), q = V.norm(V.add(n, V.mul(t, d / body.R))); hs.push(W.relief(body, q)); }
        m = hs.reduce((x, y) => x + y, 0) / hs.length; sd = Math.sqrt(hs.reduce((x, y) => x + (y - m) ** 2, 0) / hs.length);
        if (sd > bs && m > 0.05) { bs = sd; best = { n, head: V.norm(V.add(V.mul(east, 0.8), V.mul(north, 0.6))), coast: null }; }
      }
      if (best) { window.__spot = best; return { rough: +bs.toFixed(3), R: body.R }; }
      return { R: body.R, rough: 0 };
    }, [w.body]).then((r) => ({ ...spot, ...r }));
    console.log(w.name, LOOK, 'spot', JSON.stringify(spot));
    if (!spot) continue;
    await put(w.body, 'switch*1.05', 0.62, 1.5);
    await p.waitForFunction(async ([BODY]) => { let P; try { P = await import('/src/flight/world-prep.js'); } catch { return true; } const b = window.__pilot.session.scene.byId[BODY]; return P.prepState(b).hi || (b.b.type === 'gas_giant'); }, [w.body], { timeout: 120000, polling: 500 }).catch(() => console.log('no fine map for', w.body));
    await frames(8);
    const shot = async (du, dv, alt, pitch) => { await at(w.body, du, dv, alt, pitch); await frames(4); return (await p.screenshot()).toString('base64'); };
    const rows = [];
    const R = spot.R, cases = [];
    // (vertical: just under and over each height the finest ring's cell changes; lateral: the eye crossing the line a ring's window moves a cell at, for the finest ring and the next two, at a few heights)
    for (let k = 1; k >= -8; k--) { const b = (2 ** (k + 0.5)) / 0.06; cases.push({ kind: 'height', alt: b, label: `${(b * 1000).toFixed(0)} m` }); }
    for (const alt of [12, 1.5, 0.2, 0.04]) for (const ring of [0, 1, 2]) cases.push({ kind: 'ring' + ring, alt, label: `${(alt * 1000).toFixed(0)} m` });
    await shot(0, 0, cases[0].alt, 0.45); await shot(0, 0, cases[0].alt * 1.01, 0.45); // (a first picture at a new place is the fine map's slices and the grids' first build: not what is measured)
    for (const c of cases) {
      const pitch = c.alt > 5 ? 0.45 : c.alt > 0.5 ? 0.3 : 0.1;
      let A, B, C, D;
      if (c.kind === 'height') {
        A = await shot(0, 0, c.alt * 0.9995, pitch); B = await shot(0, 0, c.alt * 1.0005, pitch);
        const mid = c.alt * 2 ** 0.5 * 0.9; // (between two heights the cell changes at: the same hair of movement, nothing swapped)
        C = await shot(0, 0, mid * 0.9995, pitch); D = await shot(0, 0, mid * 1.0005, pitch);
      } else {
        const g0 = baseCell(c.alt), step = (g0 * 2 ** Number(c.kind.slice(4))) / R, F = await at(w.body, 0, 0, c.alt, pitch);
        // (the window of a ring of cell g moves when the eye's u passes an odd multiple of its step: ground.js groundGrids; the control crosses nothing: the same hair of movement at an even multiple, mid-window)
        const m = Math.round((F.u / step - 1) / 2), us = (2 * m + 1) * step, du = us - F.u, dc = du + step * (2 ** Number(c.kind.slice(4)) > 0 ? 1 : 1);
        A = await shot(du - 0.01 * step, 0, c.alt, pitch); B = await shot(du + 0.01 * step, 0, c.alt, pitch);
        C = await shot(dc - 0.01 * step, 0, c.alt, pitch); D = await shot(dc + 0.01 * step, 0, c.alt, pitch);
      }
      // (a pair that crosses the line, and one of the same movement that does not: the excess is the pop; the same place twice, film off, is exactly the same picture)
      const d = await pair(A, B), ctl = await pair(C, D);
      rows.push({ ...c, fine: +d.fine.toFixed(3), coarse: +d.coarse.toFixed(3), peak: +d.peak.toFixed(2), p99: +d.p99.toFixed(2), ctlFine: +ctl.fine.toFixed(3), ctlCoarse: +ctl.coarse.toFixed(3), ctlPeak: +ctl.peak.toFixed(2), ctlP99: +ctl.p99.toFixed(2) });
      console.log(`  ${w.name} ${LOOK} ${c.kind.padEnd(7)} ${c.label.padStart(8)}  crossing: fine ${d.fine.toFixed(3)} coarse ${d.coarse.toFixed(3)} p99 ${d.p99.toFixed(2)} peak ${d.peak.toFixed(2)}   control: fine ${ctl.fine.toFixed(3)} coarse ${ctl.coarse.toFixed(3)} p99 ${ctl.p99.toFixed(2)} peak ${ctl.peak.toFixed(2)}`);
    }
    out[w.name] = rows;
    const q = (r, k) => r[k] / Math.max(0.05, r['ctl' + k[0].toUpperCase() + k.slice(1)]), worst = rows.slice().sort((x, y) => q(y, 'peak') - q(x, 'peak'))[0], mean = (k) => rows.reduce((t, r) => t + q(r, k), 0) / rows.length;
    console.log(`${w.name} ${LOOK}: crossing over control, mean x${mean('fine').toFixed(2)} fine, x${mean('coarse').toFixed(2)} coarse, x${mean('p99').toFixed(2)} p99, x${mean('peak').toFixed(2)} peak; worst ${worst.kind} at ${worst.label}: peak ${worst.peak} against ${worst.ctlPeak} (x${q(worst, 'peak').toFixed(1)}), coarse ${worst.coarse} against ${worst.ctlCoarse}`);
  }
} finally { await browser.close(); srv.close(); }
fs.writeFileSync(path.join(OUT, `pops-${LOOK}.json`), JSON.stringify(out, null, 1));
