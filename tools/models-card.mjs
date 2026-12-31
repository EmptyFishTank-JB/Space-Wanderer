// The flight's 3D models and the card (docs/engine/models-card.md): in scenes with traffic, combat and a black hole's lens, with the GPU renderer and the one card frame, per frame:
//   - the frame's JavaScript (each requestAnimationFrame callback less the calls that wait for the card: drawImage, getError, finish, readPixels, ...; SwiftShader draws inside
//     them, a real card does not): median, p90, p99, worst, frames over 16.7 ms;
//   - the models' part (render.js model/station, render-post.js sceneOnCard, gpu-models-draw.js drawScene: tools/drive-profile-parts.mjs) on the processor, and on the card where
//     the browser has timer queries (a real card's Chrome; SwiftShader has none), with the card's whole frame;
//   - what the processor still rasterizes: the walk raster's triangles filled (Raster.tri, recorded ones for the card left out), and render.js model() calls (the far ships'
//     points of light, the shapes the card did not take) and their ms;
//   - the card's models pass: its instances, the models it had nothing of on the picture (gpuLeft), readbacks and the meshes uploaded.
// With --shots DIR: the clock pinned (every frame the same state), the same frame drawn as the game draws it now (B), with the old fallbacks back (A: SpaceRenderer.oldFallbacks,
// every model on the processor next to a black hole's lens or where the card had none on the picture) and as now again (B2, the noise floor), and the differences printed.
//
//   node tools/models-card.mjs [--realgpu] [--scene earth,orbit,cruise,station,combat,hole | all] [--seconds 6] [--warm 3] [--viewport 960x540 (640x360 on SwiftShader)]
//                              [--shots DIR] [--json out.json] [--eval "expr" (a page expression printed after each scene)] [--root CHECKOUT (serve another tree: the "before"; its shots have no A)]
//     earth   Sol: 2.5 km off the Earth station's slot, its traffic (14 to 20 ships) coming and going, chase view
//     orbit   Sol: the free camera 1,200 km over Earth's day side, just ahead of the ship and turned from it (the ship behind the eye: the card has nothing on the picture)
//     cruise  Sol: gravitational cruise 60 km out from the Earth station, its traffic far points of light
//     station mw1:0.-1.-1.4 (tools/cpu-frame.mjs's): 2.5 km off its slot, chase view
//     combat  the same system: four pirates ahead at 0.3 to 0.9 km, two loot canisters, chase view
//     hole    mw1:-1.-1.-1.32 (a black hole): the ship in cruise 200,000 km out, the chase view at the hole; put in by this tool, a ship near the hole (bent by its lens, a point
//             of light): your own ship, not bent, was the processor's before while any model was bent
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0. About 1 to 1.5 minutes a scene on SwiftShader.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { statsOf, meanOf, diffPictures } from './models-card-lib.mjs';
import { decodePng } from './png.mjs';

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const REAL = realGpu(args), SECONDS = Number(opt('--seconds', 6)), WARM = Number(opt('--warm', 3)), VP = opt('--viewport', REAL ? '960x540' : '640x360').split('x').map(Number);
const EVAL = opt('--eval', ''), SHOTS = opt('--shots', ''), JSON_OUT = opt('--json', ''), ROOT = path.resolve(opt('--root', path.join(TOOLS, '..')));
const SYSTEMS = { earth: 'real:sol', orbit: 'real:sol', cruise: 'real:sol', station: 'mw1:0.-1.-1.4', combat: 'mw1:0.-1.-1.4', hole: 'mw1:-1.-1.-1.32' };
const ORDER = Object.keys(SYSTEMS);
const want = opt('--scene', 'all'), SCENES = want === 'all' ? ORDER : want.split(',').filter(Boolean);
for (const s of SCENES) if (!ORDER.includes(s)) { console.log(`unknown scene ${s}; scenes: ${ORDER.join(', ')}`); process.exit(2); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  // (this tool's own page helpers come from this checkout, the game from ROOT)
  const file = u.startsWith('/tools/') ? path.join(TOOLS, '..', u) : path.join(ROOT, u === '/' ? 'index.html' : u);
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));
const base = `http://127.0.0.1:${srv.address().port}`;
const Q = `skipmenu=1&renderer=gpu${REAL ? '' : '&gpuframe=1&gpuground=1&gpusea=1&gpufx=1&gputrack=1&gpureal=1'}`;

