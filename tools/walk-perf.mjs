// Frame time on foot (docs/engine/walk-perf.md): the real game (index.html, the GPU renderer and the one card frame, the HIGH preset, render scale 1, 960 x 540) put into
// each place you walk, and in each:
//   - every requestAnimationFrame callback timed: `cb` (all of it), `js` (less the calls that wait for the card: drawImage, getImageData, getError, finish,
//     readPixels, ...; SwiftShader draws inside them, a real card does not) and `gap` (the time from the frame before: the pacing the player sees). Median, p90,
//     p99, worst, frames over 16.7 ms;
//   - the walk's own breakdown where it has one (the card's interior pass, the picture's tail on the card: walkStats below);
//   - with --profile, a V8 sampling profile of the frames (the top functions by self time, the waits left out);
//   - with --shots dir, a still of each place with the clock and Math.random pinned, and with --ab the same still with the walk's card work turned off
//     (WALK_CARD.on = false: the processor's picture as before), both written and pixel-diffed.
//
//   node tools/walk-perf.mjs [--scene ship,duct,arrive,shipwin,concourse,gallery,fight,promenade,keel,moonpool,hangar | all] [--realgpu] [--seconds 5] [--settle 2500]
//                            [--warm 12000] [--profile] [--shots dir] [--ab] [--noise] [--gfx "aa=off,bloom=0"] [--eval "expr"] [--json out.json] [--query "a=1&b=2"] [--off]
//     scenes: ship (aboard the survey ship, a cabin wall ahead: no glass in view), duct (aboard, crawling its longest duct run), arrive (docked, the step down the gangway onto the
//             concourse measured from its first frame: the arrival's hitch; its first frames listed, --profile over them), shipwin (aboard, at the bridge's glass), concourse (the station's concourse
//             hall, its crowd walking), gallery (the concourse's bay gallery glass, the hangar below), fight (an infiltration site, the alarm up, guards shooting),
//             promenade (an aerostat's ring promenade), keel (the carrier's Keel Gallery), moonpool (the ocean station's moon pool concourse),
//             hangar (the station's hangar hall, free camera: flight, for comparison)
//     --noise    with --ab: both stills the same way (what moves between two stills with the clock pinned: the A/B's floor)
//     --off      the walk's card work off for the whole run (the "before" picture and times in the same tree)
// Each system's scenes share a page (three systems: the station's, the aerostats', the ocean station's). The whole run is about 4 to 6 minutes here, under 3 on a real card.
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { frameStatsOf, selfTop } from './cpu-frame-lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, flag = (n) => args.includes(n);
const REAL = realGpu(args), SECONDS = Number(opt('--seconds', 5)), SETTLE = Number(opt('--settle', 2500)), JSON_OUT = opt('--json', ''), QUERY = opt('--query', '');
const GFX = opt('--gfx', ''), EVAL = opt('--eval', ''), WARM = Number(opt('--warm', 12000)), PROFILE = flag('--profile'), NOISE = flag('--noise'), SHOTS = opt('--shots', ''), AB = flag('--ab'), OFF = flag('--off'), PRESET = opt('--preset', 'HIGH');
const STATION = 'mw1:0.-1.-1.4', OCEAN = 'mw1:-1.-1.-1.0';
const GROUPS = [
  { system: STATION, scenes: ['arrive', 'ship', 'duct', 'shipwin', 'concourse', 'gallery', 'fight', 'hangar'] }, // (the arrival first: cold)
  { system: 'mavis', scenes: ['promenade', 'keel'] },
  { system: OCEAN, scenes: ['moonpool'], query: 'ocean=pad&pad=1' },
];
const ALL = GROUPS.flatMap((g) => g.scenes);
const want = opt('--scene', 'all'), SCENES = want === 'all' ? ALL : want.split(',').filter(Boolean);
for (const s of SCENES) if (!ALL.includes(s)) { console.log(`unknown scene ${s}; scenes: ${ALL.join(', ')}`); process.exit(2); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream', '.glb': 'model/gltf-binary' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));
const base = `http://127.0.0.1:${srv.address().port}`;
const Q = `skipmenu=1&renderer=gpu${REAL ? '' : '&gpuframe=1&gpuground=1&gpusea=1&gpufx=1&gputrack=1&gpureal=1'}${QUERY ? '&' + QUERY : ''}`;

// The frame's times: cb (the callback), js (less the waits on the card), at (its start).
const probe = () => {
  window.__wait = 0; window.__wf = { on: false, cb: [], js: [], at: [] };
  const wrap = (proto, name) => { const f = proto && proto[name]; if (!f) return; proto[name] = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { window.__wait += performance.now() - t; } }; };
  for (const P of [CanvasRenderingContext2D.prototype, typeof OffscreenCanvasRenderingContext2D !== 'undefined' && OffscreenCanvasRenderingContext2D.prototype]) if (P) { wrap(P, 'drawImage'); wrap(P, 'getImageData'); }
  for (const P of [typeof WebGL2RenderingContext !== 'undefined' && WebGL2RenderingContext.prototype, typeof WebGLRenderingContext !== 'undefined' && WebGLRenderingContext.prototype]) for (const n of ['readPixels', 'finish', 'getError', 'getSyncParameter', 'clientWaitSync']) wrap(P, n);
  const raf = window.requestAnimationFrame.bind(window), now = performance.now.bind(performance);
  window.requestAnimationFrame = (cb) => raf((ts) => { const t0 = now(), w0 = window.__wait; try { cb(ts); } finally { const c = window.__wf; if (c.on) { const t1 = now(); c.cb.push(t1 - t0); c.js.push(Math.max(0, t1 - t0 - (window.__wait - w0))); c.at.push(t0); } } });
  // (the clock and Math.random, pinned for a still: window.__pin(true) / (false))
  const rnd = Math.random;
  window.__pin = (on) => {
    if (on) { const t = window.__pinT ?? (window.__pinT = now()); let s = 12345; // (the same instant for both stills of an A/B: the crowd and the grain where they were)
      performance.now = () => t; Math.random = () => { s = (s * 1103515245 + 12345) >>> 0; return (s >>> 8) / 16777216; }; }
    else { performance.now = now; Math.random = rnd; }
  };
};

