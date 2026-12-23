// The clouds' fullness (docs/clouds/fullness/): pictures and numbers from the real game at render scale 1 on the HIGH preset (index.html in headless Chromium, frames held and stepped by hand), on Earth and
// on Tamsin: the sky from the rover's cab; the survey ship (138 m) 300 m up, at the cloud base, inside a cumulus and breaking out above it, and beside a big one; fog in a valley at dawn. The same tool shoots
// another checkout for the "before" (--root <dir> --tag before): each tree finds its own cumulus cells by looking down at them (the march's own opacity), since where the clouds stand differs between them.
//   node tools/clouds-shots.mjs [--out docs/clouds/fullness] [--tag after] [--root .] [--worlds earth,tamsin] [--only cab,ship,tower,fog] [--realgpu]
// --realgpu (or SW_REAL_GPU=1): the installed Chrome on the real card; without it SwiftShader with ?gpureal=1. Writes numbers-<tag>.json beside the pictures. Three hooks are patched into files as they are
// SERVED (nothing on disk changes): gpu-sea-draw.js reads the weather field out inside a frame, pilot.js leaves the HUD off, context.js waits longer for a slow software card's shader builds.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchOptions, loadChromium, realGpu } from './browser-launch.mjs';
import { blobs, focalOf } from './scale-check-lib.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const ROOT = path.resolve(opt('--root', HERE)), OUT = path.resolve(opt('--out', path.join(HERE, 'docs', 'clouds', 'fullness'))), TAG = opt('--tag', 'after');
const ONLY = opt('--only', '').split(',').filter(Boolean), WORLDS = opt('--worlds', 'earth,tamsin').split(','), REAL = realGpu(args);
const WORLD = { earth: { system: 'real:sol', body: 'earth', name: 'Earth' }, tamsin: { system: 'mw1:-1.0.0.11', body: 'pw', name: 'Tamsin' } };
const MT0 = 958022640, FOV = 1.25;
const want = (n) => !ONLY.length || ONLY.includes(n);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
const PATCH = {
  // (a busy SwiftShader takes minutes to build the big shaders: the game's watchdog would leave the sea and the clouds on the processor)
  '/src/render/gpu/context.js': [['WARM_LIMIT_MS = 150000, STEP_LIMIT_MS = 45000, BUDGET_MS = 60000', 'WARM_LIMIT_MS = 1800000, STEP_LIMIT_MS = 900000, BUDGET_MS = 900000']],
  '/src/flight/gpu-sea-draw.js': [['drawCloudL() {', 'drawCloudL() { if (globalThis.__wxAsk) { const q = globalThis.__wxAsk; globalThis.__wxAsk = null; globalThis.__wxGot = this.debugWeather(...q); }']],
  '/src/ui/pilot.js': [['session.cabGlass = btCab && glassHudOn(', 'session.cabGlass = !globalThis.__noHud && btCab && glassHudOn('], ['&& !(draw && session.cabGlass)) {', '&& !(draw && session.cabGlass) && !globalThis.__noHud) {']],
};
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end(); }
    if (PATCH[u]) { let s = buf.toString('utf8'); for (const [a, b] of PATCH[u]) { if (s.includes(a)) s = s.replace(a, b); else console.log('PATCH MISSED in', u, a); } buf = Buffer.from(s); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf);
  });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const browser = await chromium.launch(launchOptions(REAL));
fs.mkdirSync(OUT, { recursive: true });
const NUM = path.join(OUT, `numbers-${TAG}.json`);
const numbers = fs.existsSync(NUM) ? JSON.parse(fs.readFileSync(NUM, 'utf8')) : {};
const note = (k, v) => { numbers[k] = v; fs.writeFileSync(NUM, `${JSON.stringify(numbers, null, 1)}\n`); console.log(k, JSON.stringify(v)); };