// The page's side: the waits taken out of each frame, the frame's parts by the section timer (processor, and card where it can), the walk raster's fills and model()'s calls counted.
const probe = () => {
  window.__wait = 0;
  const D = (window.__mc = { on: false, frames: [], card: [], timer: null, fills: 0, calls: 0, callMs: 0 });
  const wrap = (proto, name) => { const f = proto && proto[name]; if (!f) return; proto[name] = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { window.__wait += performance.now() - t; } }; };
  wrap(CanvasRenderingContext2D.prototype, 'drawImage'); wrap(CanvasRenderingContext2D.prototype, 'getImageData');
  if (typeof OffscreenCanvasRenderingContext2D !== 'undefined') { wrap(OffscreenCanvasRenderingContext2D.prototype, 'drawImage'); wrap(OffscreenCanvasRenderingContext2D.prototype, 'getImageData'); }
  for (const n of ['readPixels', 'finish', 'getError', 'getSyncParameter', 'clientWaitSync']) wrap(WebGL2RenderingContext.prototype, n);
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((ts) => {
    const T = D.timer;
    if (!T || !D.on) return cb(ts);
    const t0 = performance.now(), w0 = window.__wait, f0 = D.fills, c0 = D.calls, m0 = D.callMs;
    T.beginFrame(D.frames.length);
    try { cb(ts); } finally {
      const r = T.endFrame();
      if (r && r.calls.render) {
        const st = window.__pilot.dev.stats ? window.__pilot.dev.stats() : null, gf = st && st.gpuFrame, sc = st && st.gpuScene, gl = st && st.gpuLeft;
        D.frames.push({ js: Math.max(0, performance.now() - t0 - (window.__wait - w0)), models: r.cpu.models || 0, fills: D.fills - f0, calls: D.calls - c0, callMs: D.callMs - m0, inst: sc && sc.ok ? sc.instances : 0, left: gl ? gl.culled : 0, readbacks: gf ? gf.readPixels || 0 : 0, uploads: sc && sc.meshUploads ? sc.meshUploads : 0, card: !!(gf && gf.tail) });
      }
      for (const c of T.poll()) D.card.push(c);
    }
  });
};

async function open(system) {
  const ctx = await browser.newContext({ viewport: { width: VP[0], height: VP[1] } });
  await ctx.addInitScript((still) => {
    try {
      for (const [k, v] of [['uiSize', '1'], ['hudStyle', 'classic'], ...(still ? [['filmGrain', '0'], ['colorFringes', '0'], ['darkCorners', '0'], ['filmLook', '0']] : [])]) localStorage.setItem(`space-wanderer.${k}`, v);
      localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu' }));
    } catch { /* fine */ }
  }, !!SHOTS);
  await ctx.addInitScript(probe);
  const p = await ctx.newPage();
  p.setDefaultTimeout(600000);
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) console.log('console error:', m.text().slice(0, 300)); });
  await p.goto(`${base}/?${Q}&system=${encodeURIComponent(system)}`);
  await p.waitForFunction((s) => window.__pilot && window.__pilot.session && window.__pilot.session.scene && window.__pilot.session.systemId === s, system, { timeout: 300000 });
  await p.evaluate(async () => {
    const G = await import('/src/render/graphics.js');
    for (const [id, v] of Object.entries(G.PRESETS.HIGH)) G.setGfx(id, v);
    G.setGfx('renderScale', 1); G.setGfx('renderer', 'gpu');
    window.__pilot.session.noEncounters = true;
  });
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 300000 }).catch(() => console.log('the card frame did not come on'));
  const avail = await p.evaluate(async () => {
    const { createSectionTimer } = await import('/src/bench/section-timer.js'), { gpuDevice } = await import('/src/render/gpu/context.js'), P = await import('/tools/drive-profile-parts.mjs');
    const { Raster } = await import('/src/walk/raster.js'), RM = await import('/src/flight/render.js');
    const dev = gpuDevice(), T = createSectionTimer({ gl: dev && dev.gl, now: () => performance.now() - window.__wait });
    await P.wrapParts(T, window.__pilot);
    const D = window.__mc, tri = Raster.prototype.tri, model = RM.SpaceRenderer.prototype.model;
    Raster.prototype.tri = function (...a) { if (!this.rec) D.fills++; return tri.apply(this, a); }; // (a recorded triangle is the card's: not counted)
    RM.SpaceRenderer.prototype.model = function (...a) { const t = performance.now(); D.calls++; try { return model.apply(this, a); } finally { D.callMs += performance.now() - t; } };
    D.timer = T;
    return { card: T.available, oldSwitch: 'oldFallbacks' in RM.SpaceRenderer };
  });
  return { p, ctx, avail };
}

