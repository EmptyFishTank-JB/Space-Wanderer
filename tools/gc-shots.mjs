// The gravity drive engaging and dropping out, seen from outside (src/flight/gc-fx.js), pictured in the real game (index.html in headless Chromium: SwiftShader here, the machine's own card with
// --realgpu). The game is held still for each picture and stepped by the script at 30 steps a second with a frame drawn after each (window.__pilot.step), so the trail and the clocks run as in play.
//   space    the survey ship in open space: the charge (the engines spooling, the field building), the engage (flash, cut, cooling nozzles, the field's flare), cruise
//   planet   the same 2,500 km over a world, the world behind
//   station  in gravitational cruise by the station (the system's: --system, the drum shots' by default), then the drop: the field's ripple and the engines' stuttering relight
//   npc      a station ship charging at its drop point and engaging, from beside it; and one dropping in
//   node tools/gc-shots.mjs [--realgpu] [--out <dir>] [--only space,planet,station,npc] [--system mw1:0.-1.-1.4]
//   -> <out>/<scenario>-<i>-<chase|side>.png (960 x 540), <out>/<scenario>-<chase|side>-strip.png (320 x 180 cells), <out>/run.json (the frame times, in cruise and in normal flight, SwiftShader's
//      unless --realgpu; the looks at each picture; readbacks)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { decodePng, encodePng } from './png.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const REAL = realGpu(args), OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'gc-fx', 'shots')));
const ONLY = opt('--only', '') ? opt('--only', '').split(',') : null, SYSTEM = opt('--system', 'mw1:0.-1.-1.4'); // (a system with a station: the drum's shots')
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.wasm': 'application/wasm', '.bin': 'application/octet-stream', '.glb': 'model/gltf-binary' };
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
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => {
  try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.filmGrain', '0'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu', renderScale: 1, bloom: 2, tone: 'filmic' })); } catch { /* fine */ }
  let s = 0x2545f491; Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
});
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => { errors.push(e.message); console.log('page error:', e.message); });
p.on('console', (m) => { if (m.type() === 'error' || /shader|compile/i.test(m.text())) { errors.push(m.text().slice(0, 300)); console.log('console:', m.text().slice(0, 400)); } });

// the game held still (its clock frozen inside each frame), each drawn frame counted (as tools/trail-shots.mjs)
const HOLD = `
  window.__holdReady = (async () => {
    const A = await import('/src/render/app.js'), P = A.TerrariumRenderer.prototype;
    if (P.__held) return true;
    P.__held = true; window.__fc = 0;
    const f0 = P.frame, pn = performance.now.bind(performance);
    P.frame = function (...a) {
      if (window.__T) window.__T.push(pn());
      if (!window.__still) { window.__fc++; return f0.apply(this, a); }
      const at = window.__stillAt ?? (window.__stillAt = pn());
      performance.now = () => at;
      this.last = at / 1000;
      try { return f0.apply(this, a); } finally { performance.now = pn; window.__fc++; }
    };
    return true;
  })();
`;
const cell = (buf) => { const im = decodePng(buf), k = im.w / 320, out = new Uint8Array(320 * 180 * 4); for (let y = 0; y < 180; y++) for (let x = 0; x < 320; x++) { const s = (Math.floor(y * k) * im.w + Math.floor(x * k)) * 4, d = (y * 320 + x) * 4; for (let c = 0; c < 4; c++) out[d + c] = im.data[s + c]; } return out; };
const strip = (cells) => { const W = cells.length * 322 - 2, H = 180, out = new Uint8Array(W * H * 4); cells.forEach((c, i) => { for (let y = 0; y < 180; y++) for (let x = 0; x < 320; x++) { const s = (y * 320 + x) * 4, d = (y * W + i * 322 + x) * 4; out[d] = c[s]; out[d + 1] = c[s + 1]; out[d + 2] = c[s + 2]; } }); for (let i = 0; i < W * H; i++) out[i * 4 + 3] = 255; return encodePng({ w: W, h: H, data: out }); };