async function openPage(W) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.removeItem('space-wanderer.fov'); localStorage.setItem('space-wanderer.renderScale', '1');
      localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu', tone: 'filmic', bakedLight: true, renderScale: 1, aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: 'high', dof: true }));
    } catch { /* fine */ }
    const raf = window.requestAnimationFrame.bind(window), now = performance.now.bind(performance), queue = [];
    let held = null, ts = 0;
    performance.now = () => (held === null ? now() : held);
    window.requestAnimationFrame = (cb) => (held === null ? raf((t) => (held === null ? cb(t) : queue.push(cb))) : (queue.push(cb), 0));
    window.__hold = () => { held = now(); ts = held; };
    window.__draw = (n) => new Promise((done) => { const one = (i) => raf(() => { ts += 100; held = ts; for (const cb of queue.splice(0)) cb(ts); if (i + 1 < n) one(i + 1); else done(); }); one(0); });
    window.__noHud = true;
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if ((m.type() === 'error' && !/404/.test(m.text())) || /shader|compile|would not build|cloud.*fail/i.test(m.text())) console.log('console', m.type(), m.text().slice(0, 1200)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${W.system}${REAL ? '' : '&gpureal=1&gpusea=1&gpuground=1&gpuframe=1'}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 300000 }).catch(() => console.log('the card frame did not come on'));
  await p.waitForTimeout(3000);
  await p.evaluate(async (BODY) => {
    const W3 = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), G = await import('/src/flight/geo.js'), T = await import('/src/vehicles/trailglass.js');
    await T.loadBeetle();
    const pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], V = W3.v3, R = body.R;
    const nOf = (lat, lon) => W3.atLatLon(body, (lat * Math.PI) / 180, (lon * Math.PI) / 180);
    const toSun = () => W3.toBody(body, V.norm(V.mul(body.c, -1)));
    const SC = (window.__sc = {
      freeze(mt) { Object.defineProperty(pl.session, 't', { configurable: true, get: () => 8, set: () => {} }); pl.session.mt0 = mt - 8; W3.advance(sc, mt); },
      async wx(...box) { window.__wxAsk = box; window.__wxGot = null; await window.__draw(1); if (!window.__wxGot) { const r = window.__rend, S = r && r.stats; throw new Error(`no layered cloud pass this frame: no weather read-out ${JSON.stringify(S && { sea: S.gpuSea, ground: S.gpuGround })} ${window.__gpuErr || ''}`); } return Array.from(window.__wxGot); },
      relief: (lat, lon) => W3.relief(body, nOf(lat, lon)) * 1000,
      wet: (lat, lon) => !!W3.wetAt(body, nOf(lat, lon)),
      sun: (lat, lon) => V.dot(nOf(lat, lon), toSun()),
      /** The sun's bearing (deg from north, the camera's own axes) at a place. */
      sunHead(lat, lon) { const n = nOf(lat, lon), e = V.norm(V.cross(body.basis[2], n)), nn = V.cross(n, e), s = toSun(); return (Math.atan2(V.dot(s, e), V.dot(s, nn)) * 180) / Math.PI; },
      off(a, ahead, right = 0) { const n = nOf(a.lat, a.lon), e = V.norm(V.cross(body.basis[2], n)), nn = V.cross(n, e); return G.latLonOfDir(body, V.norm(V.add(n, V.mul(V.add(V.mul(nn, ahead), V.mul(e, right)), 0.001 / R)))); },
      pixel(x, y, altM, fov) {
        const c = pl.session.fcam, F = 160 / Math.tan(fov / 2), d = V.norm(V.add(V.add(c.f, V.mul(c.r, (x - 160) / F)), V.mul(c.u, -(y - 90) / F))), o = V.sub(c.p, body.c), r = R + altM / 1000;
        const b = V.dot(o, d), t = -b - Math.sqrt(b * b - (V.dot(o, o) - r * r));
        return G.latLonOfDir(body, W3.toBody(body, V.norm(V.add(o, V.mul(d, t)))));
      },
      /** The free camera at lat/lon, altM over the sea, heading and pitch (deg). */
      freeAt(lat, lon, altM, head, pitch, fov) {
        const sh = pl.session.ship;
        sh.dock = null; pl.session.inside = false; pl.session.look = null; pl.session.rover = null; sh.fr = { kind: 'spin', id: body.id }; pl.dev.flying = 'ship';
        if (!pl.session.fcam) pl.enterFreeCam();
        const n = nOf(lat, lon), east = V.norm(V.cross(body.basis[2], n)), north = V.cross(n, east), h = (head * Math.PI) / 180, pi = (pitch * Math.PI) / 180;
        const P = V.mul(n, R + altM / 1000), hd = V.add(V.mul(north, Math.cos(h)), V.mul(east, Math.sin(h)));
        const look = V.norm(V.add(V.mul(hd, Math.cos(pi)), V.mul(n, Math.sin(pi)))), rr = V.norm(V.cross(look, n)), uu = V.cross(rr, look);
        Object.assign(pl.session.fcam, { p: V.add(body.c, W3.fromBody(body, P)), f: W3.fromBody(body, look), r: W3.fromBody(body, V.cross(look, uu)), u: W3.fromBody(body, uu), hud: false, note: null, fov });
        sh.p = V.add(P, V.mul(rr, 3)); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false;
      },
      /** The survey ship flying level, in the game's chase view. */
      ship(lat, lon, altM, head) {
        const sh = pl.session.ship, n = nOf(lat, lon), east = V.norm(V.cross(body.basis[2], n)), north = V.cross(n, east), h = (head * Math.PI) / 180;
        if (pl.session.fcam) pl.leaveFreeCam();
        sh.dock = null; sh.atSpire = null; pl.session.inside = false; pl.session.look = null; pl.session.suit = null; pl.session.rover = null; pl.dev.flying = 'ship'; pl.session.views.ship = 'chase';
        const f = V.add(V.mul(north, Math.cos(h)), V.mul(east, Math.sin(h))), r = V.norm(V.cross(f, n)), u = V.cross(r, f);
        Object.assign(sh, { fr: { kind: 'spin', id: body.id }, p: V.mul(n, R + altM / 1000), v: [0, 0, 0], f, r, u, mode: 'normal', gear: false, throttle: 0, sc: 0 });
      },
      /** The rover set down heading `head`, in its cab view. */
      rover(lat, lon, head) {
        const sh = pl.session.ship, n = nOf(lat, lon), east = V.norm(V.cross(body.basis[2], n)), north = V.cross(n, east), h = (head * Math.PI) / 180;
        if (pl.session.fcam) pl.leaveFreeCam();
        sh.dock = null; sh.atSpire = null; pl.session.inside = false; pl.session.look = null; pl.session.suit = null; sh.fr = { kind: 'spin', id: body.id };
        const r = C.makeCraft('rover', [0, 0, 0]);
        C.placeOnGround(sc, r, body.id, n, V.add(V.mul(north, Math.cos(h)), V.mul(east, Math.sin(h))));
        r.roverKit = 'empty'; r.roverUtility = 'survey'; r.lights = false; pl.session.rover = r;
        const far = V.norm(V.add(r.p, V.mul(r.f, -0.6))); sh.gear = true; C.placeOnGround(sc, sh, body.id, far, r.f); sh.v = [0, 0, 0];
        pl.dev.flying = 'rover'; pl.session.views.rover = 'cockpit';
      },
    });
  }, W.body);
  await p.evaluate(() => window.__hold());
  await p.evaluate(() => window.__draw(4));
  return { p, ctx };
}