async function open(system, extra = '') {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu' })); } catch { /* fine */ } });
  await ctx.addInitScript(probe);
  const p = await ctx.newPage();
  p.setDefaultTimeout(600000);
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('console error:', m.text().slice(0, 300)); });
  let sys = system;
  if (system === 'mavis') {
    // (the aerostats' system: tools/mavis-playtest.mjs's)
    const { mavisEntry } = await import('../src/space/authored.js'), { MW1_SEED } = await import('../src/space/world.js'), { loadData } = await import('./node-data.mjs');
    sys = mavisEntry(MW1_SEED, loadData().space).id;
    if (!sys) throw new Error('the aerostats\' system was not found');
  }
  await p.goto(`${base}/?${Q}&system=${encodeURIComponent(sys)}${extra ? '&' + extra : ''}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.evaluate(async ([PRESET, OFF, GFX]) => {
    const G = await import('/src/render/graphics.js');
    for (const [id, v] of Object.entries(G.PRESETS[PRESET] || G.PRESETS.HIGH)) G.setGfx(id, v);
    G.setGfx('renderScale', 1); G.setGfx('renderer', 'gpu');
    for (const kv of GFX.split(',').filter(Boolean)) { const [k, v] = kv.split('='); G.setGfx(k, /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v === 'true' ? true : v === 'false' ? false : v); }
    if (OFF) { const K = await import('/src/walk/walk-card.js').catch(() => null); if (K) K.WALK_CARD.on = false; }
  }, [PRESET, OFF, GFX]);
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 300000 }).catch(() => console.log('the card frame did not come on'));
  return p;
}

/** The walker put at (room, x, y) facing yaw, pitch. */
const put = (p, room, x, y, yaw, pitch = -0.05) => p.evaluate(([room, x, y, yaw, pitch]) => { const w = window.__pilot.walkUI.here.walker; if (room) w.place(room, x, y); else { w.x = x; w.y = y; } w.yaw = yaw; w.pitch = pitch; }, [room, x, y, yaw, pitch]);
const toShip = (p) => p.evaluate(() => { const pl = window.__pilot; if (pl.session.fcam) pl.leaveFreeCam(); if (pl.walkUI.place !== 'ship') pl.walkUI.setPlace('ship'); if (pl.flying !== 'ship') pl.takeHelm(); pl.dev.flying = null; });
const docked = (p) => p.evaluate(async () => {
  const C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sh = s.ship;
  if (s.fcam) pl.leaveFreeCam();
  if (!s.scene.station) return 'no station in the system';
  if (pl.flying !== 'ship') pl.takeHelm();
  if (sh.mode !== 'docked') C.placeOnPad(s.scene, sh, 1, { down: true });
  pl.dev.flying = null; pl.goConcourse();
  return pl.walkUI.place.startsWith('concourse') ? null : `walk place ${pl.walkUI.place}`;
});

const SETUPS = {
  ship: async (p) => {
    // (a room of the survey ship with no glass: no wall opening but doors, no well; at its middle, facing its back wall)
    await toShip(p);
    const r = await p.evaluate(() => {
      const W = window.__pilot.walkUI.here.world, ok = (r) => !r.car && r.walls && Object.values(r.openings || {}).every((l) => Array.isArray(l) ? l.every((o) => o.kind === 'door' || o.kind === 'liftdoor' || o.kind === 'shaft') : true);
      const rs = Object.values(W.rooms).filter(ok).sort((a, b) => (b.x[1] - b.x[0]) * (b.y[1] - b.y[0]) - (a.x[1] - a.x[0]) * (a.y[1] - a.y[0]));
      const g = rs[0];
      return g ? { id: g.id, x: (g.x[0] + g.x[1]) / 2, y: g.y[0] + 0.25 * (g.y[1] - g.y[0]), name: g.name } : null;
    });
    if (!r) throw new Error('no room without glass');
    await put(p, r.id, r.x, r.y, Math.PI / 2, -0.05);
  },
  duct: async (p) => {
    // (aboard, crawling the ductwork: in the longest run, at one end looking down it)
    await toShip(p);
    const why = await p.evaluate(() => {
      const h = window.__pilot.walkUI.here, W = h.world, w = h.walker;
      let best = null;
      for (const d of W.ducts || []) for (const sg of d.segs) { const L = Math.hypot(sg.q[0] - sg.p[0], sg.q[1] - sg.p[1]); if (!best || L > best.L) best = { d, sg, L }; }
      if (!best) return 'no ductwork';
      const { d, sg, L } = best, k = Math.min(0.6, L / 4) / L;
      w.move = null; w.mode = 'duct'; w.duct = d; w.room = null; w.x = sg.p[0] + (sg.q[0] - sg.p[0]) * k; w.y = sg.p[1] + (sg.q[1] - sg.p[1]) * k; w.z = d.floor; w.eyeH = 0.3;
      w.yaw = Math.atan2(sg.q[1] - sg.p[1], sg.q[0] - sg.p[0]); w.pitch = -0.02;
      return null;
    });
    if (why) throw new Error(why);
  },
  shipwin: async (p) => { await toShip(p); await p.evaluate(() => { const w = window.__pilot.walkUI.here.walker; w.yaw = 0; w.pitch = -0.05; }); },
  concourse: async (p) => { const why = await docked(p); if (why) throw new Error(why); await put(p, 'cc_hall', 20, 0, 0, -0.04); },
  // (the concourse's arrival: docked, aboard; the frames measured from the step down the gangway, ACTS.arrive below, its first frames the hitch)
  arrive: async (p) => {
    // (docked on a pad and aboard, never on the concourse yet in this page: the arrival cold, as the player's first)
    const why = await p.evaluate(async () => {
      const C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sh = s.ship;
      if (s.fcam) pl.leaveFreeCam();
      if (!s.scene.station) return 'no station in the system';
      if (pl.flying !== 'ship') pl.takeHelm();
      if (sh.mode !== 'docked') C.placeOnPad(s.scene, sh, 1, { down: true });
      pl.dev.flying = null;
      if (pl.walkUI.place !== 'ship') pl.walkUI.setPlace('ship');
      return sh.mode === 'docked' ? null : 'not docked';
    });
    if (why) throw new Error(why);
    await p.waitForTimeout(8000); // (a while docked before the step, as a player has: what the game does ahead in it, it does)
  },
  gallery: async (p) => {
    const why = await docked(p); if (why) throw new Error(why);
    // (the bay gallery: the room with glass, its window toward the hangar)
    const r = await p.evaluate(() => { const w = window.__pilot.walkUI.here.world, g = Object.values(w.rooms).find((r) => /gallery/i.test(r.name)) || null; return g ? { id: g.id, x: (g.x[0] + g.x[1]) / 2, y: (g.y[0] + g.y[1]) / 2 } : null; });
    if (!r) throw new Error('no gallery');
    await put(p, r.id, r.x, r.y, 0, -0.15);
  },
  fight: async (p) => {
    const why = await docked(p); if (why) throw new Error(why);
    await p.evaluate(() => {
      const pl = window.__pilot, st = pl.session.scene.station;
      const m = { kind: 'infiltrate', id: 'walkperf', op: 'data', level: 2, stage: 'go', system: pl.session.systemId, dest: { id: st.id, name: st.name, faction: st.faction, kind: 'station' }, issuer: { name: 'Test', faction: st.faction }, reward: 1000 };
      pl.goSite(m, 'concourse');
      const run = pl.siteRun.run, f = run.f;
      f.me.hp = 1e9; // (kept standing for the measurement)
      f.alarm = true; f.alarmAt = 0; f.seen = true;
      for (const g of f.guards) if (!g.down) { g.state = 'alert'; g.aware = 1; g.last = [f.me.x, f.me.y]; }
      clearInterval(window.__keep); window.__keep = setInterval(() => { if (f.me) { f.me.hp = 1e9; f.me.down = false; } }, 100);
      // (in the site's biggest room, at one end looking down its length: the walls, the guards and the shots in view, not a door in your face)
      { const wk = pl.walkUI.here.walker, rs = Object.values(pl.walkUI.here.world.rooms).filter((r) => r.x && r.y).sort((a, b) => (b.x[1] - b.x[0]) * (b.y[1] - b.y[0]) - (a.x[1] - a.x[0]) * (a.y[1] - a.y[0])), g = rs[0];
        if (g) { const lx = g.x[1] - g.x[0] >= g.y[1] - g.y[0]; wk.place(g.id, lx ? g.x[0] + 0.8 : (g.x[0] + g.x[1]) / 2, lx ? (g.y[0] + g.y[1]) / 2 : g.y[0] + 0.8); wk.yaw = lx ? 0 : Math.PI / 2; wk.pitch = -0.05; } }
      // (for its stills: a fixed set of the fight's flashes in front of the eye at the pinned instant, so the A/B compares them: tracers running into the walls, blasts of each kind
      // at several ages, near and far, muzzle flashes; the clock pinned, they stay put)
      window.__fxShow = () => {
        const v = pl.walkUI.here.view, w = pl.walkUI.here.walker, t = performance.now() / 1000, e = w.eye, cy = Math.cos(w.yaw), sy = Math.sin(w.yaw);
        const P = (d, side, up) => [e[0] + cy * d - sy * side, e[1] + sy * d + cy * side, e[2] + up];
        pl.siteRun.tick = () => {}; run.hurtAt = -9; run.flashAt = 0; // (the fight held still for the stills: its step goes by the frames' own time, not the pinned clock)
        // (the guards stood apart down the room ahead: closing on you they end up in one spot, two cards in one plane, which the processor's doubles split by rounding noise)
        { const room = w.room && w.room.id; f.guards.filter((g) => g.npc && !g.down).forEach((g, i) => { const at = P(4 + 2.5 * i, (i % 2 ? 1 : -1) * (0.6 + 0.4 * i), 0); Object.assign(g.npc, { at: [at[0], at[1], 0], room: room || g.npc.room, yaw: w.yaw + Math.PI, live: { moving: false, stride: 0, down: false, alert: true } }); }); }
        // (and the doors by them settled where they go (render.js animate's rule): they slide by the frames' own time, which runs between the two stills)
        { const W = pl.walkUI.here.world, ns = W.npcs || []; for (const d of W.doors) d.open = (d.wantOpen && !d.locked) || ns.some((q) => q.at && Math.hypot(q.at[0] - d.at[0], q.at[1] - d.at[1]) < 1.5) ? 1 : 0; }
        v.fx.length = 0;
        if (!window.__fxNone) v.fx.push(
          { kind: 'tracer', a: P(0.6, 0.2, -0.2), b: P(40, -1, 0.3), t0: t - 0.05, color: [255, 120, 60] }, { kind: 'tracer', a: P(25, 3, 0), b: P(1, -0.5, -0.1), t0: t - 0.08, color: [90, 220, 255] },
          { kind: 'tracer', a: P(8, -4, 0.5), b: P(8, 6, -0.4), t0: t - 0.1, color: [200, 255, 120] },
          { kind: 'boom', at: P(4, -1.2, -0.3), r: 3, t0: t - 0.1, seed: 3.1 }, { kind: 'boom', at: P(9, 2, 0), r: 3, t0: t - 0.4, seed: 7.7 }, { kind: 'boom', at: P(16, -2, 0.5), r: 5, t0: t - 0.9, big: true, seed: 1.3 },
          { kind: 'boom', at: P(6, 3, -0.6), r: 2, t0: t - 0.3, nade: 'emp', seed: 5.5 }, { kind: 'boom', at: P(12, 0, -1), r: 2, t0: t - 0.2, nade: 'flash', seed: 2.2 },
          { kind: 'flash', at: P(5, -0.8, 0), t0: t - 0.03, color: [255, 230, 160] }, { kind: 'flash', at: P(14, 1.5, 0.2), t0: t - 0.01, color: [120, 200, 255] });
      };
    });
  },
  hangar: (p) => p.evaluate(async () => {
    const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sc = s.scene, st = sc.station;
    if (pl.walkUI.place !== 'ship') pl.walkUI.setPlace('ship');
    if (pl.flying !== 'ship') pl.takeHelm();
    if (s.ship.fr.kind !== 'station') { const sh = s.ship, q = C.ortho([-1, 0, 0], [0, 0, 1]); sh.mode = 'normal'; sh.fr = { kind: 'station' }; sh.dock = null; sh.p = [0, 0, -0.25]; sh.f = q.f; sh.r = q.r; sh.u = q.u; sh.v = [0, 0, 0]; sh.gear = false; }
    const fr = W.stationFrame(st, sc.t), V = W.v3, w = (q) => W.fromStation(fr, q), d = (q) => V.add(V.add(V.mul(fr.f, q[0]), V.mul(fr.r, q[1])), V.mul(fr.u, q[2]));
    if (!s.fcam) pl.enterFreeCam();
    const from = [380, 0, 40], to = [-200, 0, 20], f = V.norm(V.sub(w(to), w(from))), r = V.norm(V.cross(f, d([0, 0, 1]))), u = V.cross(r, f);
    Object.assign(s.fcam, { p: w(from), f, r, u, hud: false, note: null, fov: 1.5 });
  }),
  promenade: async (p) => {
    const why = await p.evaluate(async () => {
      const A = await import('/src/flight/aerostat.js'), Pm = await import('/src/walk/promenade.js'), pl = window.__pilot, s = pl.session, sc = s.scene;
      if (s.fcam) pl.leaveFreeCam();
      const list = A.aerostatsOf(sc);
      const sp = list.find((a) => a.kind !== 'carrier') || list[0];
      if (!sp) return 'no aerostat';
      if (pl.flying !== 'ship') pl.takeHelm();
      const sh = s.ship; sh.mode = 'landed'; sh.gear = true; sh.atSpire = 1; sh.dockSpire = 1; sh.spireId = sp.id; sh.tubeT = 0.99; s.at = `spire:${sp.id}`;
      pl.dev.flying = null; pl.walkUI.setPlace(`promenade:${sp.id}`, Pm.promenadeLayout(sp, s.seed));
      const w = pl.walkUI.here.walker, R = Pm.RING, a = 0.3; w.place(pl.walkUI.here.walker.room ? w.room.id : Object.keys(pl.walkUI.here.world.rooms)[0], Math.cos(a) * (R.ri + 1.6), Math.sin(a) * (R.ri + 1.6)); w.yaw = a + Math.PI / 2; w.pitch = -0.04;
      return pl.walkUI.place.startsWith('promenade') ? null : `walk place ${pl.walkUI.place}`;
    });
    if (why) throw new Error(why);
  },
  keel: async (p) => {
    const why = await p.evaluate(async () => {
      const A = await import('/src/flight/aerostat.js'), Kl = await import('/src/walk/keel.js'), pl = window.__pilot, s = pl.session, sc = s.scene;
      const list = A.aerostatsOf(sc);
      const sp = list.find((a) => a.kind === 'carrier');
      if (!sp) return 'no carrier';
      const sh = s.ship; sh.spireId = sp.id; s.at = `spire:${sp.id}`;
      pl.walkUI.setPlace(`keel:${sp.id}`, Kl.keelLayout(sp, s.seed));
      const w = pl.walkUI.here.walker; w.x = 0; w.y = 0; w.yaw = 0; w.pitch = -0.04;
      return pl.walkUI.place.startsWith('keel') ? null : `walk place ${pl.walkUI.place}`;
    });
    if (why) throw new Error(why);
  },
  moonpool: async (p) => {
    if (!(await p.evaluate(() => (window.__pilot.walkUI.place || '').startsWith('moonpool')))) {
      // (the ship on the ocean station's pad (?ocean=pad): the gangway's own way in, else the docked menu's DISEMBARK as tools/ocean-shots.mjs does)
      await p.evaluate(() => { const k = window.__pilot; if (k.session.fcam) k.leaveFreeCam(); if (k.flying !== 'ship') k.takeHelm(); k.dev.flying = null; try { k.goConcourse(); } catch { /* the menu's way below */ } if (!(k.walkUI.place || '').startsWith('moonpool') && k.dockKey) { for (let i = 0; i < 3; i++) k.dockKey('down'); k.dockKey('choose'); } });
      await p.waitForFunction(() => (window.__pilot.walkUI.place || '').startsWith('moonpool'), null, { timeout: 30000 });
    }
  },
};

/** What a scene does once its frames are being measured (the arrival's step onto the concourse). */
// (inside a frame's callback, as the game's E does it from its frame: the step's own work counted in that frame)
const ACTS = { arrive: () => new Promise((ok, no) => requestAnimationFrame(() => { const pl = window.__pilot, t0 = performance.now(); pl.goConcourse(); const ms = performance.now() - t0; if (pl.walkUI.place.startsWith('concourse')) ok({ ms, t0 }); else no(new Error(`walk place ${pl.walkUI.place}`)); })) };

async function stats(p, seconds, act = null, cdp = null) {
  // (the readback watch's counts over the same frames: src/render/gpu/readback-watch.js; the owner's rule is none, glErrors the gl-check budget's)
  await p.evaluate(async () => { const B = await import('/src/render/gpu/readback-watch.js'); window.__rb0 = { ...B.readbackWatch.total }; B.readbackWatch.sites.clear(); const c = window.__wf; c.cb.length = 0; c.js.length = 0; c.at.length = 0; c.on = true; });
  if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 250 }); await cdp.send('Profiler.start'); }
  const actMs = act ? await p.evaluate(act) : null;
  await p.waitForTimeout(seconds * 1000);
  const prof = cdp ? (await cdp.send('Profiler.stop')).profile : null;
  const fr = await p.evaluate(async () => {
    const c = window.__wf; c.on = false;
    const B = await import('/src/render/gpu/readback-watch.js'), t = B.readbackWatch.total, rb = Object.fromEntries(Object.keys(t).map((k) => [k, t[k] - (window.__rb0[k] || 0)]));
    return { cb: c.cb.slice(), js: c.js.slice(), at: c.at.slice(), rb, sites: [...B.readbackWatch.sites.entries()].slice(0, 6) };
  });
  const gaps = fr.at.slice(1).map((t, i) => t - fr.at[i]);
  // (an act's: its first frames one by one, the hitch's shape)
  // (the frames from the one the step was taken in: cb/js ms each, the step's own callback left out)
  let first = null;
  if (actMs) { const i0 = fr.at.findIndex((t) => t >= actMs.t0 - 0.01), idx = []; for (let i = Math.max(0, i0 - 1); i < fr.at.length && idx.length < 9; i++) if (Math.abs(fr.at[i] - actMs.t0) > 0.01) idx.push(i); first = `${idx.map((i) => `${fr.cb[i].toFixed(0)}/${fr.js[i].toFixed(0)}${fr.at[i] < actMs.t0 ? ' (before)' : ''}`).join('  ')}; the step itself ${actMs.ms.toFixed(1)} ms`; }
  return { cb: frameStatsOf(fr.cb, fr.at), js: frameStatsOf(fr.js), gap: frameStatsOf(gaps), readbacks: fr.rb, readbackSites: fr.sites, first, prof };
}
const walkStats = (p) => p.evaluate(async () => {
  const pl = window.__pilot, v = pl.walkUI.here && pl.walkUI.here.view, K = await import('/src/walk/walk-card.js').catch(() => null);
  return { place: pl.walkUI.place, on: pl.walkUI.on, card: v && v.cardStats ? { ...v.cardStats } : null, tail: K ? { ...K.WALK_CARD.last, on: K.WALK_CARD.on, why: K.WALK_CARD.why, frames: K.WALK_CARD.frames } : null, filmFrom: (await import('/src/render/gpu/post-gl.js')).gpuPost()?.filmFrom };
});

/** A still of the page with the clock and Math.random pinned and the grain off (after `frames` frames drawn so), as PNG bytes. */
async function still(p, frames = 8) {
  // (the film's grain off for the still: its noise is drawn from Math.random, and the two ways call it a different number of times; the fringes and dark corners stay)
  await p.evaluate(async () => { const F = await import('/src/render/film.js'); window.__grainWas = F.filmPart('grain'); F.setFilmPart('grain', 0); window.__pin(true); if (window.__fxShow) window.__fxShow(); });
  await p.evaluate((n) => new Promise((ok) => { let k = 0; const f = () => (++k >= n ? ok() : requestAnimationFrame(f)); requestAnimationFrame(f); }), frames);
  const png = await p.screenshot({ type: 'png' });
  await p.evaluate(async () => { window.__pin(false); const F = await import('/src/render/film.js'); F.setFilmPart('grain', window.__grainWas); });
  return png;
}
/** Two PNGs compared in the page (decoded by the browser): bytes that differ, the largest difference, of how many. */
const diffPng = (p, a, b) => p.evaluate(async ([a, b]) => {
  const img = async (s) => { const i = new Image(); i.src = `data:image/png;base64,${s}`; await i.decode(); const c = new OffscreenCanvas(i.width, i.height), x = c.getContext('2d'); x.drawImage(i, 0, 0); return x.getImageData(0, 0, i.width, i.height).data; };
  const A = await img(a), B = await img(b);
  let n = 0, max = 0, px = 0;
  for (let k = 0; k < A.length; k += 4) { let d0 = 0; for (let c = 0; c < 3; c++) { const d = Math.abs(A[k + c] - B[k + c]); if (d) { n++; d0 = Math.max(d0, d); } } if (d0) px++; max = Math.max(max, d0); }
  return { bytes: n, of: (A.length / 4) * 3, pixels: px, max };
}, [a.toString('base64'), b.toString('base64')]);

const out = { real: REAL, preset: PRESET, off: OFF, scenes: {} };
const fmt = (s) => `med ${s.median.toFixed(1)}  p90 ${s.p90.toFixed(1)}  p99 ${s.p99.toFixed(1)}  worst ${s.worst.toFixed(1)}  >16.7 ${s.over16}/${s.n}`;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
try {
  for (const G of GROUPS) {
    const mine = G.scenes.filter((s) => SCENES.includes(s));
    if (!mine.length) continue;
    let p;
    try { p = await open(G.system, G.query || ''); } catch (e) { for (const s of mine) { console.log(`${s}: skipped (${e.message})`); out.scenes[s] = { error: e.message }; } continue; }
    await p.waitForTimeout(WARM); // (the worlds' maps made ahead and the first bakes after the load: not the steady frame's)
    const cdp = PROFILE ? await p.context().newCDPSession(p) : null;
    for (const id of mine) {
      try {
        await p.evaluate(() => { window.__fxShow = null; }); // (the fight's flashes for its stills: that scene's alone)
        await SETUPS[id](p);
        await p.waitForTimeout(SETTLE);
        const act = ACTS[id] || null, r = await stats(p, SECONDS, act, act ? cdp : null);
        if (r.first) console.log(`  first frames cb/js ms: ${r.first}`);
        if (r.prof) { r.top = selfTop(r.prof, 20); console.log(`  top by self time over the arrival (${r.top.totalMs.toFixed(0)} ms in frames, gc ${r.top.gcMs.toFixed(0)}):`); for (const t of r.top.top) console.log(`    ${t.pct.toFixed(1).padStart(5)}%  ${t.key}`); }
        delete r.prof;
        r.walk = await walkStats(p);
        if (EVAL) { r.eval = await p.evaluate(`(async () => (${EVAL}))()`).catch((e) => `error: ${e.message}`); console.log(`  eval: ${JSON.stringify(r.eval)}`); }
        console.log(`\n${id}  (${r.walk.place}${r.walk.on ? '' : ', not walking'}; ${r.cb.fps.toFixed(1)} fps)`);
        console.log(`  cb   ${fmt(r.cb)}`);
        console.log(`  js   ${fmt(r.js)}`);
        console.log(`  gap  ${fmt(r.gap)}`);
        { const b = r.readbacks, n = b.readPixels + b.bufferReads + b.cardToCpu + b.cardReads; console.log(`  readbacks ${n} (readPixels ${b.readPixels}, cardToCpu ${b.cardToCpu}, cardReads ${b.cardReads}), waits ${b.waits}, getError ${b.glErrors} over ${r.cb.n} frames${n ? `  at ${JSON.stringify(r.readbackSites)}` : ''}`); }
        console.log(`  walk card ${JSON.stringify(r.walk.card)}  tail ${JSON.stringify(r.walk.tail)}  film ${JSON.stringify(r.walk.filmFrom)}`);
        if (cdp && !act) {
          await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 250 }); await cdp.send('Profiler.start');
          await p.waitForTimeout(4000);
          const { profile } = await cdp.send('Profiler.stop');
          r.top = selfTop(profile, 20);
          console.log(`  top by self time (${r.top.totalMs.toFixed(0)} ms in frames, gc ${r.top.gcMs.toFixed(0)}):`); for (const t of r.top.top) console.log(`    ${t.pct.toFixed(1).padStart(5)}%  ${t.key}`);
        }
        if (SHOTS) {
          await p.evaluate(() => { window.__pinT = undefined; });
          const a = await still(p);
          fs.writeFileSync(path.join(SHOTS, `${id}${OFF ? '-off' : ''}.png`), a);
          if (AB) {
            if (!NOISE) await p.evaluate(async () => { const K = await import('/src/walk/walk-card.js'); K.WALK_CARD.on = !K.WALK_CARD.on; });
            const b = await still(p);
            if (!NOISE) await p.evaluate(async () => { const K = await import('/src/walk/walk-card.js'); K.WALK_CARD.on = !K.WALK_CARD.on; });
            fs.writeFileSync(path.join(SHOTS, `${id}-${OFF ? 'on' : 'off'}.png`), b);
            r.diff = await diffPng(p, a, b);
            console.log(`  ${NOISE ? 'noise floor (two stills, the same way)' : 'A/B (card on vs off)'}: ${r.diff.bytes} of ${r.diff.of} bytes differ (${r.diff.pixels} pixels), at most ${r.diff.max} levels`);
          }
        }
        out.scenes[id] = r;
      } catch (e) { console.log(`${id}: failed: ${e.message.split('\n')[0]}`); out.scenes[id] = { error: e.message }; }
    }
    await p.context().close();
  }
} finally {
  await browser.close();
  srv.close();
}
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 1));
