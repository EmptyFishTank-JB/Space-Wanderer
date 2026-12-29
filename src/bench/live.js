// The in-game benchmark, live (src/bench/): builds each scene of the tour (src/bench/scenes.js) from the game's own code and data, draws it
// through the game's own flight renderer with the player's own graphics settings, and records what each frame cost (src/bench/runner.js).
// The pilot (src/ui/pilot.js) makes one with createLiveBench and calls frame() each frame while its `flying` state is 'bench'; it is loaded
// only when a run is asked for, so normal play never imports it. Nothing is read back from the card: the timings are timer queries
// (src/bench/gputimer.js), which hand back numbers, not pixels.
import { createRunner } from './runner.js';
import { BENCH_SCENES, BENCH_SEED, sceneClock, orbitPhase, altitudeKm, pitchDeg, cityEye, cityTarget, courserAngle, mapCamera, deepYaw } from './scenes.js';
import { createGpuTimer } from './gputimer.js';
import { buildReport } from './report.js';
import { saveReport, showReportFolder, canShowFolder } from './save.js';
import { loadHdModel } from '../models/index.js';
import { prepTick } from '../flight/world-prep.js';
import { systemScene, advance, v3, atLatLon, fromBody, toBody, wetAt, relief } from '../flight/world3d.js';
import { ortho } from '../flight/craft.js';
import { skyFor } from '../render/sky.js';
import { getSystem } from '../space/system.js';
import { mavisAt } from '../space/authored.js';
import { cityOf, siteHour } from '../city/site.js';
import { cloudsOf, cloudAt, texUV } from '../flight/sea-draw.js';
import { cloudOffOf } from '../flight/weather.js';
import { bodyTexture } from '../render/celestial.js';
import { MENU_SCENES, stageOf, driftCam } from '../flight/menustages.js';
import { CLASSES } from '../flight/traffic.js';
import { starField, mapView, microTier, starAlpha, labelAlpha, macroAlpha, DEFAULT_PITCH, landmarks, STEM_RADIUS_DEFAULT, MARK_RADIUS_DEFAULT } from '../flight/galview.js';
import { drawGalaxy } from '../flight/panels.js';
import { inhabited } from '../space/ports.js';
import { systemProfile } from '../space/atlas.js';
import { systemName } from '../space/galaxy.js';
import { hex, rect } from '../render/gfx.js';
import { gfxAll, presetOf, live as gfxLive } from '../render/graphics.js';
import { gpuDevice } from '../render/gpu/context.js';
import { gpuDiagnosticsShort } from '../render/gpu/diagnostics.js';
import * as UI from '../render/ui.js';

const D2R = Math.PI / 180;
const cls = (id) => CLASSES.find((c) => c.id === id);
const ahead = (cam, r, u, f) => v3.add(cam.p, v3.mul(v3.add(v3.add(v3.mul(cam.r, r), v3.mul(cam.u, u)), v3.mul(cam.f, f)), 0.001));
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
/**
 * A world made ready as the game makes it ready while the player is still far off (world-prep.js prepTick: its plates, faces, drainage, maps, its seas' spectra), in slices between
 * frames, until nothing is left or `maxS` seconds have gone. The scenes that start close to a world (the handoff, the descent, the city) would otherwise pay for all of it inside the
 * measured frames, a stall the game never shows (a player comes down from orbit over minutes). camP: where the scene's camera starts (km).
 */
async function readyWorld(scene, camP, targetId, maxS = 18) {
  const t0 = now();
  for (let i = 0; i < 4000 && now() - t0 < maxS * 1000; i++) {
    const r = prepTick(scene, camP, 0.016, { targetId, budgetMs: 8 });
    if (!r.pending) return;
    await new Promise((ok) => setTimeout(ok, 0));
  }
}