async function snap(P, fn, arg, n = 10) {
  await P.p.evaluate(fn, arg);
  await P.p.evaluate((n) => window.__draw(n), n);
  await P.p.evaluate(fn, arg);
  await P.p.evaluate(() => window.__draw(2));
  return P.p.screenshot();
}
let labelPage = null;
const canvasPage = async () => { if (!labelPage) labelPage = await (await browser.newContext()).newPage(); return labelPage; };
async function label(file, png, lines) {
  const q = await canvasPage(), wrapped = lines.flatMap((t) => t.match(/.{1,112}(?:\s|$)|\S+/g).map((x) => x.trimEnd()));
  const b64 = await q.evaluate(async ([data, lines]) => {
    const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()), bar = 12 + lines.length * 24, c = new OffscreenCanvas(bm.width, bm.height + bar), g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bm, 0, 0);
    g.fillStyle = '#eee'; g.font = '18px monospace'; lines.forEach((s, i) => g.fillText(s, 10, bm.height + 26 + i * 24));
    const u = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer());
    let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
    return btoa(s);
  }, [png.toString('base64'), wrapped]);
  fs.writeFileSync(path.join(OUT, file), Buffer.from(b64, 'base64'));
  console.log('wrote', file);
}
const small = async (png) => (await canvasPage()).evaluate(async (data) => { const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()), c = new OffscreenCanvas(320, 180), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0, 320, 180); return Array.from(g.getImageData(0, 0, 320, 180).data); }, png.toString('base64'));
const lumaOf = (rgba) => { let s = 0, s2 = 0, n = 0; for (let y = 30; y < 150; y++) for (let x = 60; x < 260; x++) { const i = (y * 320 + x) * 4, l = 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]; s += l; s2 += l * l; n++; } return { mean: +(s / n).toFixed(1), spread: +Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2)).toFixed(1) }; };

