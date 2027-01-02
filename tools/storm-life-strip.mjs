// The giants' storms over time (2027-01-02, docs/storm-life/README.md): storms born, growing, drifting, merging, dying (src/flight/storm-life.js).
//
//   <tag>-<giant>-map.png    the system map's face (giant-mapface.js: the card's storms, the same float64 code the game paints the map with, run here in Node) every
//                            --every game days across a game year: a grid, read left to right and down (day 0, N, 2N ...), the whole world (longitude 0 to 360 left to right)
//   <tag>-<giant>-card.png   the flight's far view (the real game in Chromium: SwiftShader here, the card with --realgpu) every --card-every game days: the ship held
//                            2.6 radii from its middle, 30 degrees north over one longitude of the world (turned with it), the giant turned so that longitude stands 25 degrees past noon
//   <tag>-<giant>.txt        the storms alive at each date (storm-life.js lifeStorms): kind, latitude, longitude, width, life, phase, age
// Giants: mavis (Mavis 1102), ice (the ice giant beside it), jupiter, saturn, neptune (Sol), gen (p9 of mw1:0.0.0.14, a generated giant).
//
//   node tools/storm-life-strip.mjs [--only mavis,saturn] [--every 30] [--card-every 60] [--no-card] [--days 365] [--start MT] [--tag life] [--out DIR] [--realgpu]
//
// --start: the mission time of day 0 (default the tests' 958022642 s). SwiftShader's card shots take ~10 s each; --realgpu the owner's card:
// `node tools/storm-life-strip.mjs --realgpu --tag rtx`.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const TAG = opt('--tag', 'life'), OUT = path.resolve(opt('--out', path.join(HERE, 'docs', 'storm-life', 'shots')));
const ONLY = opt('--only', 'mavis,ice,jupiter,saturn,neptune,gen').split(','), EVERY = +opt('--every', 30), CEVERY = +opt('--card-every', 60), DAYS = +opt('--days', 365);
const MT0 = +opt('--start', 958022642), CARD = !args.includes('--no-card'), DAY = 86400;
const imp = (p) => import(pathToFileURL(path.join(HERE, p)).href);
const { loadData } = await imp('tools/node-data.mjs');
const { encodePng, decodePng } = await imp('tools/png.mjs');
const { mavisAt, iceGiantAt } = await imp('src/space/authored.js');
const { MW1_SEED } = await imp('src/space/world.js');
const { systemScene } = await imp('src/flight/world3d.js');
const { giantMapFaceNow } = await imp('src/flight/giant-mapface.js');
const { weatherOf } = await imp('src/flight/atmosphere.js');
const { lifeStorms, mainNow } = await imp('src/flight/storm-life.js');
const { TEX_W, TEX_H } = await imp('src/render/celestial.js');
const space = loadData().space, M = mavisAt(MW1_SEED, space), I = iceGiantAt(MW1_SEED, space);
const GIANTS = {
  mavis: { systemId: M.systemId, bodyId: M.bodyId }, ice: { systemId: I.systemId, bodyId: I.bodyId },
  jupiter: { systemId: 'real:sol', bodyId: 'jupiter' }, saturn: { systemId: 'real:sol', bodyId: 'saturn' }, neptune: { systemId: 'real:sol', bodyId: 'neptune' },
  gen: { systemId: 'mw1:0.0.0.14', bodyId: 'p9' },
};
fs.mkdirSync(OUT, { recursive: true });
const DEG = 180 / Math.PI, written = [];

/** Images (each { w, h, data RGBA }) as a grid, cols wide, 3 px of dark between. */
function grid(imgs, cols) {
  const w = imgs[0].w, h = imgs[0].h, g = 3, rows = Math.ceil(imgs.length / cols), W = cols * w + (cols - 1) * g, H = rows * h + (rows - 1) * g, data = new Uint8Array(W * H * 4);
  for (let i = 0; i < data.length; i += 4) { data[i] = 24; data[i + 1] = 24; data[i + 2] = 30; data[i + 3] = 255; }
  imgs.forEach((im, k) => {
    const x0 = (k % cols) * (w + g), y0 = Math.floor(k / cols) * (h + g);
    for (let y = 0; y < h; y++) data.set(im.data.subarray(y * w * 4, (y + 1) * w * 4), ((y0 + y) * W + x0) * 4);
  });
  return { w: W, h: H, data };
}
const half = (im) => {
  const w = im.w >> 1, h = im.h >> 1, data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) { const a = (q, r) => im.data[((2 * y + r) * im.w + 2 * x + q) * 4 + c]; data[(y * w + x) * 4 + c] = (a(0, 0) + a(1, 0) + a(0, 1) + a(1, 1)) >> 2; }
  return { w, h, data };
};
const lonDeg = (l) => Math.round((((l * DEG) % 360) + 360) % 360);