/** k radii from a world, `phase` degrees round from its sunward side, looking past its middle (the dev pages' far()). */
function far(b, k, phase, nudge) {
  const Ld = v3.norm(v3.mul(b.c, -1)), side = v3.norm(v3.cross(Ld, [0, 0, 1]));
  const dir = v3.norm(v3.add(v3.mul(Ld, Math.cos(phase * D2R)), v3.mul(side, Math.sin(phase * D2R))));
  const fr = ortho(v3.mul(dir, -1), [0, 0, 1]);
  return { p: v3.add(b.c, v3.mul(dir, b.R * k)), ...ortho(v3.norm(v3.add(fr.f, v3.mul(fr.r, -nudge))), [0, 0, 1]) };
}

// ───────── the scenes ─────────
// A built scene: { kind: 'flight', opts(u, elapsed, clock) -> the renderer's frame options (no post), prepare?() } or { kind: 'map', draw(ctx, ui, u, elapsed) }.
let solP = null;
/** Sol, made once and shared by the scenes that fly in it (each sets its own time when it starts). */
function solOf(data) {
  if (!solP) {
    const sol = getSystem(BENCH_SEED, 'real:sol', data.space), scene = systemScene(BENCH_SEED, 'real:sol', data.space, sol.startMt);
    advance(scene, sol.startMt);
    solP = { scene, sky: skyFor(BENCH_SEED, scene.sys, data.space), startMt: sol.startMt };
  }
  return solP;
}
/** A fixed spot on a world's land under cloud and a high sun, searched in a fixed order (the same spot every run); falls back to the spec's lat/lon. */
function groundSpot(scene, body, spec) {
  const Lb = toBody(body, v3.norm(v3.mul(body.c, -1)));
  const K = cloudsOf(body, bodyTexture(body.b, body.texSeed)), off = cloudOffOf(body, scene.mt || 0), UV0 = [0, 0], [E1, E2, AX] = body.basis;
  const cover = (n) => { const tx = v3.dot(n, E1), ty = v3.dot(n, E2), tz = v3.dot(n, AX); texUV(tx, ty, tz, UV0); return cloudAt(K, off, UV0[0], UV0[1], tx, ty, tz, 3000, 5); };
  for (const lat of [0.35, 0.2, 0.5, 0.05, -0.15, 0.7, -0.35]) for (let k = 0; k < 360; k++) {
    const lon = (k / 360) * 2 * Math.PI, n = atLatLon(body, lat, lon);
    if (v3.dot(n, Lb) < 0.55 || v3.dot(n, Lb) > 0.9 || wetAt(body, n) || cover(n) < 0.45) continue;
    return { n, lat, lon };
  }
  return { n: atLatLon(body, spec.path.lat, spec.path.lon), lat: spec.path.lat, lon: spec.path.lon, fallback: true };
}

