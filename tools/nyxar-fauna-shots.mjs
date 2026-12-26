// Nyxar's own animals in the real game (docs/worlds/kelvaris-nyxar/nyxar-fauna/): index.html in Chromium (SwiftShader here; --realgpu for the installed Chrome on
// a real card, tools/browser-launch.mjs), 1X on the HIGH preset, terrain version 3. For each picture the herd (or flock) nearest a place in the fog canyons is
// found, the clock held, and the free camera set by it. The herds are held calm.
//   node tools/nyxar-fauna-shots.mjs [--out DIR] [--only name,name] [--mt N] [--realgpu]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchOptions, loadChromium, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'worlds', 'kelvaris-nyxar', 'nyxar-fauna'))), ONLY = opt('--only', '').split(',').filter(Boolean);
const MT = Number(opt('--mt', 958163900)); // (the sun 18 degrees up over the canyons: the fog thinned)
const REAL = realGpu(args), SYSTEM = 'mw1:-1.0.0.11', BODY = 'pnm', PLACE = { lat: 62.05, lon: -7.57 };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
const PATCH = { '/src/render/gpu/context.js': [['WARM_LIMIT_MS = 150000, STEP_LIMIT_MS = 45000, BUDGET_MS = 60000', 'WARM_LIMIT_MS = 1800000, STEP_LIMIT_MS = 900000, BUDGET_MS = 900000']] };