// ───────── the scenes ─────────
const SETUP = {
  earth: async () => {
    const C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sc = s.scene;
    if (s.fcam) pl.leaveFreeCam();
    if (pl.flying !== 'ship') pl.takeHelm();
    const sh = s.ship, q = C.ortho([-1, 0, 0], [0, 0, 1]);
    sh.dock = null; sh.atSpire = null; sh.dockSpire = null; s.inside = false; s.look = null;
    sh.mode = 'normal'; sh.fr = { kind: 'station' }; sh.p = [2.5, 0.05, 0.02]; sh.f = q.f; sh.r = q.r; sh.u = q.u; sh.v = [0, 0, 0]; sh.gear = false; sh.throttle = 0;
    s.target = 'station'; pl.dev.setView('ship', 'chase');
    return `${sc.station.id}, traffic ${s.traffic.length}`;
  },
  orbit: async () => {
    const W = await import('/src/flight/world3d.js'), pl = window.__pilot, s = pl.session, sc = s.scene, body = sc.byId.earth, sh = s.ship, V = W.v3;
    if (s.fcam) pl.leaveFreeCam();
    if (pl.flying !== 'ship') pl.takeHelm();
    // (the ship 1,200 km over the day side, flying level toward the horizon; the free camera 250 m ahead of its nose looking the same way: the ship just behind the eye)
    const sun = V.norm(V.mul(body.c, -1)), side = V.norm(V.cross(sun, [0, 0, 1])), upW = V.norm(V.add(sun, V.mul(side, 0.8))), up = W.toBody(body, upW);
    sh.dock = null; sh.atSpire = null; sh.dockSpire = null; s.inside = false; s.look = null; sh.mode = 'normal'; sh.gear = false; sh.throttle = 0; sh.v = [0, 0, 0];
    sh.fr = { kind: 'spin', id: body.id }; sh.p = V.mul(up, body.R + 1200);
    const east = V.norm(V.cross([0, 0, 1], up)), f = V.norm(V.sub(east, V.mul(up, 0.35))), r = V.norm(V.cross(f, up)), u = V.cross(r, f);
    Object.assign(sh, { f, r, u });
    pl.dev.setView('ship', 'chase');
    const w = (await import('/src/flight/craft.js')).worldOf(sc, sh);
    if (!s.fcam) pl.enterFreeCam();
    Object.assign(s.fcam, { p: V.add(w.p, V.mul(w.f, 0.25)), f: w.f, r: w.r, u: w.u, hud: false, note: null });
    const shp = w.p;
    return `ship ${Math.round(V.len(V.sub(shp, body.c)) - body.R)} km up, traffic ${s.traffic.length}`;
  },
  cruise: async () => {
    const W = await import('/src/flight/world3d.js'), pl = window.__pilot, s = pl.session, sc = s.scene, body = sc.byId.earth, sh = s.ship, V = W.v3;
    if (s.fcam) pl.leaveFreeCam();
    if (pl.flying !== 'ship') pl.takeHelm();
    const fr = W.stationFrame(sc.station, sc.t), out = V.norm(V.sub(fr.c, body.c)), Pw = V.add(fr.c, V.mul(out, 60)), n = V.norm(V.sub(Pw, body.c));
    sh.dock = null; sh.atSpire = null; sh.dockSpire = null; s.inside = false; s.look = null; sh.gear = false; sh.v = [0, 0, 0];
    sh.fr = { kind: 'spin', id: body.id }; sh.p = V.mul(W.toBody(body, n), V.len(V.sub(Pw, body.c)));
    const f = V.norm(V.mul(sh.p, -1)), r = V.norm(V.cross(f, [0, 0, 1])), u = V.cross(r, f);
    Object.assign(sh, { f, r, u });
    s.target = 'station'; pl.dev.setView('ship', 'chase'); sh.mode = 'gravity'; sh.throttle = 0.3;
    return `gravity cruise, traffic ${s.traffic.length} (${s.traffic.filter((x) => x.sc).length} in cruise)`;
  },
  station: async () => {
    const C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session;
    if (s.fcam) pl.leaveFreeCam();
    if (pl.flying !== 'ship') pl.takeHelm();
    const sh = s.ship, q = C.ortho([-1, 0, 0], [0, 0, 1]);
    sh.dock = null; sh.atSpire = null; sh.dockSpire = null; s.inside = false; s.look = null;
    sh.mode = 'normal'; sh.fr = { kind: 'station' }; sh.p = [2.5, 0.05, 0.02]; sh.f = q.f; sh.r = q.r; sh.u = q.u; sh.v = [0, 0, 0]; sh.gear = false; sh.throttle = 0;
    s.target = 'station'; pl.dev.setView('ship', 'chase');
    return `traffic ${s.traffic.length}`;
  },
  combat: async () => {
    const W = await import('/src/flight/world3d.js'), pl = window.__pilot, s = pl.session, sc = s.scene, body = sc.byId.p4, sh = s.ship, V = W.v3;
    if (s.fcam) pl.leaveFreeCam();
    if (pl.flying !== 'ship') pl.takeHelm();
    const sun = V.norm(V.mul(body.c, -1)), side = V.norm(V.cross(sun, [0, 0, 1])), out = V.norm(V.add(sun, V.mul(side, 0.6)));
    sh.dock = null; sh.atSpire = null; sh.dockSpire = null; s.inside = false; s.look = null; sh.mode = 'normal'; sh.gear = false; sh.throttle = 0; sh.v = [0, 0, 0];
    sh.fr = { kind: 'spin', id: body.id };
    const P = V.mul(W.toBody(body, out), body.R * 2.5), f = V.norm(V.mul(P, -1)), r = V.norm(V.cross(f, [0, 0, 1])), u = V.cross(r, f);
    sh.p = P; Object.assign(sh, { f, r, u });
    pl.dev.setView('ship', 'chase');
    s.hardpoints = true; s.hpK = 1; pl.spawnPirates(4);
    // (the pirates put ahead of the ship, 0.3 to 0.9 km off, facing it; two canisters of loot between: all in the picture; in the ship's own turning frame)
    const fw = sh.f, rw = sh.r, uw = sh.u, at = (k, s2, dz) => V.add(V.add(V.add(sh.p, V.mul(fw, k)), V.mul(rw, s2)), V.mul(uw, dz));
    const place = () => s.fighters.slice(-4).forEach((F, i) => { F.fr = { ...sh.fr }; F.p = at(0.3 + i * 0.2, (i - 1.5) * 0.12, i % 2 ? 0.05 : -0.04); F.v = [0, 0, 0]; F.f = V.mul(fw, -1); F.r = V.mul(rw, -1); F.u = uw; });
    place(); window.__mcAgain = place; // (put back ahead before the pictures: they fly off and circle meanwhile)
    for (const [k, dz] of [[0.12, 0.01], [0.18, -0.015]]) s.loot.push({ kind: 'salvage', name: 'Salvage', value: 100, fr: { ...sh.fr }, p: at(k, 0, dz), t: s.t });
    clearInterval(window.__keepAlive); const hull = sh.hull; window.__keepAlive = setInterval(() => { if (sh.hull < hull) sh.hull = hull; }, 100);
    return `fighters ${s.fighters.length}, loot ${s.loot.length}, traffic ${s.traffic.length}`;
  },
  hole: async () => {
    const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sc = s.scene, V = W.v3, st = sc.star, CL = await import('/src/flight/traffic.js');
    if (!st || !st.b || st.b.cls !== 'BH') throw new Error('no black hole here');
    if (s.fcam) pl.leaveFreeCam();
    if (pl.flying !== 'ship') pl.takeHelm();
    // (the ship as it comes into the system, in cruise 200,000 km out, turned to the hole: the chase view looks at its lens)
    const sh = s.ship, w = C.worldOf(sc, sh), f = V.norm(V.sub(st.c, w.p)), r = V.norm(V.cross(f, [0, 0, 1])), u = V.cross(r, f);
    if (sh.fr.kind !== 'star') throw new Error(`the ship's frame is ${sh.fr.kind}, not the star's`);
    Object.assign(sh, { f, r, u }); sh.v = [0, 0, 0]; sh.throttle = 0;
    pl.dev.setView('ship', 'chase');
    // (a ship put into each frame by this tool, as the renderer is handed them, from that frame's eye: near the hole, so the lens bends it (a point of light, the processor's
    // before the lens as ever). Your own ship in the chase view is not bent: the card's now, the processor's before while any model was bent)
    const cls = CL.CLASSES[1] || CL.CLASSES[0], R = pl.renderer, f0 = R.render.__mcOf || R.render;
    const wr = function (ctx, o, ...a) {
      if (o && o.models && o.cam) {
        const c = o.cam, z = V.dot(V.sub(st.c, c.p), c.f);
        o.models = o.models.concat([
          { id: 'mc:bent', mesh: 'npc', cls, p: V.add(V.add(c.p, V.mul(c.f, z * 0.8)), V.mul(c.r, z * 0.01)), f: c.r, r: V.mul(c.f, -1), u: c.u, thrust: 0.5 },
        ]);
      }
      return f0.call(this, ctx, o, ...a);
    };
    wr.__mcOf = f0; wr.__sectionOf = f0.__sectionOf || f0; R.render = wr;
    return `the ship in cruise ${Math.round(V.len(V.sub(w.p, st.c)))} km from the hole (mass ${st.b.mass.toFixed(1)}), chase view at it, a bent ship put in`;
  },
};
const AFTER = {
  combat: () => { const pl = window.__pilot; clearInterval(window.__keepAlive); pl.session.fighters.length = 0; pl.session.loot.length = 0; },
  orbit: () => { const pl = window.__pilot; if (pl.session.fcam) pl.leaveFreeCam(); },
  cruise: () => { const sh = window.__pilot.session.ship; sh.mode = 'normal'; sh.throttle = 0; },
  hole: () => { const pl = window.__pilot, R = pl.renderer; if (R.render.__mcOf) R.render = R.render.__mcOf; if (pl.session.fcam) pl.leaveFreeCam(); },
};