async function buildEarthOrbit(spec, data) {
  const S = solOf(data), b = S.scene.byId[spec.body];
  advance(S.scene, S.startMt);
  return { kind: 'flight', opts: (u, el, clock) => ({ scene: S.scene, sky: S.sky, cam: far(b, spec.path.k, orbitPhase(spec, u), spec.path.nudge), t: clock, orbits: false }) };
}
async function buildGround(spec, data) {
  const S = solOf(data), b = S.scene.byId[spec.body];
  // the world turned to a time when the star is high over the chosen spot: scanned over one day in fixed steps, the first hit kept
  let mt = S.startMt, spot = null;
  for (let i = 0; i < 48 && !spot; i++) { mt = S.startMt + i * 1800; advance(S.scene, mt); const s = groundSpot(S.scene, b, spec); if (!s.fallback) spot = s; }
  if (!spot && spec.sunHigh) { // (a world with no clouds to search under, the dry descent: the spec's own place, turned to a time the star is high over it)
    for (let i = 0; i < 48 && !spot; i++) { mt = S.startMt + i * 1800; advance(S.scene, mt); const n = atLatLon(b, spec.path.lat, spec.path.lon), c = v3.dot(n, toBody(b, v3.norm(v3.mul(b.c, -1)))); if (c > 0.6 && c < 0.9) spot = { n, lat: spec.path.lat, lon: spec.path.lon }; }
  }
  if (!spot) { advance(S.scene, S.startMt); spot = groundSpot(S.scene, b, spec); }
  const up = fromBody(b, spot.n), east = v3.norm(v3.cross(b.axis, up)), north = v3.cross(up, east), a = spec.path.headingDeg * D2R;
  const gnd = spec.agl ? Math.max(0, relief(b, spot.n)) : 0; // (spec.agl: the altitude is over the GROUND at the spot, not over the sea-level sphere; a descent to 30 m must not end inside a mountain)
  const head = v3.norm(v3.add(v3.mul(east, Math.sin(a)), v3.mul(north, Math.cos(a))));
  await readyWorld(S.scene, v3.add(b.c, v3.mul(up, b.R + gnd + spec.path.altKm[0])), b.id);
  return {
    kind: 'flight', spot: { lat: +spot.lat.toFixed(3), lon: +spot.lon.toFixed(3), mt },
    opts: (u, el, clock) => {
      const alt = altitudeKm(spec, u), pitch = pitchDeg(spec, u) * D2R, f = v3.add(v3.mul(head, Math.cos(pitch)), v3.mul(up, Math.sin(pitch)));
      return { scene: S.scene, sky: S.sky, cam: { p: v3.add(b.c, v3.mul(up, b.R + gnd + alt)), ...ortho(f, up) }, t: clock, orbits: false };
    },
  };
}
/** A giant's air (EXTRA_SCENES giant-air): over its day side, the star sunDeg off the zenith, the camera sinking through the upper air and looking along the cloud tops. */
async function buildGiantAir(spec, data) {
  const S = solOf(data), b = S.scene.byId[spec.body];
  advance(S.scene, S.startMt);
  const Ld = v3.norm(v3.mul(b.c, -1)), side = v3.norm(v3.cross(Ld, [0, 0, 1])), a = spec.path.sunDeg * D2R;
  const up = v3.norm(v3.add(v3.mul(Ld, Math.cos(a)), v3.mul(side, Math.sin(a)))), head = v3.norm(v3.cross(Ld, side));
  return {
    kind: 'flight',
    opts: (u, el, clock) => {
      const alt = altitudeKm(spec, u), pitch = pitchDeg(spec, u) * D2R, f = v3.add(v3.mul(head, Math.cos(pitch)), v3.mul(up, Math.sin(pitch)));
      return { scene: S.scene, sky: S.sky, cam: { p: v3.add(b.c, v3.mul(up, b.R + alt)), ...ortho(f, up) }, t: clock, orbits: false };
    },
  };
}
async function buildCity(spec, data) {
  const at = mavisAt(BENCH_SEED, data.space), scene = systemScene(BENCH_SEED, at.systemId, data.space, 0), sky = skyFor(BENCH_SEED, scene.sys, data.space);
  const body = scene.byId[spec.body], site = scene.bases.find((x) => x.city);
  if (!body || !site) throw new Error('the city world is not in this build');
  cityOf(body, site);
  // the world turned to the chosen local hour of the port's day (a day is scanned in fixed steps)
  let best = null;
  for (let mt = 0; mt < 90720; mt += 120) { advance(scene, mt); const d = Math.abs(((siteHour(body, site) - spec.hour + 36) % 24) - 12); if (!best || d < best.d) best = { mt, d }; }
  advance(scene, best.mt);
  const upW = fromBody(body, site.nb), fW = fromBody(body, site.f), rW = fromBody(body, site.r), P0 = v3.add(body.c, v3.mul(upW, body.R + site.h));
  const world = ([x, y, z]) => v3.add(P0, v3.mul(v3.add(v3.add(v3.mul(fW, x), v3.mul(rW, y)), v3.mul(upW, z)), 0.001));
  await readyWorld(scene, world(cityEye(spec, 0)), body.id);
  return { kind: 'flight', opts: (u, el, clock) => { const p = world(cityEye(spec, u)), d = v3.norm(v3.sub(world(cityTarget(spec, u)), p)); return { scene, sky, cam: { p, ...ortho(d, upW) }, t: clock, orbits: false }; } };
}
/** One of the menu's staged scenes (src/flight/menustages.js) as frame options, as MenuBackdrop.render builds them. */
function menuStage(spec, data) {
  const i = MENU_SCENES.findIndex((s) => s.id === spec.menu);
  if (i < 0) throw new Error(`no menu scene ${spec.menu}`);
  const S = stageOf(i, data.space), sky0 = skyFor(S.seed, S.scene.sys, data.space), sky = S.skyOf ? S.skyOf(sky0) : sky0;
  return { S, sky, camAt: (t) => (S.camAt ? S.camAt(t) : driftCam(S, t)) };
}
function stageOpts({ S, sky }, cam, t) {
  if (S.update) S.update(t, cam);
  return { scene: S.scene, sky, cam, t, wt: (S.mt0 || 0) + t * (S.wtRate ?? 40), craft: null, models: S.models ? S.models(t, cam) : [], lamps: S.lamps ? S.lamps(t, cam) : [], spots: S.spots ? S.spots(t, cam) : [], rocks: S.rocks ? S.rocks(t, cam) : [], beams: S.beams ? S.beams(t, cam) : [], cockpit: null, orbits: false, figures: false, rounds: S.rounds ? S.rounds(t, cam) : [], impacts: S.impacts ? S.impacts(t, cam) : [], booms: S.booms ? S.booms(t, cam) : [], frameXf: S.frameXf, frameToWorld: (d) => d };
}
async function buildDrum(spec, data) {
  await Promise.all(['drum', 'drum-hangar', 'drum-bay-s', 'drum-bay-m', 'drum-bay-l'].map((id) => loadHdModel(id)));
  const M = menuStage(spec, data), B = M.S.base, to = M.S.st ? M.S.st.c : v3.add(B.p, v3.mul(B.f, 4));
  return { kind: 'flight', post: M.S.post || {}, opts: (u, el, clock) => { const k = spec.path.dolly[0] + (spec.path.dolly[1] - spec.path.dolly[0]) * u, cam = { ...M.camAt(clock), p: v3.add(B.p, v3.mul(v3.sub(to, B.p), k)) }; return stageOpts(M, cam, clock); } };
}
async function buildHangar(spec, data) {
  await Promise.all(['drum', 'drum-hangar', 'drum-bay-s', 'drum-bay-m', 'drum-bay-l'].map((id) => loadHdModel(id)));
  const M = menuStage(spec, data);
  return { kind: 'flight', post: M.S.post || {}, opts: (u, el, clock) => stageOpts(M, M.camAt(clock), clock) };
}
async function buildCourser(spec, data) {
  await loadHdModel('courser');
  const S = solOf(data), base = far(S.scene.byId[spec.body], 3.6, 55, 0.15);
  advance(S.scene, S.startMt);
  const P = ahead(base, 0, 0, spec.path.ahead), nose = base.f, up = base.u, c = cls('courser');
  const ship = { id: 'bench:courser', mesh: 'npc', cls: c, p: P, ...ortho(nose, up), thrust: 0.6, fr: null };
  return {
    kind: 'flight',
    opts: (u, el, clock) => {
      const a = courserAngle(spec, u), el0 = spec.path.elevDeg * D2R, r = spec.path.radiusM / 1000, side = v3.cross(up, nose);
      const dir = v3.add(v3.add(v3.mul(nose, Math.cos(a) * Math.cos(el0)), v3.mul(side, Math.sin(a) * Math.cos(el0))), v3.mul(up, Math.sin(el0)));
      const p = v3.add(P, v3.mul(v3.norm(dir), r));
      return { scene: S.scene, sky: S.sky, cam: { p, ...ortho(v3.sub(P, p), up) }, t: clock, models: [ship], orbits: false };
    },
  };
}
async function buildDeep(spec, data) {
  const S = solOf(data);
  advance(S.scene, S.startMt);
  return { kind: 'flight', opts: (u, el, clock) => { const y = deepYaw(spec, u), f = v3.norm([0.14, Math.sin(y), 1]); return { scene: S.scene, sky: S.sky, cam: { p: [0, 0, spec.path.distKm], ...ortho(f, [1, 0, 0]) }, t: clock, orbits: false }; } };
}
async function buildMap(spec, data) {
  const seed = BENCH_SEED, space = data.space, key = 'bench:map';
  let field = null;
  // (a star's record is worked out once and kept, as the game's own map keeps its records (pilot.js mwRec): the focus is fixed in this scene, so a record's
  // distance never changes. Building them anew every frame ran systemProfile (a whole economy: its neighbors, its bodies) for each settled star, 70% of the
  // 200 ms the scene took on the processor, none of it the map's drawing: docs/galmap-perf/)
  const recs = new Map();
  const recOf = (s, pos) => {
    let r = recs.get(s.id);
    if (r) return r;
    r = recMake(s, pos);
    recs.set(s.id, r);
    return r;
  };
  const recMake = (s, pos) => {
    const c = space.starClasses[s.cls] || {}, who = inhabited(seed, s);
    const r = { id: s.id, pos: s.pos, cls: s.cls, color: hex(c.color || '#ffffff'), d: Math.hypot(...s.pos.map((x, i) => x - pos[i])), fuel: 0.1, reach: true, inhabited: !!who, faction: who && who.faction, frontier: !!(who && who.frontier), scoop: false, station: false, name: null, lines: null, raw: s };
    if (who) r.pop = (systemProfile(seed, s.id, space) || { population: 0 }).population;
    return r;
  };
  return {
    kind: 'map',
    draw(ctx, ui, u) {
      const { dist, yaw } = mapCamera(spec, u), focus = spec.path.focus, size = { w: UI.UW, h: UI.UH };
      const cam = { focus, yaw, pitch: spec.path.pitch ?? DEFAULT_PITCH, dist, drop: 1, dropTo: 1 };
      const v = mapView(cam, size), tier = microTier(cam.dist), stars = [];
      if (!field) field = starField(seed, space);
      for (let i = 0; i < 40; i++) { field.update(v, tier, { budget: spec.path.budget, genMs: 4 }); if (field.complete) break; }
      for (const { st, w } of field.drawn(0)) { const r = recOf(st, focus); r.vis = starAlpha(v, tier, r.pos) * tier.k * Math.max(w, 1); stars.push(r); }
      for (const s of stars) { s.labelA = s.vis > 0 ? labelAlpha(cam.dist, s.pos, v.center, v.planeZ) * Math.min(1, s.vis * 1.5) : 0; if (!s.name && s.labelA > 0.01) s.name = systemName(seed, s.id); }
      const gal = { here: { name: 'Here', pos: focus, faction: null, pop: 0 }, hereShown: false, stars, range: 36, fuelRange: 30, far: false, regions: null, haze: null, shown: stars.length, route: null, lanes: null, preview: null, marks: [],
        realistic: false, mw: { view: v, tier, planeZ: v.planeZ, macro: macroAlpha(cam.dist), stems: 1, stemR: STEM_RADIUS_DEFAULT, markR: MARK_RADIUS_DEFAULT, marker: 'foot', laneA: 0, marks: landmarks([]), loading: false } };
      drawGalaxy(ui, gal, { cam, sel: -1, vert: false }, null, null, size);
    },
    key,
  };
}
const BUILDERS = { 'earth-orbit': buildEarthOrbit, 'handoff-300km': buildGround, 'cloud-descent': buildGround, 'terrain-descent-seas': buildGround, 'terrain-descent-dry': buildGround, 'city-night': buildCity, 'drum-approach': buildDrum, 'drum-hangar': buildHangar, 'courser-close': buildCourser, 'galaxy-map': buildMap, 'deep-space': buildDeep, 'giant-air': buildGiantAir };

