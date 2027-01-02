// The rings' rocks and the rings themselves (docs/ring-rocks/README.md): the real game at 1X on the HIGH preset in the card's one frame, the free camera held still
// in and round three ringed worlds (Saturn in Sol, Mavis 1102, and a generated giant: Ker 3867 h) and in an asteroid belt's cluster: from orbit, approaching the
// ring's plane, inside the layer among the rocks, backlit (looking at the star through the ring), at a resource extraction site. Each picture's numbers (the field's
// rows, LODs, draws, triangles, the pass's ms) come from the renderer's stats; --time adds the frame's median time (gl.finish closes each frame).
//
//   node tools/ring-rocks-shots.mjs [--only saturn-orbit,...] [--out docs/ring-rocks/shots] [--scale 3] [--realgpu] [--time] [--before]
//     --before   also each view with the field off and the sheet as the processor draws it (?ringlook=0): before | after sheets
//   -> <out>/<scene>.png (and <scene>-before.png), <out>/sheet.png, <out>/numbers.json
// On SwiftShader (the default, the cloud container) the frame times are the software card's: for shape only. Playwright from $PLAYWRIGHT or
// /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'ring-rocks', 'shots'))), ONLY = opt('--only', '').split(',').filter(Boolean), K = Number(opt('--scale', 3)), TIME = args.includes('--time'), BEFORE = args.includes('--before'), REAL = realGpu(args);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream' };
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
const base = `http://127.0.0.1:${srv.address().port}`;
const Q = 'skipmenu=1&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gpufx=1&gputrack=1&gpureal=1';