const report = { card: REAL ? 'real GPU' : 'SwiftShader (software: frame times are not the game\'s)', scenarios: {} };
try {
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${encodeURIComponent(SYSTEM)}&renderer=gpu&gpuframe=1`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 1200000 });
  await p.evaluate(async () => { try { (await import('/src/render/gpu/context.js')).setWarmLimitsForTest(36e5, 9e5, 36e5); } catch { /* fine */ } });
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 1200000 }).catch(() => console.log('no card frame: the processor draws'));
  await p.addScriptTag({ content: HOLD });
  await p.evaluate(() => window.__holdReady);
  await p.evaluate(() => window.__pilot.takeHelm());
  await p.waitForTimeout(800);
  report.system = await p.evaluate(() => { const sc = window.__pilot.session.scene; return { name: sc.sys && sc.sys.name, station: !!sc.station, bodies: sc.bodies.map((b) => `${b.name}:${b.kind}:${Math.round(b.R)}`).slice(0, 12) }; });
  console.log('system', JSON.stringify(report.system));

  /** The ship at rest (normal space, throttle thr) at world point P (km), its nose along f; the chase view. */
  const place = (o) => p.evaluate(async (o) => {
    const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sc = s.scene, V = W.v3, sh = s.ship;
    window.__still = true;
    if (pl.freeCam) pl.leaveFreeCam();
    const R = pl.renderer; if (R.trails) R.trails.reset();
    (await import('/src/ui/pilot/view.js')).gcFxOf().recs.clear(); // (a new scene: no drop read into the jump from the last one)
    sh.type = 'survey';
    Object.assign(sh, { dock: null, atSpire: null, dockSpire: null, lift: null, gear: false, mode: 'normal', throttle: o.thr ?? 0.3, hull: 1, fuel: 1, heat: 0.1, shield: 1, redline: null, rlAsk: null, rot: [0, 0, 0], faOff: false, boostT: 0, boostCD: 0, charge: 0, sc: 0, warpCool: 0, flash: 0, shake: 0 });
    s.inside = false; s.at = null; s.target = null; s.comms.length = 0; pl.dev.flying = 'ship'; s.views.ship = 'chase';
    let P, f, up;
    if (o.where === 'space') { const d = V.norm([0.3, 0.8, 0.12]); P = V.add(sc.star.c, V.mul(d, 9e7)); f = V.norm(V.cross(d, [0, 0, 1])); up = [0, 0, 1]; } // (open space, far from every world: the star to the side)
    else if (o.where === 'planet') {
      const b = sc.bodies.filter((x) => x.kind !== 'star' && x.R > 2000).sort((a, c) => c.R - a.R)[0];
      const toStar = V.norm(V.sub(sc.star.c, b.c)), side = V.norm(V.cross(toStar, [0, 0, 1])), n = V.norm(V.add(V.mul(toStar, 0.55), V.mul(side, 0.83)));
      P = V.add(b.c, V.mul(n, b.R + 2500)); f = V.norm(V.cross(n, [0, 0, 1])); up = n; o.body = b.name;
    } else if (o.where === 'station' || o.where === 'npc') {
      const st = sc.station, fr = W.stationFrame(st, sc.t);
      P = V.add(st.c, V.add(V.mul(fr.f, o.where === 'npc' ? 5.85 : 9), V.mul(fr.r, o.where === 'npc' ? 0.35 : 1.5))); f = o.where === 'npc' ? V.mul(fr.f, -1) : V.mul(fr.f, -1); up = fr.u;
    }
    const B = C.ortho(f, up);
    sh.fr = { kind: 'star' }; sh.p = P; sh.f = B.f; sh.r = B.r; sh.u = B.u; sh.v = V.mul(B.f, o.speed ?? 0.05);
    return { where: o.where, body: o.body || null };
  }, o);
  /** Fly secs at 30 steps a second, a frame drawn after each; fn (in the page) may change the ship's state before each step (the clock s.t given). */
  const fly = (secs, before = null) => p.evaluate(async ([secs, before]) => {
    const pl = window.__pilot, s = pl.session, sh = s.ship;
    window.__still = true;
    const frame = async () => { const f0 = window.__fc; const t0 = performance.now(); while (window.__fc === f0 && performance.now() - t0 < 20000) await new Promise((ok) => setTimeout(ok, 5)); };
    const fn = before ? new Function('s', 'sh', before) : null;
    for (let i = 0; i < Math.round(secs * 30); i++) { if (fn) fn(s, sh); pl.step(1 / 30); await frame(); }
    const m = (pl.renderer.o && pl.renderer.o.models || []).find((x) => x.id === 'ship');
    return { t: +s.t.toFixed(2), mode: sh.mode, charge: +(sh.charge || 0).toFixed(2), sc: +(sh.sc || 0).toFixed(1), gc: m && m.gc ? Object.fromEntries(Object.entries(m.gc).map(([k, v]) => [k, +(+v).toFixed(3)])) : null, readbacks: pl.renderer.stats && pl.renderer.stats.gpuFrame ? pl.renderer.stats.gpuFrame.readbacks : null };
  }, [secs, before]);
  /** The free camera beside the ship (r, f, u: meters along its axes from its middle; look at a point `at` m along its nose), or beside a model of the scene (id). */
  const side = (o) => p.evaluate(async (o) => {
    const C = await import('/src/flight/craft.js'), V = (await import('/src/flight/world3d.js')).v3, pl = window.__pilot, s = pl.session, sh = s.ship;
    let P, f, r, u;
    if (o.id) { const m = (pl.renderer.o.models || []).find((x) => x.id === o.id); if (!m) return false; P = m.p; f = m.f; r = m.r; u = m.u; }
    else { P = C.toWorld(s.scene, sh.fr, sh.p); f = C.dirToWorld(s.scene, sh.fr, sh.f); r = C.dirToWorld(s.scene, sh.fr, sh.r); u = C.dirToWorld(s.scene, sh.fr, sh.u); }
    if (!pl.freeCam) pl.enterFreeCam();
    const eye = V.add(P, V.add(V.add(V.mul(r, o.r / 1000), V.mul(f, o.f / 1000)), V.mul(u, o.u / 1000))), look = V.norm(V.sub(V.add(P, V.mul(f, (o.at || 0) / 1000)), eye));
    const rr = V.norm(V.cross(look, u)), uu = V.cross(rr, look);
    Object.assign(s.fcam, { p: eye, f: look, r: rr, u: uu, hud: false, note: null });
    return true;
  }, o);
  const chase = () => p.evaluate(() => { if (window.__pilot.freeCam) window.__pilot.leaveFreeCam(); });
  const settle = async () => { await p.evaluate(() => { window.__stillAt = null; }); await p.waitForTimeout(REAL ? 300 : 1500); };
  const shot = async (name) => { const f = path.join(OUT, `${name}.png`), buf = await p.screenshot({ path: f }); console.log(`  ${path.relative(ROOT, f)}`); return cell(buf); };
  const heldMs = () => p.evaluate(async () => { window.__T = []; window.__still = false; await new Promise((ok) => setTimeout(ok, 3000)); window.__still = true; const T = window.__T; window.__T = null; const d = T.slice(1).map((x, i) => x - T[i]).sort((a, b) => a - b); return d.length ? { frames: d.length, median: +d[d.length >> 1].toFixed(1), p90: +d[Math.floor(d.length * 0.9)].toFixed(1) } : null; });
  /** A run of pictures: steps [[secs to fly, label, before-step code]]; at each, the chase view and the side view (sideAt, or none). */
  const series = async (name, steps, sideAt) => {
    const R = report.scenarios[name] = { frames: [] }, cc = [], sc = [];
    let i = 0;
    for (const [secs, label, before] of steps) {
      const st = await fly(secs, before || null);
      await settle();
      cc.push(await shot(`${name}-${i}-chase`));
      if (sideAt && await side(sideAt)) { await settle(); sc.push(await shot(`${name}-${i}-side`)); await chase(); }
      R.frames.push({ label, ...st });
      console.log(`${name} ${i} ${label}: ${JSON.stringify(st)}`);
      i++;
    }
    fs.writeFileSync(path.join(OUT, `${name}-chase-strip.png`), strip(cc));
    if (sc.length) fs.writeFileSync(path.join(OUT, `${name}-side-strip.png`), strip(sc));
    return R;
  };
  const CHARGE = "if (sh.mode === 'normal' && !sh.__gcGo) { sh.mode = 'charging'; sh.charge = 0; sh.__gcGo = true; }";
  const engage = [[0.5, 'normal flight'], [1, 'charge 1 s', CHARGE], [1.5, 'charge 2.5 s'], [1.4, 'charge 3.9 s'], [0.17, 'engaged +0.03 s (flash)'], [0.2, 'engaged +0.23 s (plumes going out)'], [0.37, 'engaged +0.6 s (cut, nozzles white-hot)'], [1, 'engaged +1.6 s (cooling: orange)'], [2, 'engaged +3.6 s (red, the field steady)']];
  const SIDE = { r: 190, f: -120, u: 45, at: -95 };

  if (!ONLY || ONLY.includes('space')) {
    report.scenarios.space = { place: await place({ where: 'space', thr: 0.3 }) };
    await p.evaluate(() => { delete window.__pilot.session.ship.__gcGo; });
    Object.assign(report.scenarios.space, await series('space', engage, SIDE));
    report.scenarios.space.msCruise = await heldMs();
  }
  if (!ONLY || ONLY.includes('planet')) {
    const pl0 = await place({ where: 'planet', thr: 0.3 });
    await p.evaluate(() => { delete window.__pilot.session.ship.__gcGo; });
    await series('planet', [[0.5, 'normal flight'], [3.9, 'charge 3.9 s', CHARGE], [0.17, 'engaged +0.03 s (flash)'], [0.57, 'engaged +0.6 s (cut)'], [1, 'engaged +1.6 s (cooling)']], { r: 160, f: -60, u: 140, at: -90 });
    report.scenarios.planet.place = pl0;
  }
  if (!ONLY || ONLY.includes('station')) {
    report.scenarios.station = { place: await place({ where: 'station', thr: 0.35 }) };
    report.scenarios.station.msNormal = await heldMs();
    // in cruise (as if for a while: no flash), then the drop
    const GC = "if (!sh.__gcIn) { sh.mode = 'gravity'; sh.sc = 0.02; sh.v = [0, 0, 0]; sh.__gcIn = true; } sh.sc = 0.02;";
    const DROP = "if (sh.mode === 'gravity') { sh.mode = 'normal'; sh.v = sh.f.map((x) => x * 0.1); sh.throttle = 0.35; sh.shake = 0.8; sh.flash = 0.5; }";
    await p.evaluate(() => { const sh = window.__pilot.session.ship; delete sh.__gcIn; });
    // the drop, stepped a thirtieth of a second at a time: a picture at the ripple's start and middle, at each catch of the relight, and once lit
    const R = report.scenarios.station; R.frames = []; const cc = [], scs = [];
    const snap = async (label, st) => { await settle(); cc.push(await shot(`station-${cc.length}-chase`)); if (await side(SIDE)) { await settle(); scs.push(await shot(`station-${scs.length}-side`)); await chase(); } R.frames.push({ label, ...st }); console.log(`station ${label}: ${JSON.stringify(st)}`); };
    await snap('in cruise (the field steady)', await fly(1, GC));
    let st = await fly(1 / 30, DROP), t0 = st.t - 1 / 30, was = false, catches = 0, lit = false;
    await snap(`dropped +${(st.t - t0).toFixed(2)} s (the ripple at the nose, the engines out)`, st);
    for (let i = 0; i < 45; i++) {
      st = await fly(1 / 30);
      const d = st.t - t0, g = st.gc, on = !!(g && g.plume > 0.03);
      if (on && !was && catches < 3) { catches++; await snap(`dropped +${d.toFixed(2)} s (catch ${catches}, the ripple ${g.ripple.toFixed(2)} down the hull)`, st); }
      else if (!on && was && catches === 1) await snap(`dropped +${d.toFixed(2)} s (out again)`, st);
      else if (!lit && g && g.mul === 1 && catches >= 3 && d > 0.6) { lit = true; await snap(`dropped +${d.toFixed(2)} s (lit, steady)`, st); }
      was = on;
    }
    await snap('dropped +1.6 s', await fly(0.1));
    fs.writeFileSync(path.join(OUT, 'station-chase-strip.png'), strip(cc)); if (scs.length) fs.writeFileSync(path.join(OUT, 'station-side-strip.png'), strip(scs));
  }
  if (!ONLY || ONLY.includes('npc')) {
    // a station ship about to charge at its drop point: the board's clock moved on till one is (the mission clock ahead by that much)
    const found = await p.evaluate(async () => {
      const T = await import('/src/flight/traffic.js'), pl = window.__pilot, sc = pl.session.scene;
      for (let dt = 0; dt < 20000; dt += 1) { const n = T.trafficAt(sc, sc.t + dt).find((x) => x.phase === 'charging' && x.charge < 0.25); if (n) { pl.session.mt0 += dt; return { dt, id: n.id, cls: n.cls.name, len: n.cls.len }; } }
      return null;
    });
    report.scenarios.npc = { found };
    console.log('npc', JSON.stringify(found));
    if (found) {
      await place({ where: 'npc', thr: 0, speed: 0 });
      const frames = [[0.3, 'charging'], [2.6, 'charging, late'], [0, 'engage (next)']];
      const cc = [], R = report.scenarios.npc; R.frames = [];
      const look = () => p.evaluate((id) => { const m = (window.__pilot.renderer.o.models || []).find((x) => x.id === id); return m ? { phase: (window.__pilot.session.traffic.find((n) => n.id === id) || {}).phase, gc: m.gc ? Object.fromEntries(Object.entries(m.gc).map(([k, v]) => [k, +(+v).toFixed(3)])) : null } : null; }, found.id);
      const hold = "sh.v = [0, 0, 0]; sh.throttle = 0;";
      const until = (cond, max = 12) => p.evaluate(async ([cond, id, max]) => { const pl = window.__pilot, s = pl.session; const frame = async () => { const f0 = window.__fc; const t0 = performance.now(); while (window.__fc === f0 && performance.now() - t0 < 20000) await new Promise((ok) => setTimeout(ok, 5)); }; for (let i = 0; i < max * 30; i++) { const n = s.traffic.find((x) => x.id === id); if (n && n.phase === cond) return true; s.ship.v = [0, 0, 0]; pl.step(1 / 30); await frame(); } return false; }, [cond, found.id, max]);
      const L = [{ r: 0, f: -140, u: 30, at: -30 }];
      const snap = async (label) => { await settle(); const v = L[0], ok = await side({ id: found.id, ...v }); const c = ok ? await shot(`npc-${cc.length}-side`) : null; if (c) cc.push(c); await chase(); R.frames.push({ label, ...(await look()) }); console.log(`npc ${label}: ${JSON.stringify(R.frames[R.frames.length - 1])}`); };
      for (const [secs, label] of frames.slice(0, 2)) { await fly(secs, hold); L[0] = { r: 90, f: -70, u: 25, at: -25 }; await snap(label); }
      await until('away');
      await snap('engaged +0 s');
      for (const [secs, label] of [[0.2, 'engaged +0.2 s'], [0.5, 'engaged +0.7 s'], [1.3, 'engaged +2 s']]) { await fly(secs, hold); await snap(label); }
      fs.writeFileSync(path.join(OUT, 'npc-side-strip.png'), strip(cc));
      // and one dropping in: the board's clock moved on till a ship's inbound cruise is a second from its drop point
      const inb = await p.evaluate(async () => {
        const T = await import('/src/flight/traffic.js'), pl = window.__pilot, sc = pl.session.scene;
        for (let dt = 0; dt < 20000; dt += 0.5) { const a = T.trafficAt(sc, sc.t + dt), b = T.trafficAt(sc, sc.t + dt + 1); const n = a.find((x) => x.phase === 'in' && (b.find((y) => y.id === x.id) || {}).phase === 'approach'); if (n) { pl.session.mt0 += dt; return { dt, id: n.id, cls: n.cls.name }; } }
        return null;
      });
      R.dropIn = inb; console.log('npc drop-in', JSON.stringify(inb));
      if (inb) {
        found.id = inb.id; const c2 = []; L[0] = { r: 80, f: 40, u: 20, at: 0 };
        await until('approach', 3);
        const snap2 = async (label) => { await settle(); if (await side({ id: inb.id, ...L[0] })) c2.push(await shot(`npcdrop-${c2.length}-side`)); await chase(); R.frames.push({ label, ...(await look()) }); console.log(`npc ${label}: ${JSON.stringify(R.frames[R.frames.length - 1])}`); };
        await snap2('dropped +0 s');
        for (const [secs, label] of [[0.13, 'dropped +0.13 s'], [0.27, 'dropped +0.4 s'], [0.4, 'dropped +0.8 s']]) { await fly(secs, hold); await snap2(label); }
        fs.writeFileSync(path.join(OUT, 'npcdrop-side-strip.png'), strip(c2));
      }
    }
  }
} finally {
  report.errors = [...new Set(errors)].slice(0, 20);
  fs.writeFileSync(path.join(OUT, 'run.json'), `${JSON.stringify(report, null, 1)}\n`);
  console.log(`report: ${path.relative(ROOT, path.join(OUT, 'run.json'))}`);
  await browser.close();
  srv.close();
}