// ───────── what is recorded about the machine ─────────
const COUNT = /readbacks|passes|steps|quads|levels|uploads|draws|count/i; // (counts, not times)
const numeric = (o, out, pre) => { for (const [k, v] of Object.entries(o || {})) { if (COUNT.test(k)) continue; if (typeof v === 'number' && Number.isFinite(v) && /ms$|^gpu/i.test(k)) out[pre + k] = v; else if (v && typeof v === 'object' && !Array.isArray(v) && typeof v.ms === 'number') out[pre + k] = v.ms; } };
/** The renderer's own per-pass times of the frame just drawn (the processor's side of each pass: submitting its calls), by name. */
export function passesOf(stats) {
  const out = {};
  numeric(stats, out, '');
  if (stats && stats.gpuFrame) numeric(stats.gpuFrame, out, 'frame.');
  return out;
}
/** What the frame did to the card: readbacks of the frame (0 where it stayed on the card). */
const readbacksOf = (stats) => (stats && stats.gpuFrame && Number.isFinite(stats.gpuFrame.readbacks) ? stats.gpuFrame.readbacks : 0);

function machine(platform, env = globalThis) {
  const nav = env.navigator || {}, scr = env.screen || {}, dpr = env.devicePixelRatio || 1, dev = (() => { try { return gpuDevice(); } catch { return null; } })(), gl = dev && dev.gl;
  let renderer = '', vendor = '', glVersion = '';
  try {
    const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
    renderer = String((dbg && gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) || (gl && gl.getParameter(gl.RENDERER)) || '');
    vendor = String((dbg && gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL)) || (gl && gl.getParameter(gl.VENDOR)) || '');
    glVersion = String((gl && gl.getParameter(gl.VERSION)) || '');
  } catch { /* the card would not say */ }
  const cv = env.document && env.document.getElementById ? env.document.getElementById('feed') : null;
  return {
    runtime: platform && platform.name === 'electron' ? 'electron' : 'browser', os: (nav.userAgentData && nav.userAgentData.platform) || nav.platform || '', userAgent: nav.userAgent || '',
    renderer, vendor, glVersion, screen: { w: scr.width || 0, h: scr.height || 0, dpr }, canvas: { w: cv ? cv.width : 0, h: cv ? cv.height : 0 }, renderScale: gfxLive.scale, fullscreen: !!(platform && platform.isFullscreen && platform.isFullscreen()), hz: Math.round(gfxLive.hz || 0),
    gpuPath: gfxLive.renderer && gfxLive.renderer.path === 'gpu' ? 'gpu' : 'software',
    gpuDiag: (() => { try { return gpuDiagnosticsShort(env); } catch { return null; } })(),
  };
}
async function buildInfo(env = globalThis) {
  const out = { sha: null, manifest: null, version: null };
  const get = async (u) => { try { const r = await env.fetch(u, { cache: 'no-store' }); return r.ok ? r : null; } catch { return null; } };
  const bi = env.fetch ? await get('build-info.json') : null;
  if (bi) { try { const j = await bi.json(); out.sha = j.sha ? String(j.sha) : null; } catch { /* not json */ } }
  const pm = env.fetch ? await get('precache-manifest.js') : null;
  if (pm) { try { const t = await pm.text(), m = /"version":\s*"([0-9a-f]+)"/.exec(t); out.manifest = m ? m[1] : null; } catch { /* unreadable */ } }
  const api = env.electronAPI;
  if (api && api.versions) out.version = `electron ${api.versions.electron || '?'}`;
  return out;
}