async function open(system, extra = '') {
  const ctx = await browser.newContext({ viewport: { width: 320, height: 180 } });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu' })); } catch { /* fine */ }
    let at = null;
    const now = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window);
    performance.now = () => (at ?? now());
    window.requestAnimationFrame = (cb) => raf((ts) => cb(at ?? ts));
    window.__still = (on) => { at = on ? now() : null; };
    window.__realNow = now;
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(600000);
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('console error:', m.text().slice(0, 600)); else if (m.type() === 'warning' && /shader|ring rocks|framebuffer/i.test(m.text())) console.log('console warning:', m.text().slice(0, 600)); });
  await p.goto(`${base}/?${Q}&system=${system}${extra}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.evaluate(async () => {
    const G = await import('/src/render/graphics.js');
    for (const [id, v] of Object.entries(G.PRESETS.HIGH)) G.setGfx(id, v);
    G.setGfx('renderScale', 1); G.setGfx('renderer', 'gpu'); G.setGfx('dof', false);
    for (const id of ['grain', 'fringes', 'corners']) G.setGfx(id, 0);
    const R = await import('/src/flight/render.js'); R.SpaceRenderer.prototype.orbits = () => {}; R.SpaceRenderer.prototype.wells = () => {};
  });
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 300000 }).catch(() => console.log('the card frame did not come on'));
  return p;
}

/**
 * The free camera in a ring (or a belt's cluster), still: q { body ('mavis' for Mavis 1102, else a body id) | belt (a cluster's name, part of it), rr (radii out:
 * the ring's), site (at the ring's first resource site), phi (rad round the ring from the point under the star: 0 the sunlit side, pi in the world's shadow),
 * z (km over the ring's middle), look: 'planet' | 'sun' | [tangent, radial, up] (the view's direction in the ring's frame), dist (km: from the orbit view,
 * along the reverse of look), fov }. The ship is set a little way from the camera, in the ring, so its own solid rocks are round it as in play.
 */
const ringCam = (p, q) => p.evaluate(async (q) => {
  const W = await import('/src/flight/world3d.js'), Rg = await import('/src/flight/rings.js'), B = await import('/src/flight/belts.js'), pl = window.__pilot, s = pl.session, sc = s.scene, V = W.v3;
  if (pl.flying !== 'ship') pl.takeHelm();
  let ring, local = null;
  if (q.belt) { const cs = B.beltClusters(sc), c = cs.find((x) => x.name.includes(q.belt)) || cs[0]; ring = c.ring; if (q.site && c.site) local = c.site.local.slice(); }
  else { const body = q.body === 'mavis' ? sc.bodies.find((b) => b.b && b.b.authored === 'mavis') : sc.byId[q.body]; ring = Rg.ringOf(sc, body); if (q.site) local = Rg.sitesIn(sc, body)[0].local.slice(); }
  const Ls = V.norm(V.mul(ring.body.c, -1)), aSun = Math.atan2(V.dot(Ls, ring.e2), V.dot(Ls, ring.e1)), a = aSun + (q.phi || 0);
  const rad = [Math.cos(a), Math.sin(a), 0], tan = [-Math.sin(a), Math.cos(a), 0];
  if (!local && q.rr === 'dense') { // (the densest radius of its rocks, as the field has them)
    const F = await import('/src/flight/ring-field.js');
    let best = -1; for (let x = ring.inner; x < ring.outer; x += (ring.outer - ring.inner) / 2000) { const d = F.structDensity(ring, x); if (d > best) { best = d; q.rrKm = x; } }
  }
  if (!local) { const rr = q.rrKm ?? q.rr * (ring.cluster ? 1 : ring.body.R); local = [rad[0] * rr, rad[1] * rr, 0]; }
  local[2] = (q.z || 0) * (q.litSide && V.dot(Ls, ring.axis) < 0 ? -1 : 1); // (litSide: on the star's side of the plane, the ring's lit face)
  if (q.litSide && V.dot(Ls, ring.axis) < 0 && Array.isArray(q.look)) q.look = [q.look[0], q.look[1], -q.look[2]];
  const toW = (l) => V.add(ring.body.c, V.add(V.add(V.mul(ring.e1, l[0]), V.mul(ring.e2, l[1])), V.mul(ring.axis, l[2])));
  const dirW = (d) => V.norm(V.add(V.add(V.mul(ring.e1, d[0]), V.mul(ring.e2, d[1])), V.mul(ring.axis, d[2])));
  let f;
  let P = toW(local);
  if (q.look === 'sun') f = V.norm(V.mul(P, -1));
  else if (q.look === 'planet') f = V.norm(V.sub(ring.body.c, P));
  else { const lk = q.look; f = dirW([tan[0] * lk[0] + rad[0] * lk[1], tan[1] * lk[0] + rad[1] * lk[1], lk[2]]); }
  if (q.dist) P = V.sub(P, V.mul(f, q.dist));
  if (q.aim) f = V.norm(V.sub(V.add(ring.body.c, V.mul(ring.axis, 0)), P));
  const up0 = Math.abs(V.dot(f, ring.axis)) > 0.97 ? dirW(tan) : ring.axis, r = V.norm(V.cross(f, up0)), u = V.cross(r, f);
  // the ship: a little ahead and below the camera (in the ring, its rocks round it), still
  const sh = s.ship, body = ring.cluster ? null : ring.body;
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; s.inside = false; s.look = null;
  const shipW = V.add(P, V.add(V.mul(f, q.shipAhead ?? 0.25), V.mul(u, -0.04)));
  if (body) { sh.fr = { kind: 'body', id: body.id }; sh.p = V.sub(shipW, body.c); } else { sh.fr = { kind: 'star' }; sh.p = shipW; }
  Object.assign(sh, { v: [0, 0, 0], f, r, u, mode: 'normal', gear: false, throttle: 0 });
  if (!s.fcam) pl.enterFreeCam();
  Object.assign(s.fcam, { p: P, f, r, u, hud: false, note: null, fov: q.fov });
  s.comms.length = 0;
  const L = Rg.ringLocal(ring, P);
  return { ring: ring.name, rr: +(L.rr / (ring.cluster ? 1 : ring.body.R)).toFixed(4), z: +L.z.toFixed(3), sunUp: +V.dot(Ls, ring.axis).toFixed(3) };
}, q);

const SATURN = 'real:sol', MAVIS = 'mw1:-1.0.0.11', KER = 'mw1:-1.0.0.3', THAL = 'mw1:-1.0.0.15';
const SCENES = {
  // Saturn: from orbit (its rings open, the planet's shadow across them), just over the A ring's layer, in the layer, looking at the Sun through it
  'saturn-orbit': { system: SATURN, q: { body: 'saturn', rr: 1.8, phi: 0.6, z: -160000, look: [0.3, -0.2, -1], aim: true, fov: 1.1 } },
  'saturn-approach': { system: SATURN, q: { body: 'saturn', rr: 2.17, phi: 0.5, z: -0.6, look: [1, 0.05, 0.2] } },
  'saturn-inside': { system: SATURN, q: { body: 'saturn', rr: 2.17, phi: 0.5, z: 0.01, look: [1, 0.15, 0.04] } },
  'saturn-backlit': { system: SATURN, q: { body: 'saturn', rr: 2.17, phi: 0.5, z: 0.005, look: 'sun' } },
  'saturn-b-ring': { system: SATURN, q: { body: 'saturn', rr: 1.75, phi: 0.3, z: 0.02, look: [1, -0.1, 0.06] } },
  // Mavis 1102
  'mavis-orbit': { system: MAVIS, q: { body: 'mavis', litSide: true, rr: 2.0, phi: 0.7, z: 260000, look: [0.3, -0.2, -1], aim: true, fov: 1.1 } },
  'mavis-inside': { system: MAVIS, q: { body: 'mavis', rr: 2.1, phi: 0.4, z: 0.03, look: [1, 0.1, 0.05] } },
  // a generated giant's rings: Ker 3867 h (its ring made by ring-structure.js), and its resource extraction site
  'thal-orbit': { system: THAL, q: { body: 'p5', litSide: true, rr: 1.8, phi: 0.6, z: 60000, look: [0.3, -0.2, -1], aim: true, fov: 1.1 } },
  'thal-approach': { system: THAL, q: { body: 'p5', litSide: true, rr: 'dense', phi: 0.5, z: 1.5, look: [1, 0.05, -0.25] } },
  'thal-inside': { system: THAL, q: { body: 'p5', rr: 'dense', phi: 0.5, z: 0.01, look: [1, 0.12, 0.05] } },
  'ker-orbit': { system: KER, q: { body: 'p6', litSide: true, rr: 1.8, phi: 0.6, z: 90000, look: [0.3, -0.2, -1], aim: true, fov: 1.1 } },
  'ker-site': { system: KER, q: { body: 'p6', site: true, z: 0.05, look: [1, 0.2, -0.02] } },
  // a catalog: the pool's kinds in each material, up close (8 to 20 m bodies 40 to 80 m off), in Saturn's A ring's light
  'catalog': { system: SATURN, catalog: true, q: { body: 'saturn', rr: 2.17, phi: 0.5, z: -0.2, look: [0.55, -0.83, 0.08], shipAhead: 0.6 } },
  // the main asteroid belt's cluster in Sol
  'belt-cluster': { system: SATURN, q: { belt: 'Main', rr: 4, z: 0.4, look: [1, -0.3, -0.05], site: false } },
};

const grab = (p, frames = 3) => p.evaluate(async (frames) => {
  for (let i = 0; i < frames; i++) await new Promise((ok) => requestAnimationFrame(ok));
  return new Promise((ok) => requestAnimationFrame(() => {
    const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; o.getContext('2d').drawImage(c, 0, 0);
    ok(o.toDataURL('image/png'));
  }));
}, frames);
const stats = (p) => p.evaluate(() => { const st = window.__pilot.dev.stats(), r = window.__pilot.dev.renderer?.(), rs = (r && r.stats) || st; const g = st.gpuFrame; return { ringRocks: rs.ringRocks || null, readbacks: g ? g.readbacks : null, rocks: window.__pilot.session.rocks ? window.__pilot.session.rocks.list.length : 0 }; });
const save = async (p, urls, file, cols = 2, k = K) => {
  const big = await p.evaluate(async ([U, K, cols]) => {
    const I = await Promise.all(U.map((u) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = u; })));
    cols = Math.min(cols, I.length); const rows = Math.ceil(I.length / cols), w = I[0].width * K, h = I[0].height * K;
    const c = document.createElement('canvas'); c.width = cols * w + (cols - 1) * 2 * K; c.height = rows * h + (rows - 1) * 2 * K;
    const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    I.forEach((i, k) => g.drawImage(i, (k % cols) * (w + 2 * K), Math.floor(k / cols) * (h + 2 * K), w, h));
    return c.toDataURL('image/png');
  }, [urls, k, cols]);
  fs.writeFileSync(file, Buffer.from(big.split(',')[1], 'base64'));
};
const timed = (p) => p.evaluate(async () => {
  const X = await import('/src/render/gpu/context.js'), gl = X.gpuDevice().gl, T = [];
  for (let i = 0; i < 16; i++) {
    await new Promise((ok) => requestAnimationFrame(ok));
    const t0 = window.__realNow();
    await new Promise((ok) => requestAnimationFrame(ok));
    gl.finish();
    T.push(window.__realNow() - t0);
  }
  T.sort((a, b) => a - b);
  return { median: +T[8].toFixed(1), p90: +T[14].toFixed(1) };
});
const settle = async (p, q) => {
  await ringCam(p, q);
  // (the field fills over its first frames, a column at a time: let it, then hold the clock)
  for (let i = 0; i < 4; i++) { await grab(p, 30); await ringCam(p, q); }
};

const NF = path.join(OUT, 'numbers.json'), NUMBERS = fs.existsSync(NF) ? JSON.parse(fs.readFileSync(NF, 'utf8')) : {};
NUMBERS.card = REAL ? 'real GPU' : 'SwiftShader (software: frame times for shape only)';
const sheet = [];
let page = null, pageSys = null;
try {
  for (const [name, S] of Object.entries(SCENES)) {
    if (ONLY.length && !ONLY.includes(name)) continue;
    const t0 = Date.now();
    if (!page || pageSys !== S.system) { if (page) await page.context().close(); page = await open(S.system); pageSys = S.system; }
    const where = await ringCam(page, S.q);
    await page.evaluate(async (cat) => {
      const RP = await import('/src/flight/render-post.js'), D = RP.RING_ROCKS_DEBUG;
      if (!cat) { D.extra = null; D.field = true; return; }
      D.field = false;
      // 5 rows (the materials) of 8 (the kinds, two each), each rock turned a little with time, lit by the star
      D.extra = (cam, focal, shapes) => {
        const out = [], kinds = [0, 22, 32, 41, 52, 5, 25, 45];
        for (let m = 0; m < 5; m++) for (let k = 0; k < 8; k++) {
          const x = (k - 3.5) * 13, y = (2 - m) * 11, z = 75, rel = [0, 1, 2].map((a) => cam.f[a] * z + cam.r[a] * x + cam.u[a] * y);
          const c = [[0.89, 0.92, 0.96], [0.7, 0.67, 0.64], [0.56, 0.51, 0.45], [0.29, 0.27, 0.26], [0.63, 0.6, 0.57]][m];
          out.push({ rel, D: 10, shape: kinds[k], mat: m, c, frost: m <= 1 ? 0.6 : 0.15, axis: [0.3, 0.8, 0.5], ang: k * 0.7 + m, fade: 0, px: (10 * focal) / 75, lod: 0 });
        }
        return out;
      };
    }, !!S.catalog);
    await settle(page, S.q);
    await page.evaluate(() => window.__still(true));
    const url = await grab(page, 6);
    const st = await stats(page);
    fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(url.split(',')[1], 'base64'));
    await save(page, [url], path.join(OUT, `${name}_3x.png`), 1);
    const R = { where, ...st };
    if (TIME) { await page.evaluate(() => window.__still(false)); R.frameMs = await timed(page); await page.evaluate(() => window.__still(true)); }
    if (BEFORE) {
      const pb = await open(S.system, '&ringlook=0&ringrocks=0&ringv=1');
      await settle(pb, S.q);
      await pb.evaluate(() => window.__still(true));
      const ub = await grab(pb, 6);
      fs.writeFileSync(path.join(OUT, `${name}-before.png`), Buffer.from(ub.split(',')[1], 'base64'));
      if (TIME) { await pb.evaluate(() => window.__still(false)); R.frameMsBefore = await timed(pb); }
      await pb.context().close();
      sheet.push(ub);
    }
    await page.evaluate(() => window.__still(false));
    sheet.push(url);
    NUMBERS[name] = R;
    console.log(`${name}: ${JSON.stringify(R)} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    fs.writeFileSync(NF, JSON.stringify(NUMBERS, null, 1));
  }
  if (sheet.length && page) await save(page, sheet, path.join(OUT, 'sheet.png'), BEFORE ? 2 : 3, 2);
} finally {
  if (page) await page.context().close().catch(() => {});
  await browser.close();
  srv.close();
}