// ───────── the map strips (Node) ─────────
const days = [];
for (let d = 0; d <= DAYS; d += EVERY) days.push(d);
for (const key of ONLY) {
  const at = GIANTS[key];
  if (!at) { console.log(`no giant ${key}`); continue; }
  const t0 = performance.now(), faces = [], lines = [];
  for (const d of days) {
    const mt = MT0 + d * DAY, sc = systemScene(MW1_SEED, at.systemId, space, mt), b = sc.byId[at.bodyId], W = weatherOf(b);
    const F = giantMapFaceNow(b, sc.texSeed, mt + (sc.wlead || 0), mt), data = new Uint8Array(TEX_W * TEX_H * 4);
    // (the face's rows run south to north; the picture's top is the north)
    for (let j = 0; j < TEX_H; j++) for (let i = 0; i < TEX_W; i++) { const s = ((TEX_H - 1 - j) * TEX_W + i) * 3, o = (j * TEX_W + i) * 4; data[o] = F.data[s]; data[o + 1] = F.data[s + 1]; data[o + 2] = F.data[s + 2]; data[o + 3] = 255; }
    faces.push({ w: TEX_W, h: TEX_H, data });
    const Mn = mainNow(W, mt), L = lifeStorms(W, mt);
    lines.push(`day ${d}: the weather's storm ${W.storm && W.storm.life === 'cycle' ? (Mn.alive ? `alive (k ${Mn.k.toFixed(2)}, ${Math.round(Mn.age / DAY)} days old)` : 'gone') : 'permanent'}; ${L.length} lifecycle storms`);
    for (const s of L) lines.push(`  ${s.name.padEnd(18)} ${(s.lat * DEG).toFixed(1).padStart(6)} lat ${String(lonDeg(s.lon)).padStart(3)} lon  w ${s.w.toFixed(3)}  k ${s.k.toFixed(2)} ob ${s.ob.toFixed(2)}  ${s.phase.padEnd(8)} ${(s.age / DAY).toFixed(1)} of ${(s.life / DAY).toFixed(0)} days  lightning ${s.act.toFixed(2)}`);
  }
  const f = path.join(OUT, `${TAG}-${key}-map.png`);
  fs.writeFileSync(f, encodePng(grid(faces, 4)));
  fs.writeFileSync(path.join(OUT, `${TAG}-${key}.txt`), `${key}: every ${EVERY} game days from mission time ${MT0} s (storm-life.js)\n${lines.join('\n')}\n`);
  written.push(path.relative(HERE, f));
  console.log(`${key}: ${days.length} map faces in ${((performance.now() - t0) / 1000).toFixed(1)} s -> ${path.relative(HERE, f)}`);
}

// ───────── the card strips (the real game in Chromium) ─────────
if (CARD) {
  const { loadChromium, launchOptions, realGpu } = await imp('tools/browser-launch.mjs');
  const REAL = realGpu(args);
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.wasm': 'application/wasm', '.bin': 'application/octet-stream' };
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(HERE, u === '/' ? 'index.html' : u);
    if (!file.startsWith(HERE)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const chromium = await loadChromium(), browser = await chromium.launch(launchOptions(REAL));
  const cdays = [];
  for (let d = 0; d <= DAYS; d += CEVERY) cdays.push(d);
  try {
    for (const key of ONLY) {
      const at = GIANTS[key];
      if (!at) continue;
      const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
      await ctx.addInitScript(() => {
        try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.filmGrain', '0'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu', renderScale: 1 })); } catch { /* fine */ }
      });
      const p = await ctx.newPage();
      p.setDefaultTimeout(480000);
      p.on('pageerror', (e) => console.log('page error:', e.message));
      await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${encodeURIComponent(at.systemId)}&renderer=gpu&gpuframe=1`);
      await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 240000 });
      await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 480000 }).catch(() => console.log('no card frame: the processor draws'));
      await p.evaluate(() => window.__pilot.takeHelm());
      await p.waitForTimeout(1500);
      const imgs = [];
      for (const d of cdays) {
        await p.evaluate(async ([BODY, MT]) => {
          const Wd = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sc = s.scene, b = sc.byId[BODY], V = Wd.v3, sh = s.ship;
          if (pl.freeCam) pl.leaveFreeCam();
          s.mt0 += MT - (s.mt0 + s.t); // (the mission clock jumped to the date: the pilot advances the scene to mt0 + t each frame)
          sc.wlead = 0;
          Wd.advance(sc, MT);
          // (the giant turned so the longitude looked at stands 25 degrees past noon)
          const lon = 0.6, ax = b.basis[2], Ld = V.norm(V.mul(b.c, -1)), perp = V.norm(V.sub(Ld, V.mul(ax, V.dot(Ld, ax))));
          const n = Wd.rotate(Wd.atLatLon(b, 0, lon), b.axis, b.spin), np = V.norm(V.sub(n, V.mul(ax, V.dot(n, ax))));
          b.spin0 = (b.spin0 || 0) - Math.atan2(V.dot(V.cross(perp, np), ax), V.dot(perp, np)) + 0.44;
          Wd.advance(sc, MT);
          Object.assign(sh, { dock: null, atSpire: null, dockSpire: null, lift: null, gear: false, mode: 'normal', throttle: 0, hull: 1, fuel: 1, heat: 0.1, shield: 1, redline: null, rlAsk: null, rot: [0, 0, 0], v: [0, 0, 0] });
          s.inside = false; s.at = null; s.comms.length = 0; s.views.ship = 'cockpit';
          const e = Wd.atLatLon(b, 0.52, lon), p0 = V.add(b.c, V.mul(e, b.R * 2.6)), f = V.norm(V.sub(b.c, p0)), ref = b.basis[2], up = V.norm(V.sub(ref, V.mul(f, V.dot(ref, f)))); // (30 degrees up: clear of a ring's plane)
          const B = C.ortho(f, up); sh.fr = { kind: 'spin', id: b.id }; sh.p = V.sub(p0, b.c); sh.f = B.f; sh.r = B.r; sh.u = B.u;
        }, [at.bodyId, MT0 + d * DAY]);
        await p.waitForTimeout(REAL ? 1500 : 9000);
        imgs.push(half(decodePng(await p.screenshot())));
      }
      const f = path.join(OUT, `${TAG}-${key}-card.png`);
      fs.writeFileSync(f, encodePng(grid(imgs, 4)));
      written.push(path.relative(HERE, f));
      console.log(`${key}: ${cdays.length} card views -> ${path.relative(HERE, f)} (${REAL ? 'real card' : 'SwiftShader'})`);
      await ctx.close();
    }
  } finally { await browser.close(); srv.close(); }
}
console.log(`${written.length} strips: ${written.join(', ')}`);