// ───────── the live run ─────────
/**
 * The run. o: { renderer (the pilot's GraphicsRenderer), data (the game's), post () -> the graphics settings as render-post options, platform }.
 * Returns { start(), frame(ctx, ui) -> the screen's state, cancel(), key(k), state, report, saved, openFolder() }.
 */
export function createLiveBench(o) {
  const runner = createRunner(), env = globalThis;
  let timer = null, built = null, buildP = null, report = null, saved = null, err = null, machineInfo = null, build = null, spot = null, lastGap = 0, lastNow = 0, building = -1;
  const gl = () => { const d = gpuDevice(); return d && d.gl; };
  const api = {
    get runner() { return runner; },
    get report() { return report; },
    get saved() { return saved; },
    get error() { return err; },
    get spot() { return spot; },
    get fps() { return lastGap > 0 ? 1000 / lastGap : 0; },
    get canShowFolder() { return canShowFolder(o.platform); },
    start() {
      machineInfo = machine(o.platform, env);
      buildInfo(env).then((b) => { build = b; });
      timer = createGpuTimer(gl());
      machineInfo.gpuTimer = timer.available;
      runner.begin(now());
    },
    cancel() { runner.cancel(now()); if (timer) timer.dispose(); },
    /** A key or pad button on the screen: 'cancel' while running, 'folder' / 'back' when it is over. Returns what the pilot should do: 'leave' or null. */
    key(k) {
      if (runner.running) { if (k === 'Escape' || k === 'cancel') { api.cancel(); return 'leave'; } return null; } // (A does nothing while it runs: a stray press must not end it)
      if (k === 'Enter' && api.canShowFolder) { showReportFolder(o.platform); return null; }
      return k === 'Escape' || k === 'Enter' || k === 'cancel' ? 'leave' : null;
    },
    /** One frame: draws the scene (or its loading screen) onto ctx (the game's picture) and ui (its UI layer). Returns the runner's tick. */
    frame(ctx, ui) {
      const t = now();
      lastGap = lastNow ? t - lastNow : 0; lastNow = t;
      if (timer) for (const r of timer.poll()) runner.gpu(r.tag, r.ms);
      const tk = runner.tick(t);
      if (tk.action === 'idle' || runner.phase === 'done') { rect(ctx, [0, 0, 0], 0, 0, 320, 180, 1); if (timer) { timer.dispose(); timer = null; } if (!report && runner.phase === 'done') api.finish(); return tk; }
      if (tk.action === 'wait') {
        rect(ctx, [0, 0, 0], 0, 0, 320, 180, 1);
        if (runner.phase === 'building' && building !== runner.index) {
          building = runner.index; built = null; err = null;
          buildP = (BUILDERS[tk.spec.id] ? BUILDERS[tk.spec.id](tk.spec, o.data) : Promise.reject(new Error('no builder'))).then((b) => { built = b; if (b.spot) spot = b.spot; runner.built(now()); }).catch((e) => { runner.failed(now(), (e && e.message) || String(e)); });
        }
        return tk;
      }
      // draw
      const spec = tk.spec, clock = sceneClock(spec, tk.elapsed), p0 = now();
      if (built.kind === 'map') {
        rect(ctx, [0, 0, 0], 0, 0, 320, 180, 1);
        built.draw(ctx, ui, tk.u);
        runner.record({ frame: tk.frame, now: t, cpuMs: now() - p0, readbacks: 0, passes: {}, on: { gpuPath: gfxLive.renderer.path === 'gpu', frame: false } });
        return tk;
      }
      const opts = built.opts(tk.u, tk.elapsed, clock);
      if (opts.scene && opts.cam) prepTick(opts.scene, opts.cam.p, lastGap / 1000 || 0.016, {}); // (as the game's own frame does it: the worlds' slices and seas, a millisecond or two, not in the frame's cpu number below)
      opts.post = { ...o.post(opts.cam), ...(built.post || {}) };
      const timed = !tk.warm && timer && timer.begin();
      const p1 = now();
      try { o.renderer.render(ctx, opts); } finally { if (timed) timer.end(tk.frame); }
      const cpuMs = now() - p1, st = o.renderer.stats || {};
      if (typeof window !== 'undefined') window.__benchStats = st; // (the last frame's stats, for tools/scene-perf.mjs's per-frame breakdown)
      runner.record({ frame: tk.frame, now: t, cpuMs, readbacks: readbacksOf(st), passes: passesOf(st), on: { gpuPath: !!opts.post.gpu, frame: !!opts.post.frame } });
      return tk;
    },
    /** The run is over: the report built and saved (a file in the desktop build, a download in a browser). */
    finish() {
      if (report) return report;
      const done = runner.phase === 'done';
      report = buildReport({ startedAt: runner.startedAt || new Date(), durationS: runner.seconds(now()), completed: done, scenes: runner.results(), env: machineInfo || {}, settings: { preset: presetOf(), all: gfxAll() }, build: build || {} });
      if (done) saveReport(report, o.platform).then((r) => { saved = r; });
      return report;
    },
    async openFolder() { return showReportFolder(o.platform); },
  };
  return api;
}
