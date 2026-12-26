// The approach snapping finder: flies the golden approach (30,000 km over the landing site down through the glide to the ground) at a fixed clock down a fixed altitude schedule
// (logarithmic, several hundred steps), captures a picture each step, measures how much each region of the picture changed from the step before, flags the steps far above their
// neighbors (a pop: something switched, not the eye's smooth movement), saves both pictures of each flagged step, and names what switched there (the renderer's own read-outs that
// changed at that one step and not at the steps around it: a ring's cell, a texture's level, a pass that came on or went off).
//
//   node tools/approach-snaps.mjs [--realgpu] [--worlds golden,earth-coast,mars,gen,water] [--steps 320] [--from 30000] [--to 0.05] [--tag before|after]
//        [--out docs/approach-snaps] [--query "terrain=unified"] [--dt 50] [--per 3] [--k 2.6] [--min 1.2] [--sheet] [--json file]
//     --realgpu     the machine's Chrome on its real card (tools/browser-launch.mjs); without it SwiftShader (its frame times mean nothing for a card)
//     --worlds      which approaches (WORLDS below); golden is GOLDEN_WORLD of tools/golden-steps.mjs at the golden run's own kind of site (dry, flat, sunlit)
//     --steps       how many altitudes from --from km to --to km (a log schedule: each a fixed ratio lower)
//     --dt, --per   the held clock: each step draws --per frames, each --dt ms of game time on (so a fade over time, ~0.3-0.5 s, gets the time it would have in a real approach)
//     --k, --min    a region is flagged where its change is over k times the median of its neighbors' (6 steps each side) and over that median by --min levels of 255
//     --tag         names the output (pairs in <out>/<tag>/<world>/, numbers in <out>/<tag>/<world>.json)
//
// The camera is the free camera (no HUD), on a glide path toward the site: straight down at the top, the pitch easing to a few degrees under the horizon near the ground
// (pitchAt), the way the golden run's approach sees it. The film grain is off (it changes each frame and would hide what is looked for).
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0.
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GOLDEN_WORLD } from './golden-steps.mjs';
import { logSchedule, pitchAt, glideBack, flagSteps, discreteChanges, flatten, nameSystems } from './approach-snaps-lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, flag = (n) => args.includes(n);
const REAL = realGpu(args), N = +opt('--steps', 320), FROM = +opt('--from', 30000), TO = +opt('--to', 0.05), TAG = opt('--tag', 'run'), DT = +opt('--dt', 50), PER = +opt('--per', 3);
const K = +opt('--k', 2.6), MIN = +opt('--min', 1.2), OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'approach-snaps'))), EXTRA = opt('--query', ''), VW = +opt('--w', 640), VH = +opt('--h', 360);
const OFF = opt('--off', '').split(',').filter(Boolean); // (a diagnosis: the renderer's methods by these names do nothing, e.g. lightsOnCard,cityOnCard)
const PICK = opt('--pick', '').split(';').filter(Boolean).map((s) => s.split(',').map(Number)); // (with --dump: what the world is under these pixels of the 320 x 180 picture)
const DUMP = opt('--dump', '').split(',').filter(Boolean).map(Number); // (km: print the renderer's read-outs at the steps nearest these)
const ONLY_FROM = +opt('--only-from', Infinity), ONLY_TO = +opt('--only-to', 0); // (a band of the schedule only: quicker when chasing one switch)
/** The approaches: a world (its system and body id) and the kind of site (dry: the golden run's flat dry sunlit ground; coast: dry ground a few km from the sea; any: anywhere lit). */
const WORLDS = {
  golden: { system: GOLDEN_WORLD.system, body: GOLDEN_WORLD.body, site: 'dry', name: `${GOLDEN_WORLD.name} (golden site)` },
  'earth-coast': { system: 'real:sol', body: 'earth', site: 'coast', name: 'Earth, a coast' },
  mars: { system: 'real:sol', body: 'mars', site: 'dry', name: 'Mars' },
  gen: { system: 'mw1:-1.-7.3.2', body: 'p4', site: 'coast', name: 'a generated world (mw1:-1.-7.3.2 p4)' },
  water: { system: 'auto-water', body: null, site: 'any', name: 'a water world' },
};
const LIST = opt('--worlds', 'golden').split(',');
for (const w of LIST) if (!WORLDS[w]) { console.log(`unknown world ${w}; worlds: ${Object.keys(WORLDS).join(', ')}`); process.exit(2); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(REAL ? launchOptions(true) : { args: ['--use-gl=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

/** A page with the clock held: performance.now and requestAnimationFrame only move when __draw(n, dt) says, dt ms a frame. */
async function openPage(W) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH } });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.filmLook', '0'); } catch { /* fine */ }
    const raf = window.requestAnimationFrame.bind(window), now = performance.now.bind(performance), queue = [];
    let held = null, ts = 0;
    performance.now = () => (held === null ? now() : held);
    window.requestAnimationFrame = (cb) => (held === null ? raf((t) => (held === null ? cb(t) : queue.push(cb))) : (queue.push(cb), 0));
    window.__hold = () => { held = now(); ts = held; };
    window.__draw = (n, dt) => new Promise((done) => { const one = (i) => raf(() => { ts += dt; held = ts; for (const cb of queue.splice(0)) cb(ts); if (i + 1 < n) one(i + 1); else done(); }); one(0); });
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if ((m.type() === 'error' && !/404/.test(m.text())) || /shader|would not build/i.test(m.text())) console.log('console', m.type(), m.text().slice(0, 600)); });
  let system = W.system;
  if (system === 'auto-water') system = 'real:sol'; // (found below, from the galaxy's systems)
  // (--query's own flag=0 for one of the defaults takes it out: gpusea=0 leaves the card's sea off on a software card)
  const q = ['renderer=gpu', 'gpuframe=1', 'gpuground=1', 'gpusea=1', 'gputrack=1', ...(REAL ? [] : ['gpureal=1'])].filter((f) => !EXTRA.split('&').includes(f.replace('=1', '=0'))).join('&') + (EXTRA ? `&${EXTRA}` : '');
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${system}&${q}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  if (W.system === 'auto-water') {
    const found = await p.evaluate(async () => {
      const S = await import('/src/space/system.js'), seed = window.__pilot.session.seed;
      for (let x = -6; x <= 6; x++) for (let y = -6; y <= 6; y++) for (let z = -2; z <= 2; z++) {
        const id = `mw1:${x}.${y}.${z}.1`;
        let sys; try { sys = S.getSystem(seed, id, null); } catch { sys = null; }
        const b = sys && sys.bodies && sys.bodies.find((b) => b.type === 'water_world' && b.landable !== false);
        if (b) return { system: id, body: b.id };
      }
      return null;
    });
    if (!found) { console.log('no water world found among the systems tried'); await ctx.close(); return null; }
    W.system = found.system; W.body = found.body; W.name = `a water world (${found.system} ${found.body})`;
    await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${W.system}&${q}`);
    await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  }
  await p.waitForTimeout(2500);
  await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 300000 }).catch(() => console.log('the card frame did not come on'));
  await p.evaluate(async () => { try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 40; } catch { /* fine */ } });
  return { p, ctx };
}

/** The site, the way the golden run picks one (tools/golden-run.mjs findSite), or a coast's dry side, or any lit place. Kept as window.__site { n, head }. */
const findSite = (p, W) => p.evaluate(async ([BODY, kind]) => {
  const W3 = await import('/src/flight/world3d.js'), G = await import('/src/flight/geo.js'), pl = window.__pilot, body = pl.session.scene.byId[BODY], V = W3.v3;
  if (!body) return null;
  const Lb = W3.toBody(body, V.norm(V.mul(body.c, -1))), axis = body.basis ? body.basis[2] : [0, 1, 0];
  const frame = (n) => { const east = V.norm(V.cross(axis, n)), north = V.cross(n, east); return { east, north }; };
  const mv = (n, t, dKm) => V.norm(V.add(V.mul(n, Math.cos(dKm / body.R)), V.mul(t, Math.sin(dKm / body.R))));
  const flat = (n, lim) => { const h0 = W3.relief(body, n), { east, north } = frame(n); for (const [d, l] of [[0.4, lim[0]], [0.8, lim[1]], [3, lim[2]]]) for (let a = 0; a < 8; a++) { const t = V.add(V.mul(east, Math.cos(a * 0.785)), V.mul(north, Math.sin(a * 0.785))), q = V.norm(V.add(n, V.mul(t, d / body.R))); if (W3.wetAt(body, q) || Math.abs(W3.relief(body, q) - h0) > l) return false; } return true; };
  const lats = [0.6, 0.5, 0.7, 0.4, 0.8, 0.3, 0.2, 0.1, 0.9, 0.0, -0.1, -0.2, -0.3, -0.5, -0.6];
  let best = null;
  for (const lat of lats) {
    for (let k = 0; k < 720 && !best; k++) {
      const n = W3.atLatLon(body, lat, (k / 720) * 2 * Math.PI);
      if (Math.abs(V.dot(n, Lb) - 0.62) > 0.08) continue;
      const { east, north } = frame(n), head = V.norm(V.add(V.mul(north, 0.8), V.mul(east, 0.6)));
      if (kind === 'any') { best = { n, head }; break; }
      if (W3.wetAt(body, n)) continue;
      if (kind === 'dry') { const h0 = W3.relief(body, n); if (h0 > 1.5 || !flat(n, [0.02, 0.04, 0.3])) continue; best = { n, head }; break; }
      // coast: the sea 8 to 30 km ahead along some heading, the site dry
      for (let a = 0; a < 8 && !best; a++) {
        const t = V.norm(V.add(V.mul(east, Math.cos(a * 0.785)), V.mul(north, Math.sin(a * 0.785))));
        let wetAt = null; for (let d = 2; d <= 30; d += 2) if (W3.wetAt(body, mv(n, t, d))) { wetAt = d; break; }
        if (wetAt && wetAt >= 8) best = { n, head: t };
      }
    }
    if (best) break;
  }
  if (!best && kind !== 'any') return null;
  window.__site = best;
  const ll = G.latLonOfDir(body, best.n);
  return { lat: +ll.lat.toFixed(4), lon: +ll.lon.toFixed(4), R: body.R, wet: !!W3.wetAt(body, best.n), ground: +(W3.relief(body, best.n) * 1000).toFixed(1) };
}, [W.body, W.site]);

/** The free camera at `km` over the site's ground on the glide path toward it, pitched down by pitchAt; the ship parked out of view. */
const put = (p, W, km, pitch, back) => p.evaluate(async ([BODY, km, pitch, back, OFF]) => {
  const W3 = await import('/src/flight/world3d.js'), pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], sh = pl.session.ship, V = W3.v3;
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; pl.session.rover = null; sh.fr = { kind: 'spin', id: body.id };
  if (!pl.session.fcam) pl.enterFreeCam();
  const { n, head } = window.__site, fwd = V.norm(V.sub(head, V.mul(n, V.dot(head, n))));
  const ang = Math.min(0.25, back / body.R), ne = V.norm(V.add(V.mul(n, Math.cos(ang)), V.mul(fwd, -Math.sin(ang))));
  const fw = V.norm(V.sub(fwd, V.mul(ne, V.dot(fwd, ne)))), g = Math.max(0, W3.relief(body, ne)), P = V.mul(ne, body.R + g + km);
  const look = V.norm(V.add(V.mul(fw, Math.cos(pitch)), V.mul(ne, -Math.sin(pitch)))), rr = V.norm(V.cross(look, ne)), uu = V.cross(rr, look);
  Object.assign(pl.session.fcam, { p: V.add(body.c, W3.fromBody(body, P)), f: W3.fromBody(body, look), r: W3.fromBody(body, rr), u: W3.fromBody(body, uu), v: [0, 0, 0], hud: false, note: null });
  // (the ship 5 km behind the eye, out of the picture (the free camera keeps within 8 km of it: freecam.js REACH_KM); the orbits' lines off: both move across the picture and are not what is looked for)
  sh.p = V.sub(P, V.mul(look, 5)); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false;
  const { SpaceRenderer } = await import('/src/flight/render.js'), RP = SpaceRenderer.prototype;
  if (!RP.__noOrbits) { RP.__noOrbits = true; const f0 = RP.render; RP.render = function (ctx, o, ...a) { for (const m of OFF) if (typeof this[m] === 'function') this[m] = () => false; return f0.call(this, ctx, o && o.scene ? { ...o, orbits: false } : o, ...a); }; }
  return { km, ground: g };
}, [W.body, km, pitch, back, OFF]);

/** What lies under pixels (x, y of the 320 x 180 picture): the ray from the eye to the ground's sphere, and the world's own answers there (wet, relief, the floor's depth, the river's share). */
const pick = (p, W, xy) => p.evaluate(async ([BODY, xy]) => {
  const W3 = await import('/src/flight/world3d.js'), G = await import('/src/flight/geo.js'), pl = window.__pilot, body = pl.session.scene.byId[BODY], V = W3.v3, c = pl.session.fcam, r = window.__rend;
  const F = r && r.R ? r.R.focal / (r.R.scale || 1) : 160, out = [];
  for (const [x, y] of xy) {
    const d = V.norm(V.add(V.add(c.f, V.mul(c.r, (x + 0.5 - 160) / F)), V.mul(c.u, -(y + 0.5 - 90) / F))), o = V.sub(c.p, body.c), b = V.dot(o, d), q = b * b - (V.dot(o, o) - body.R * body.R);
    if (q < 0) { out.push({ x, y, sky: true }); continue; }
    const n = W3.toBody(body, V.norm(V.add(o, V.mul(d, -b - Math.sqrt(q))))), ll = G.latLonOfDir(body, n);
    out.push({ x, y, lat: +ll.lat.toFixed(3), lon: +ll.lon.toFixed(3), wet: !!W3.wetAt(body, n), reliefM: +(W3.relief(body, n) * 1000).toFixed(1), bedM: W3.bedDepthM ? W3.bedDepthM(body, n) : null, river: W3.riverShare ? +W3.riverShare(body, n).toFixed(3) : null });
  }
  return out;
}, [W.body, xy]);

/** What the renderer says it did this frame (dev.stats(), flattened), plus the eye's own numbers. */
const readout = (p) => p.evaluate(() => { try { return JSON.parse(JSON.stringify(window.__pilot.dev.stats())); } catch { return {}; } });

/** Per-region change between consecutive pictures (PNG base64): per region of a GX x GY grid, the mean absolute difference of 2x2-pixel blocks (at the picture's own 320x180), luma and color. */
async function measure(ap, pngs) {
  return ap.evaluate(async (pngs) => {
    const GX = 8, GY = 6;
    const load = async (b64) => {
      const bm = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob()), w = 320, h = 180, c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
      g.imageSmoothingEnabled = true; g.drawImage(bm, 0, 0, w, h);
      const d = g.getImageData(0, 0, w, h).data, bw = w / 2, bh = h / 2, B = new Float32Array(bw * bh * 3);
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) for (let ch = 0; ch < 3; ch++) { let s = 0; for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) s += d[((y * 2 + j) * w + x * 2 + i) * 4 + ch]; B[(y * bw + x) * 3 + ch] = s / 4; }
      return { B, bw, bh };
    };
    const out = []; let prev = null;
    for (const b of pngs) {
      const im = await load(b);
      if (prev) {
        const reg = new Float32Array(GX * GY), cnt = new Float32Array(GX * GY);
        for (let y = 0; y < im.bh; y++) for (let x = 0; x < im.bw; x++) {
          const k = (y * im.bw + x) * 3, r = Math.floor((y * GY) / im.bh) * GX + Math.floor((x * GX) / im.bw);
          const dl = Math.abs(0.2126 * (im.B[k] - prev.B[k]) + 0.7152 * (im.B[k + 1] - prev.B[k + 1]) + 0.0722 * (im.B[k + 2] - prev.B[k + 2]));
          const dc = (Math.abs(im.B[k] - prev.B[k]) + Math.abs(im.B[k + 1] - prev.B[k + 1]) + Math.abs(im.B[k + 2] - prev.B[k + 2])) / 3;
          reg[r] += Math.max(dl, dc); cnt[r]++;
        }
        out.push(Array.from(reg, (v, i) => +(v / Math.max(1, cnt[i])).toFixed(3)));
      } else out.push(null);
      prev = im;
    }
    return out;
  }, pngs);
}

/** Two pictures side by side with a label bar (the flagged pair), as a PNG buffer. */
async function pairPng(ap, a, b, lines, regions) {
  const b64 = await ap.evaluate(async ([a, b, lines, regions]) => {
    const A = await createImageBitmap(await (await fetch('data:image/png;base64,' + a)).blob()), B = await createImageBitmap(await (await fetch('data:image/png;base64,' + b)).blob());
    const w = A.width, h = A.height, bar = 10 + lines.length * 16, c = new OffscreenCanvas(w * 2 + 4, h + bar), g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.drawImage(A, 0, 0); g.drawImage(B, w + 4, 0);
    g.strokeStyle = '#ff3030'; g.lineWidth = 2;
    for (const r of regions) { const x = (r % 8) * (w / 8), y = Math.floor(r / 8) * (h / 6); g.strokeRect(x + 1, y + 1, w / 8 - 2, h / 6 - 2); g.strokeRect(w + 4 + x + 1, y + 1, w / 8 - 2, h / 6 - 2); }
    g.font = '13px monospace'; g.fillStyle = '#f0c040'; lines.forEach((t, i) => g.fillText(t, 6, h + 18 + i * 16));
    const bl = await c.convertToBlob({ type: 'image/png' }), u = new Uint8Array(await bl.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s);
  }, [a, b, lines, regions]);
  return Buffer.from(b64, 'base64');
}

const ap = await (await browser.newContext()).newPage();
const summary = {};
try {
  for (const key of LIST) {
    const W = { ...WORLDS[key] }, t0 = Date.now();
    const P = await openPage(W);
    if (!P) continue;
    const { p } = P;
    const site = await findSite(p, W);
    if (!site) { console.log(`${key}: no site found`); await P.ctx.close(); continue; }
    console.log(`${key} (${W.name}): site ${JSON.stringify(site)}`);
    const alts = logSchedule(FROM, TO, N).filter((a) => a <= ONLY_FROM && a >= ONLY_TO);
    // (the first place: the fine map's slices and the grids' first build at the top; then the clock is held)
    await put(p, W, alts[0], pitchAt(alts[0]), glideBack(alts[0]));
    await p.waitForFunction(async ([BODY]) => { let M; try { M = await import('/src/flight/world-prep.js'); } catch { return true; } const b = window.__pilot.session.scene.byId[BODY]; return !b || M.prepState(b).hi || b.b.type === 'gas_giant'; }, [W.body], { timeout: 180000, polling: 500 }).catch(() => console.log('  (no fine map yet)'));
    await p.waitForTimeout(1500);
    await p.evaluate(() => window.__hold());
    await p.evaluate(([n, dt]) => window.__draw(n, dt), [6, DT]);
    const pngs = [], reads = [];
    for (let i = 0; i < alts.length; i++) {
      const km = alts[i];
      await put(p, W, km, pitchAt(km), glideBack(km));
      await p.evaluate(([n, dt]) => window.__draw(n, dt), [PER, DT]);
      pngs.push((await p.screenshot()).toString('base64'));
      reads.push(flatten(await readout(p)));
      if (PICK.length && DUMP.some((x) => Math.abs(Math.log(x / km)) < 0.017)) console.log(`  picks at ${km.toFixed(3)} km:`, JSON.stringify(await pick(p, W, PICK)));
      if (DUMP.some((x) => Math.abs(Math.log(x / km)) < 0.017)) console.log(`  read-outs at ${km.toFixed(3)} km:`, JSON.stringify(await readout(p)));
      if (i % 40 === 0) console.log(`  ${key} step ${i}/${alts.length} at ${km.toFixed(3)} km`);
    }
    const d = await measure(ap, pngs);
    const flags = flagSteps(d, { k: K, min: MIN });
    const dir = path.join(OUT, TAG, key);
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    const rows = [];
    for (const f of flags) {
      const i = f.step, ch = discreteChanges(reads, i), names = nameSystems(ch);
      const lines = [`${key} ${TAG} step ${i}: ${alts[i - 1].toFixed(3)} -> ${alts[i].toFixed(3)} km, x${f.ratio.toFixed(1)} its neighbors (${f.value.toFixed(1)} against ${f.base.toFixed(1)}), ${f.regions.length} regions`, `switching: ${names.join(', ') || '(no read-out changed: a switch the renderer does not report)'}`, ...ch.slice(0, 3).map((c) => `  ${c.key}: ${JSON.stringify(c.from)} -> ${JSON.stringify(c.to)}`.slice(0, 110))];
      const file = `step${String(i).padStart(3, '0')}-${alts[i].toFixed(3)}km.png`;
      fs.writeFileSync(path.join(dir, file), await pairPng(ap, pngs[i - 1], pngs[i], lines, f.regions));
      rows.push({ step: i, fromKm: +alts[i - 1].toFixed(4), toKm: +alts[i].toFixed(4), ratio: +f.ratio.toFixed(2), value: +f.value.toFixed(2), base: +f.base.toFixed(2), regions: f.regions, systems: names, changes: ch.slice(0, 12), file });
      console.log(`  FLAG ${lines[0]}\n       ${lines[1]}`);
    }
    // (the whole curve: each step's worst region, for the before/after plots)
    const curve = d.map((r, i) => (r ? { step: i, km: +alts[i].toFixed(4), worst: Math.max(...r), mean: +(r.reduce((s, x) => s + x, 0) / r.length).toFixed(3) } : null)).filter(Boolean);
    const res = { world: W.name, system: W.system, body: W.body, site, tag: TAG, steps: alts.length, from: FROM, to: TO, dtMs: DT, perStep: PER, k: K, min: MIN, real: REAL, flagged: rows, curve, wallS: Math.round((Date.now() - t0) / 1000) };
    fs.writeFileSync(path.join(OUT, TAG, `${key}.json`), `${JSON.stringify(res, null, 1)}\n`);
    summary[key] = { flagged: rows.length, worstRatio: rows.length ? Math.max(...rows.map((r) => r.ratio)) : 0, systems: [...new Set(rows.flatMap((r) => r.systems))] };
    console.log(`${key} ${TAG}: ${rows.length} flagged steps of ${alts.length}${rows.length ? `, worst x${summary[key].worstRatio}` : ''} (${res.wallS} s)`);
    if (flag('--keep')) { const all = path.join(dir, 'all'); fs.mkdirSync(all, { recursive: true }); pngs.forEach((b, i) => fs.writeFileSync(path.join(all, `${String(i).padStart(3, '0')}.png`), Buffer.from(b, 'base64'))); }
    await P.ctx.close();
  }
} finally { await browser.close(); srv.close(); }
const jf = opt('--json', '');
if (jf) fs.writeFileSync(jf, JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary));