// camera: [ahead (the animal's own), aside, up] m from the chosen animal; look: the same, what it looks at
const SHOTS = {
  'tarstrider': { sp: 'tarstrider', cam: [11, 22, 3.6], look: [0, 0, 4.1], fov: 0.95 },
  'tarstrider-herd': { sp: 'tarstrider', cam: [38, 34, 9], look: [-6, -4, 3], fov: 1.1, herd: true },
  'tarback': { sp: 'tarback', cam: [3.6, 3.8, 1.7], look: [0, 0, 0.7], fov: 0.95 },
  'tarback-herd': { sp: 'tarback', cam: [11, 11, 4.5], look: [-1, -2, 0.3], fov: 1.05, herd: true },
  'misthound': { sp: 'misthound', cam: [3.0, 3.6, 1.4], look: [0.1, 0, 0.9], fov: 0.95 },
  'misthound-pack': { sp: 'misthound', cam: [11, 9, 3], look: [-1, -1, 0.7], fov: 1.0, herd: true },
  'skimmer': { sp: 'skimmer', cam: [4, 9, -1.5], look: [0, 0, 0], fov: 0.95 },
  'skimmer-top': { sp: 'skimmer', cam: [-9, 4, 5], look: [1, 0, -0.5], fov: 0.95 },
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
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.renderScale', '1');
      localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu', tone: 'filmic', bakedLight: true, renderScale: 1, aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: 'high', dof: false }));
    } catch { /* fine */ }
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if ((m.type() === 'error' && !/404/.test(m.text())) || /fauna:|shader|would not build/i.test(m.text())) console.log('console', m.type(), m.text().slice(0, 600)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${SYSTEM}&terrain=unified&terrainv=3${REAL ? '' : '&gpureal=1&gpusea=1&gpuground=1&gpuframe=1'}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.waitForTimeout(2500);
  // (SwiftShader's frames take over 1.5 s: the card's watchdog would give the frame to the processor; a quick frame told to it keeps the count down, as tools/fauna-shots.mjs does)
  if (!REAL) await p.evaluate(async () => { const C = await import('/src/render/gpu/context.js'); setInterval(() => C.gpuFrameTook(0, true), 300); });
  await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 300000 }).catch(() => console.log('the card frame did not come on'));
  const view = (q) => p.evaluate(async ([q, BODY, PLACE, MT]) => {
    const W = await import('/src/flight/world3d.js'), H = await import('/src/flight/herds.js'), G = await import('/src/flight/gpu-herds.js'), WH = await import('/src/flight/wild-herds.js'), C = await import('/src/flight/craft.js');
    const pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], v3 = W.v3, D = Math.PI / 180, R = body.R * 1000;
    Object.defineProperty(pl.session, 't', { configurable: true, get: () => 8, set: () => {} }); pl.session.mt0 = MT - 8; W.advance(sc, MT);
    H.HERD_OPTS.calm = true;
    const n0 = W.atLatLon(body, PLACE.lat * D, PLACE.lon * D), eye0 = v3.mul(n0, body.R + W.relief(body, n0) + 0.02);
    let P0, hd, up, east, north, herdC, info;
    if (q.sp === 'skimmer') {
      const sp = H.fliersOf(body)[0];
      await G.loadHerdModels([sp]);
      let best = null;
      for (let i = 0; i < 80 && !best; i++) { const n = v3.norm(v3.add(n0, v3.mul(W.rockFrame(body, n0).north, (i * 700) / R))); const list = WH.wildFliers({ flier: sp }, body, v3.mul(n, body.R + W.relief(body, n) + 0.03), 8, []); if (list.length) best = list.sort((a, b) => a.dist - b.dist)[0]; }
      east = best.herd.east; north = best.herd.north; up = best.n; hd = best.state.hd; P0 = best.G; info = { flock: true };
    } else {
      const sp = H.SPECIES_HERD[q.sp];
      await G.loadHerdModels([sp]);
      const dth = sp.cellM / 1000 / body.R, lat = PLACE.lat * D, lon = PLACE.lon * D, i0 = Math.floor(lat / dth), found = [];
      for (let i = i0 - 12; i <= i0 + 12; i++) {
        const dph = dth / Math.max(0.15, Math.cos((i + 0.5) * dth)), j0 = Math.floor(lon / dph);
        for (let j = j0 - 12; j <= j0 + 12; j++) { const h = H.herdAt(body, sp, i, j); if (h && h.count >= 2) found.push({ h, score: v3.len(v3.sub(h.n, n0)) * R + 4000 * H.slopeAt(body, h.n, 40) }); }
      }
      found.sort((a, b) => a.score - b.score);
      const h = found[0].h;
      const members = h.members.map((m) => { const s = H.wander(body, h, m, 8); const n = H.placeOf(body, h, s.x, s.y); return { m, s, n, P: v3.mul(n, body.R + W.relief(body, n)) }; });
      const one = members.find((x) => !x.m.young) || members[0];
      east = h.east; north = h.north; up = one.n; hd = one.s.hd; P0 = one.P; info = { herd: h.id, count: h.count };
      if (q.herd) herdC = v3.mul(members.reduce((a, x) => v3.add(a, x.P), [0, 0, 0]), 1 / members.length);
    }
    const F = v3.norm(v3.add(v3.mul(east, Math.cos(hd)), v3.mul(north, Math.sin(hd))));
    // the side the star is on, so the animal is seen lit
    const Lb = W.toBody(body, v3.norm(v3.mul(body.c, -1)));
    let Rv = v3.norm(v3.cross(F, up));
    if (v3.dot(Rv, Lb) < 0) Rv = v3.mul(Rv, -1);
    const base = herdC || P0, at = (a) => v3.add(base, v3.mul(v3.add(v3.add(v3.mul(F, a[0]), v3.mul(Rv, a[1])), v3.mul(up, a[2])), 0.001));
    let P = at(q.cam);
    if (q.sp !== 'skimmer') { const floor = body.R + W.relief(body, v3.norm(P)) + 0.0012; if (v3.len(P) < floor) P = v3.mul(v3.norm(P), floor); }
    const f = v3.norm(v3.sub(at(q.look), P)), upP = v3.norm(P), rr = v3.norm(v3.cross(f, upP)), u = v3.cross(rr, f);
    const sh = pl.session.ship; sh.dock = null; sh.atSpire = null; pl.session.inside = false; pl.session.look = null; pl.session.rover = null; sh.fr = { kind: 'spin', id: body.id };
    sh.p = v3.add(P, v3.mul(upP, 3)); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false; pl.dev.flying = 'ship';
    if (!pl.session.fcam) pl.enterFreeCam();
    const wf = W.fromBody(body, f), wu = W.fromBody(body, u);
    Object.assign(pl.session.fcam, { p: v3.add(body.c, W.fromBody(body, P)), f: wf, r: v3.cross(wf, wu), u: wu, hud: false, note: null, fov: q.fov });
    void C;
    return { ...info, dist: +(v3.len(v3.sub(P, P0)) * 1000).toFixed(1), sunSin: +v3.dot(up, Lb).toFixed(2) };
  }, [q, BODY, PLACE, MT]);
  let first = true;
  for (const [name, q] of Object.entries(SHOTS)) {
    if (ONLY.length && !ONLY.includes(name)) continue;
    const r = await view(q);
    await p.waitForTimeout(first ? 20000 : 6000);
    first = false;
    await view(q);
    await p.waitForTimeout(3000);
    await p.screenshot({ path: path.join(OUT, `${name}.jpg`), type: 'jpeg', quality: 90 });
    const stats = await p.evaluate(async () => { const s = window.__pilot.dev.stats(), W = await import('/src/fauna/herd-warm.js'), r = window.__pilot.renderer; return { frameOn: window.__pilot.dev.frameOn(), left: s.leftovers, scene: s.gpuScene, warm: W.faunaWarmState(), cells: r.herds && [...r.herds.cells.values()].filter(Boolean).length, sink: r.herdPend && { kin: r.herdPend.kin.length, drawn: r.herdPend.drawn } }; });
    console.log(name, JSON.stringify(r), JSON.stringify(stats));
  }
} finally { await browser.close(); srv.close(); }