/** The clock held (every frame then draws the same moment) or let go. */
const pin = (p, on) => p.evaluate((on) => {
  const W = window;
  if (on && !W.__pinned) {
    const pn = performance.now.bind(performance), dn = Date.now, mr = Math.random, t = pn(), d = dn();
    W.__pinned = { pn, dn, mr };
    performance.now = () => t; Date.now = () => d;
    let k = 0; Math.random = () => { k = (k * 1103515245 + 12345) & 0x7fffffff; return k / 0x80000000; };
    W.__reseed = () => { k = 0; };
  } else if (!on && W.__pinned) { performance.now = W.__pinned.pn; Date.now = W.__pinned.dn; Math.random = W.__pinned.mr; W.__pinned = null; }
}, on);
const frames = (p, n) => p.evaluate((n) => new Promise((ok) => { let k = 0; const step = () => { if (window.__reseed) window.__reseed(); if (++k >= n) ok(); else requestAnimationFrame(step); }; requestAnimationFrame(step); }), n);
const readPng = (file) => decodePng(fs.readFileSync(file));

async function scene(p, id, avail) {
  const note = await p.evaluate(SETUP[id]);
  await p.waitForTimeout(WARM * 1000);
  await p.evaluate(() => { const D = window.__mc; D.frames.length = 0; D.card.length = 0; D.on = true; });
  await p.waitForTimeout(SECONDS * 1000);
  const F = await p.evaluate(() => { const D = window.__mc; D.on = false; return { frames: D.frames.slice(1), card: D.card.slice() }; });
  const fr = F.frames, card = F.card.filter((c) => c.total > 0);
  const out = {
    id, system: SYSTEMS[id], note, frames: fr.length, js: statsOf(fr.map((f) => f.js)), modelsJs: statsOf(fr.map((f) => f.models)),
    card: card.length ? statsOf(card.map((c) => c.total)) : null, modelsCard: card.length ? statsOf(card.map((c) => c.card.models || 0)) : null,
    fills: meanOf(fr.map((f) => f.fills)), modelCalls: meanOf(fr.map((f) => f.calls)), modelMs: meanOf(fr.map((f) => f.callMs)), instances: meanOf(fr.map((f) => f.inst)), leftCulled: meanOf(fr.map((f) => f.left)),
    readbacks: fr.reduce((s, f) => s + f.readbacks, 0), uploads: fr.reduce((s, f) => s + f.uploads, 0), notCard: fr.filter((f) => !f.card).length,
  };
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    await p.evaluate(() => { if (window.__mcAgain) window.__mcAgain(); window.__mcAgain = null; });
    await pin(p, true);
    const shot = async (name) => { await frames(p, 4); const file = path.join(SHOTS, `${id}-${name}.png`); await p.screenshot({ path: file, timeout: 300000 }); return file; };
    const B = await shot('B');
    let A = null;
    if (avail.oldSwitch) { await p.evaluate(async () => { (await import('/src/flight/render.js')).SpaceRenderer.oldFallbacks = true; }); A = await shot('A'); await p.evaluate(async () => { (await import('/src/flight/render.js')).SpaceRenderer.oldFallbacks = false; }); }
    const B2 = await shot('B2');
    await pin(p, false);
    out.shots = { B, A, B2, noise: diffPictures(readPng(B), readPng(B2)), oldVsNew: A ? diffPictures(readPng(A), readPng(B)) : null };
  }
  if (EVAL) { out.evaluated = await p.evaluate(EVAL).catch((e) => `eval failed: ${e.message.split('\n')[0]}`); console.log(`--eval ${id}: ${JSON.stringify(out.evaluated)}`); }
  await p.evaluate(AFTER[id] || (() => {})).catch(() => {});
  return out;
}