/** The weather grid (tools' read-out): cells with the covers. */
async function grid(P, sun) {
  const nx = 240, ny = 100, box = [-50, 55, -180, 180];
  await P.p.evaluate(() => window.__sc.freeAt(20, 90, 4000, 90, 5, 1.25));
  await P.p.evaluate(() => window.__draw(4));
  const g = await P.p.evaluate(async ([b, nx, ny, sun]) => window.__sc.wx(...b, nx, ny, sun), [box, nx, ny, sun]);
  const cells = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const v = g.slice((j * nx + i) * 16, (j * nx + i) * 16 + 16);
    const [ci, cs, as, ns, ac, cc, cb, cu, sys, hum, ins, zt, mp, shSt] = v;
    cells.push({ lat: box[0] + ((j + 0.5) / ny) * (box[1] - box[0]), lon: box[2] + ((i + 0.5) / nx) * 360, ci, cs, as, ns, ac, cc, cb, cu, sys, hum, ins, zt, mp, shSt });
  }
  return cells;
}
/** A land site under a clear sky with cumulus (tower: with the most unstable humid air), in daylight. */
async function findSite(P, key, tower) {
  if (numbers[key]) return numbers[key];
  for (const dt of [0, 21600, 43200, 64800]) {
    await P.p.evaluate((mt) => window.__sc.freeze(mt), MT0 + dt);
    const cells = await grid(P, 0.65);
    const good = cells.filter((c) => c.ns < 0.05 && c.as < 0.15 && c.ac < 0.25 && c.cb < (tower ? 0.4 : 0.1) && c.cu > (tower ? 0.45 : 0.35) && c.hum > 0.4 && (!tower || c.ins > 0.6))
      .sort((a, b) => (tower ? b.ins * b.hum - a.ins * a.hum : b.cu - a.cu));
    for (const c of good.slice(0, 400)) {
      const ok = await P.p.evaluate(([c]) => { const S = window.__sc; const s = S.sun(c.lat, c.lon); if (S.wet(c.lat, c.lon) || s < 0.45 || s > 0.85) return false; const h = S.relief(c.lat, c.lon); return h < 1800 && [[0.02, 0], [-0.02, 0], [0, 0.02], [0, -0.02]].every(([a, b]) => !S.wet(c.lat + a, c.lon + b) && Math.abs(S.relief(c.lat + a, c.lon + b) - h) < 250); }, [c]);
      if (ok) { const site = { lat: c.lat, lon: c.lon, mt: MT0 + dt, groundM: await P.p.evaluate(([c]) => window.__sc.relief(c.lat, c.lon), [c]), hum: +c.hum.toFixed(2), ins: +c.ins.toFixed(2), cu: +c.cu.toFixed(2) }; note(key, site); return site; }
    }
  }
  return null;
}
/** A cumulus cell near the site: looked straight down on with the march's own opacity (window.__c3dbg = 1: green), then from the side for its base and top. big: the widest. */
async function findCell(P, key, site, big) {
  if (numbers[key]) return numbers[key];
  const F = focalOf(FOV), alt = site.groundM + (big ? 16000 : 9000), mid = site.groundM + 1800;
  await P.p.evaluate(() => { window.__c3dbg = 1; });
  const down = await small(await snap(P, ([s, alt]) => window.__sc.freeAt(s.lat, s.lon, alt, 0, -89.8, 1.25), [site, alt], 8));
  const mask = new Uint8Array(320 * 180); for (let i = 0; i < 320 * 180; i++) mask[i] = down[i * 4 + 1] > 170 ? 1 : 0;
  const bs = blobs(mask, 320, 180).filter((b) => b.n > 25 && b.x0 > 0 && b.y0 > 0 && b.x1 < 319 && b.y1 < 179);
  if (!bs.length) { await P.p.evaluate(() => { window.__c3dbg = 0; }); console.log('no cell from above', key); return null; }
  const score = (b) => (big ? b.n : b.n / (1 + Math.hypot(b.cx - 160, b.cy - 90) / 40));
  const b = bs.sort((x, y) => score(y) - score(x))[0], mpp = (alt - mid) / F;
  let sx = 0, sy = 0, sw = 0;
  for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) { const g = down[(y * 320 + x) * 4 + 1]; if (g > 170) { const w = (g / 255) ** 6; sx += x * w; sy += y * w; sw += w; } }
  const ll = await P.p.evaluate(([x, y, h]) => window.__sc.pixel(x, y, h, 1.25), [sx / sw, sy / sw, mid]);
  const cell = { lat: ll.lat, lon: ll.lon, mt: site.mt, widthM: Math.round(Math.max(b.x1 - b.x0 + 1, b.y1 - b.y0 + 1) * mpp), coverShare: +(mask.reduce((s, x) => s + x, 0) / 57600).toFixed(3) };
  // from the side, at its middle's height: the lowest and highest cloudy rows in the columns its width covers
  const dist = Math.max(4000, cell.widthM * 1.6), south = await P.p.evaluate(([c, d]) => window.__sc.off(c, -d), [cell, dist]), eye = site.groundM + 2200;
  const side = await small(await snap(P, ([s, eye]) => window.__sc.freeAt(s.lat, s.lon, eye, 0, 0, 1.25), [south, eye], 8));
  const half = Math.max(4, Math.round((Math.min(cell.widthM, 2500) / 2 / dist) * F));
  const m2 = new Uint8Array(320 * 180); for (let y = 0; y < 180; y++) for (let x = 160 - half; x < 160 + half; x++) m2[y * 320 + x] = side[(y * 320 + x) * 4 + 1] > 150 ? 1 : 0;
  const s2 = blobs(m2, 320, 180)[0];
  cell.baseAsl = s2 ? Math.round(eye - ((s2.y1 - 90) * dist) / F) : mid - 400;
  cell.topAsl = s2 ? Math.round(eye + ((90 - s2.y0) * dist) / F) : mid + 500;
  cell.baseAglM = Math.round(cell.baseAsl - site.groundM); cell.depthM = cell.topAsl - cell.baseAsl;
  await P.p.evaluate(() => { window.__c3dbg = 0; });
  note(key, cell);
  return cell;
}

