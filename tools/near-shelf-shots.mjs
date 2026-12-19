// The sea's shelf below the handoff, as pairs of pictures in the real game (index.html in headless Chromium on the card, SwiftShader here): the camera over the sea a few km off a coast on a world with
// a fine map (earth1, earth2), looking along the shelf from 300 km down to 2 km, "before" (?nearshelf=0: the near sea reads the 384 map's depth alone) and "after" (the ball's fine-map shelf, the same GLSL).
//   node tools/near-shelf-shots.mjs [--out docs/worlds/near/shelf] [--worlds earth1:mw1:-1.-7.3.2:p4,...] [--heights 295,100,20,5,2] [--full 20,2] [--sun 0.6]
//   -> <out>/<world>-strip.png (a row each of before and after, the heights across), <out>/<world>-<height>km-<old|new>.png at full size for the heights in --full
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'worlds', 'near', 'shelf')));
const WORLDS = opt('--worlds', 'earth1:mw1:-1.-7.3.2:p4,earth2:mw1:6.-4.6.4:p2').split(',').map((s) => { const [name, ...r] = s.split(':'); return { name, body: r.pop(), system: r.join(':') }; });
// (the star's elevation as the dot of the up and the sun's direction: day, low sun, dusk)
const SUN = +opt('--sun', '0.6'), OFF = +opt('--off', '0.5'); // (the target's km past the coast; the eye is out at sea behind it)
const HEIGHTS = opt('--heights', '295,100,20,5,2').split(',').map(Number); // (km over the ground)
const FULL = opt('--full', '20,2').split(',').map(Number);
const pitchOf = (h) => (h > 60 ? 0.62 : h > 8 ? 0.5 : 0.4); // (lower to the horizon as the eye comes down, so the shelf is what is in front)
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

/** The free camera `alt` km over the sea, looking `pitch` down at a target `off` km past the coast, from out at sea (landward): the shelf lies between the eye and the shore, and the eye slides out along the line of sight with the height. */
const put = (BODY, alt, pitch, off) => p.evaluate(async ([BODY, alt, pitch, off]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], sh = pl.session.ship, V = W.v3;
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  if (!pl.session.fcam) pl.enterFreeCam();
  const { n, head } = window.__spot, km = (d) => d / body.R, mv = (a, t, d) => V.norm(V.add(V.mul(a, Math.cos(km(d))), V.mul(t, Math.sin(km(d)))));
  const fwd = V.norm(V.sub(head, V.mul(n, V.dot(head, n)))), tn = mv(n, fwd, 9 + off), tf = V.norm(V.sub(fwd, V.mul(tn, V.dot(fwd, tn))));
  const tp = V.mul(tn, body.R + W.relief(body, tn));
  const back = alt / Math.tan(pitch), ang = back / body.R, ne = V.norm(V.add(V.mul(tn, Math.cos(ang)), V.mul(tf, Math.sin(ang))));
  const P = V.add(V.mul(ne, body.R + W.relief(body, ne) + alt), [0, 0, 0]);
  const look = V.norm(V.sub(tp, P)), rr = V.norm(V.cross(look, ne)), uu = V.cross(rr, look), fc = pl.session.fcam;
  Object.assign(fc, { p: V.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, V.cross(look, uu)), u: W.fromBody(body, uu), hud: false, note: null });
  sh.p = V.add(P, V.mul(rr, 1.5)); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false;
}, [BODY, alt, pitch, off]);

/** The 320 x 180 cell of a picture, as a base64 PNG. */
const cellOf = (b64) => p.evaluate(async (b64) => {
  const bm = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob()), c = new OffscreenCanvas(320, 180); c.getContext('2d').drawImage(bm, 0, 0, 320, 180);
  const u = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s);
}, b64);

/** A strip: rows of cells (base64 PNGs, 320 x 180) with a label a row, as one PNG. */
const strip = (rows) => p.evaluate(async (rows) => {
  const W = 320 * rows[0].cells.length + 120, c = new OffscreenCanvas(W, 180 * rows.length), g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#ddd'; g.font = '14px sans-serif';
  for (let r = 0; r < rows.length; r++) {
    g.fillText(rows[r].label[0], 8, r * 180 + 24); g.fillText(rows[r].label[1], 8, r * 180 + 44);
    for (let k = 0; k < rows[0].cells.length; k++) { const bm = await createImageBitmap(await (await fetch('data:image/png;base64,' + rows[r].cells[k])).blob()); g.drawImage(bm, 120 + k * 320, r * 180); }
    g.fillStyle = '#f0c040'; for (let k = 0; k < rows[0].cells.length; k++) g.fillText(rows[r].heights[k] + ' km', 124 + k * 320, r * 180 + 172);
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


const results = [];
try {
  for (const w of WORLDS) {
    const rows = [];
    for (const look of ['old', 'new']) {
      await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${w.system}&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1${look === 'old' ? '&nearshelf=0' : ''}`);
      await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 90000 });
      await p.waitForTimeout(2500);
      await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
      await p.evaluate(async () => { try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 40; P.PREP.nearK = 1; } catch { /* (before world-prep.js) */ } });
      const spot = await findSpot(w.body, SUN);
      console.log(w.name, look, 'spot', JSON.stringify(spot));
      if (!spot) continue;
      const cells = [];
      await put(w.body, HEIGHTS[0], pitchOf(HEIGHTS[0]), OFF); await frames(12);
      for (const h of HEIGHTS) {
        await put(w.body, h, pitchOf(h), OFF);
        await p.waitForFunction(async ([BODY]) => { let P; try { P = await import('/src/flight/world-prep.js'); } catch { return true; } const b = window.__pilot.session.scene.byId[BODY]; return P.prepState(b).hi; }, [w.body], { timeout: 120000, polling: 500 }).catch(() => console.log('no fine map for', w.body));
        await frames(1); await frames(3);
        const png = (await p.screenshot()).toString('base64');
        if (FULL.includes(h)) fs.writeFileSync(path.join(OUT, `${w.name}-${h}km-${look}.png`), Buffer.from(png, 'base64'));
        cells.push(await cellOf(png));
      }
      rows.push({ label: [`${w.name}`, look === 'old' ? 'before' : 'after'], heights: HEIGHTS, cells });
    }
    if (rows.length) fs.writeFileSync(path.join(OUT, `${w.name}-strip.png`), Buffer.from(await strip(rows), 'base64'));
  }
} finally { await browser.close(); srv.close(); }