const fmt = (s) => (s ? `${s.median} / ${s.p90} / ${s.p99} / ${s.worst} (${s.over16} over 16.7)` : '-');
const results = [];
console.log(`models-card: ${REAL ? 'real card (Chrome)' : 'SwiftShader (the card is the processor here: card times not available, the JS column is what carries over)'}, ${VP.join('x')}, HIGH, render scale 1; root ${ROOT}`);
try {
  for (const sys of [...new Set(SCENES.map((s) => SYSTEMS[s]))]) {
    const { p, ctx, avail } = await open(sys);
    for (const id of SCENES.filter((s) => SYSTEMS[s] === sys)) {
      const t0 = Date.now();
      try {
        const r = await scene(p, id, avail);
        results.push(r);
        console.log(`\n=== ${id} (${r.system}: ${r.note}; ${Math.round((Date.now() - t0) / 1000)} s): ${r.frames} frames${r.notCard ? `, WARNING ${r.notCard} not the card's frame` : ''}`);
        console.log(`  JS ms/frame median / p90 / p99 / worst: ${fmt(r.js)}`);
        console.log(`  models part, processor ms/frame: ${fmt(r.modelsJs)};  card frame ms: ${fmt(r.card)};  models part on the card: ${fmt(r.modelsCard)}`);
        console.log(`  processor fills ${r.fills}/frame, model() calls ${r.modelCalls}/frame (${r.modelMs} ms), card instances ${r.instances}, off-picture models with no card plan ${r.leftCulled}, readbacks ${r.readbacks}, mesh uploads ${r.uploads}`);
        if (r.shots) console.log(`  shots: noise (B vs B2) ${JSON.stringify(r.shots.noise)}; old vs new (A vs B) ${JSON.stringify(r.shots.oldVsNew)}`);
      } catch (e) {
        results.push({ id, error: e.message.split('\n')[0] });
        console.log(`\n=== ${id}: NOT MEASURED (${e.message.split('\n')[0]})`);
      }
    }
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }
console.log('\nsummary: scene | JS median / p90 / p99 / worst | models JS median | card median | fills | model() calls (ms) | instances | readbacks');
for (const r of results) if (!r.error) console.log(`  ${r.id.padEnd(8)} ${r.js.median} / ${r.js.p90} / ${r.js.p99} / ${r.js.worst} | ${r.modelsJs.median} | ${r.card ? r.card.median : '-'} | ${r.fills} | ${r.modelCalls} (${r.modelMs}) | ${r.instances} | ${r.readbacks}`);
if (JSON_OUT) { fs.mkdirSync(path.dirname(path.resolve(JSON_OUT)), { recursive: true }); fs.writeFileSync(JSON_OUT, JSON.stringify({ when: new Date().toISOString(), real: REAL, viewport: VP, root: ROOT, results }, null, 1)); console.log(`\n${JSON_OUT}`); }