/** The height flown "inside": two fifths of the way up the cell (near its top the light of the break-out shows through), with the march's own opacity ahead there. */
async function insideAlt(P, cell) {
  const alt = Math.round(cell.baseAsl + 0.4 * cell.depthM);
  await P.p.evaluate(() => { window.__c3dbg = 1; });
  const op = await small(await snap(P, ([s, alt]) => window.__sc.freeAt(s.lat, s.lon, alt, 0, 0, 1.25), [cell, alt], 4));
  await P.p.evaluate(() => { window.__c3dbg = 0; });
  let sum = 0; for (let y = 70; y < 110; y++) for (let x = 130; x < 190; x++) sum += op[(y * 320 + x) * 4 + 1];
  return { alt, opacity: +(sum / 2400 / 255).toFixed(2) };
}

async function shot(P, file, fn, arg, lines, n) {
  const t0 = Date.now(), png = await snap(P, fn, arg, n);
  const fog = lumaOf(await small(png));
  note(`shot-${file}`, fog);
  await label(file, png, lines(fog));
  return Date.now() - t0;
}

async function world(name) {
  const W = WORLD[name], P = await openPage(W);
  const head = (what) => `${TAG.toUpperCase()} - ${W.name}, 320x180 HIGH. ${what}`;
  const site = await findSite(P, `${name}-site`, false);
  if (site) {
    await P.p.evaluate((mt) => window.__sc.freeze(mt), site.mt);
    const cell = await findCell(P, `${name}-cell`, site, false);
    const sunHead = await P.p.evaluate(([s]) => window.__sc.sunHead(s.lat, s.lon), [site]);
    const where = `${site.lat.toFixed(2)} ${site.lon.toFixed(2)}, ground ${Math.round(site.groundM)} m${cell ? `; cumulus base ${cell.baseAglM} m above ground, ${cell.depthM} m deep, about ${cell.widthM} m wide` : ''}`;
    if (want('cab')) {
      const view = cell ? await P.p.evaluate(([c]) => window.__sc.off(c, -3500), [cell]) : site;
      for (const [k, pitch] of [['horizon', 2], ['up', 22]]) {
        await shot(P, `${name}-cab-${k}-${TAG}.jpg`, ([s, pitch]) => { window.__sc.rover(s.lat, s.lon, 0); window.__pilot.session.look = { on: true, yaw: 0, pitch: (-pitch * Math.PI) / 180, roll: 0 }; }, [view, pitch],
          () => [head(`From the ground, rover cab${pitch > 5 ? ', head turned up' : ''}, the cumulus 3.5 km ahead.`), where], 14);
      }
    }
    if (want('ship') && cell) {
      const inside = await insideAlt(P, cell);
      note(`${name}-inside`, inside);
      const back = Math.max(1100, cell.widthM * 0.9);
      for (const [k, alt, b, what] of [['300m', site.groundM + 300, back, '300 m above the ground, the cumulus ahead'], ['base', cell.baseAsl + 30, back * 0.8, 'at the cloud base'],
        ['inside', inside.alt, 0, 'INSIDE the cumulus'], ['top', cell.topAsl + 60, 250, 'breaking out above the top']]) {
        const from = b ? await P.p.evaluate(([c, d]) => window.__sc.off(c, -d), [cell, b]) : cell;
        await shot(P, `${name}-ship-${k}-${TAG}.jpg`, ([s, alt]) => window.__sc.ship(s.lat, s.lon, alt, 0), [from, alt],
          (f) => [head(`Ship (138 m), chase view, ${what}: ${Math.round(alt - site.groundM)} m above ground.`), `${where}. Middle of the picture: brightness ${f.mean}, spread ${f.spread}.`], 14);
      }
      for (const d of [400, 0]) {
        const from = d ? await P.p.evaluate(([c, d]) => window.__sc.off(c, -d), [cell, d]) : cell;
        await shot(P, `${name}-fly-${String(d).padStart(3, '0')}m-${TAG}.jpg`, ([s, alt]) => window.__sc.freeAt(s.lat, s.lon, alt, 0, 0, 1.25), [from, inside.alt],
          (f) => [head(`No ship: ${d ? `${d} m short of the cell's middle` : "in the cell's middle"}.`), `Middle of the picture: brightness ${f.mean}, spread ${f.spread}.`], 12);
      }
    }
    void sunHead;
  }
  if (want('tower')) {
    const ts = await findSite(P, `${name}-tower-site`, true);
    if (ts) {
      await P.p.evaluate((mt) => window.__sc.freeze(mt), ts.mt);
      const cell = await findCell(P, `${name}-tower`, ts, true);
      if (cell) {
        const d = Math.max(3200, cell.widthM * 0.9), from = await P.p.evaluate(([c, a, r]) => window.__sc.off(c, -a, -r), [cell, d, d * 0.32]);
        const where = `${ts.lat.toFixed(2)} ${ts.lon.toFixed(2)}, humidity ${ts.hum}, instability ${ts.ins}. The biggest cell near: ${cell.widthM} m wide, base ${cell.baseAglM} m, ${cell.depthM} m deep.`;
        await shot(P, `${name}-tower-chase-${TAG}.jpg`, ([s, alt]) => window.__sc.ship(s.lat, s.lon, alt, 0), [from, cell.baseAsl + Math.min(700, cell.depthM * 0.4)], () => [head(`Ship (138 m) beside the big cumulus, chase view, ${Math.round(d)} m short of it.`), where], 14);
        await shot(P, `${name}-tower-ground-${TAG}.jpg`, ([s, alt]) => window.__sc.freeAt(s.lat, s.lon, alt, 0, 14, 1.25), [await P.p.evaluate(([c]) => window.__sc.off(c, -8000), [cell]), ts.groundM + 150], () => [head('From 150 m up, 8 km off.'), where], 10);
      }
    }
  }
  if (want('fog')) {
    let fs0 = numbers[`${name}-fog-site`];
    if (!fs0) {
      // (the first pass for a humid clear dawn, then looser ones)
      for (const [minHum, maxIns, s0, s1] of [[0.7, 0.35, 0.1, 0.17], [0.62, 0.45, 0.08, 0.2]]) for (let dt = 0; dt < 86400 && !fs0; dt += 7200) {
        await P.p.evaluate((mt) => window.__sc.freeze(mt), MT0 + dt);
        const cells = await grid(P, 0.13);
        const good = cells.filter((c) => c.hum > minHum && c.sys < 0.55 && c.ins < maxIns && Math.abs(c.lat) < 52);
        const found = await P.p.evaluate(([good, s0, s1]) => {
          const S = window.__sc;
          let best = null, tried = 0;
          for (const c of good) {
            const s = S.sun(c.lat, c.lon);
            if (s < s0 || s > s1 || S.wet(c.lat, c.lon)) continue;
            // (dawn, not dusk: the sun coming up)
            if (S.sunHead(c.lat, c.lon) <= 0) continue;
            // the deepest valley within about 12 km: the ground's range round a low point
            const h = [];
            for (let a = -6; a <= 6; a++) for (let b = -6; b <= 6; b++) h.push({ lat: c.lat + a * 0.018, lon: c.lon + b * 0.018 / Math.cos((c.lat * Math.PI) / 180), h: S.relief(c.lat + a * 0.018, c.lon + b * 0.018 / Math.cos((c.lat * Math.PI) / 180)) });
            h.sort((x, y) => x.h - y.h);
            const low = h[2], range = h[h.length - 3].h - low.h;
            if (low.h > 2000 || S.wet(low.lat, low.lon)) continue;
            const score = Math.min(range, 900) + c.hum * 300;
            if (!best || score > best.score) best = { score, lat: low.lat, lon: low.lon, groundM: low.h, rangeM: range, hum: c.hum, ins: c.ins };
            if (++tried > 120) break;
          }
          return best;
        }, [good, s0, s1]);
        if (found && found.rangeM > 120) fs0 = { ...found, mt: MT0 + dt };
      }
      if (fs0) note(`${name}-fog-site`, fs0);
    }
    if (fs0) {
      await P.p.evaluate((mt) => window.__sc.freeze(mt), fs0.mt);
      const sh = await P.p.evaluate(([s]) => window.__sc.sunHead(s.lat, s.lon), [fs0]);
      const where = `${fs0.lat.toFixed(2)} ${fs0.lon.toFixed(2)}, dawn, humidity ${fs0.hum.toFixed(2)}, valley floor ${Math.round(fs0.groundM)} m, the ground round it rises ${Math.round(fs0.rangeM)} m.`;
      for (const [k, up, back, pitch, what] of [['valley', 420, 3500, -8, 'from 420 m over the floor, looking across the valley'], ['floor', 40, 0, 1, '40 m over the valley floor'], ['above', 800, 4000, -12, 'from 800 m up']]) {
        const from = back ? await P.p.evaluate(([c, d, h]) => window.__sc.off(c, -d * Math.cos((h * Math.PI) / 180), -d * Math.sin((h * Math.PI) / 180)), [fs0, back, sh + 60]) : fs0;
        await shot(P, `${name}-fog-${k}-${TAG}.jpg`, ([s, alt, h, pitch]) => window.__sc.freeAt(s.lat, s.lon, Math.max(alt, window.__sc.relief(s.lat, s.lon) + 40), h, pitch, 1.25), [from, fs0.groundM + up, sh + 60, pitch], () => [head(`Valley fog at dawn, ${what}.`), where], 14);
      }
    }
  }
  await P.ctx.close();
}

try {
  for (const n of WORLDS) await world(n);
} finally {
  await browser.close();
  srv.close();
}
