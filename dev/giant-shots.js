// Gas giant air, stages 2 to 5 (dev/giant-shots.html, run by node tools/giant-stages-shots.mjs): Mavis 1102 and a generated giant (p9 of mw1:0.0.0.14) from orbit down into the air,
// every frame the game's own flight renderer on the card at render scale 1 (the target picture, 320 x 180). window.giantShots: { SHOTS, shot(name, opts) }.
import { loadData } from '../src/load.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { gpuDecide } from '../src/render/gpu/context.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { stageOf } from '../src/flight/menustages.js';
import { skyFor } from '../src/render/sky.js';
import { systemScene, advance, rotate, v3 } from '../src/flight/world3d.js';
import { weatherOf, greatOf, cloudBands } from '../src/flight/atmosphere.js';
import { auroraOf, auroraField } from '../src/flight/aurora.js';
import { MW1_SEED } from '../src/space/world.js';
import { boltGrow } from '../src/flight/lightning.js';
import { newFlash, flashStep } from '../src/flight/lightning3d.js';
import { gpuAir } from '../src/flight/gpu-air-draw.js';
import { iceGiantAt, keepNextWorld, releaseNextWorlds } from '../src/space/authored.js';
import { ringGeom } from '../src/render/celestial.js';

const data = await loadData();
const S = stageOf(4, data.space), sky0 = skyFor(S.seed, S.scene.sys, data.space);
const mavis = { id: 'mavis', scene: S.scene, sky: S.skyOf ? S.skyOf(sky0) : sky0, b: S.giant, wt: (S.mt0 || 0) };
const gs = systemScene(MW1_SEED, 'mw1:0.0.0.14', data.space, 0);
advance(gs, 0);
const gen = { id: 'gen', scene: gs, sky: skyFor(MW1_SEED, gs.sys, data.space), b: gs.byId.p9, wt: 0 };
// the ice giant beside Mavis 1102 (authored.js ICE_GIANT, docs/ice-giant/): 'ice' as it is; 'icegen' the same world drawn as a plain generated ice giant (no look: before);
// 'icewas' the world it was made from, as generated (a save sitting there keeps it: before, from orbit)
const IA = iceGiantAt(MW1_SEED, data.space);
const iceScene = (mod) => { const sc = systemScene(MW1_SEED, IA.systemId, data.space, 0); advance(sc, 0); if (mod) mod(sc); return { scene: sc, sky: skyFor(MW1_SEED, sc.sys, data.space), wt: 0 }; };
const ice = { id: 'ice', ...iceScene() };
ice.b = ice.scene.byId[IA.bodyId];
const icegen = { id: 'icegen', ...iceScene((sc) => { const b = sc.byId[IA.bodyId]; b.id = `${IA.bodyId}x`; b.b = { ...b.b, id: b.id, look: undefined, authored: undefined, generated: undefined }; sc.byId[b.id] = b; }) };
icegen.b = icegen.scene.byId[`${IA.bodyId}x`];
keepNextWorld(MW1_SEED, IA.systemId);
const icewas = { id: 'icewas', ...iceScene() };
icewas.b = icewas.scene.byId[IA.bodyId];
releaseNextWorlds();
// (the ice giant's layers stand twice as tall as Mavis 1102's (its scale height: atmosphere.js cloudBands' k), so the views in the air are as high in its layers as Mavis's are in its)
for (const G of [ice, icegen]) G.altK = cloudBands(weatherOf(G.b), G.b.g).k;
// (Nyxar's giant, beside Mavis 1102 (authored.js NYXAR_GIANT): ringed and Saturn-like (its ring the generated profile, 1.3 to 2.2 radii), for the rings seen from inside: docs/giant-scale/)
const nyxar = { id: 'nyxar', scene: S.scene, sky: mavis.sky, b: S.scene.bodies.find((x) => x.b && x.b.authored === 'nyxar_giant'), wt: mavis.wt };
if (nyxar.b) nyxar.altK = cloudBands(weatherOf(nyxar.b), nyxar.b.g).k;
const GIANTS = { mavis, gen, ice, icegen, icewas, ...(nyxar.b ? { nyxar } : {}) };

const D2R = Math.PI / 180;
/** The world direction of a place on a giant (lat, lon on its turning face). */
function dirAt(G, lat, lon) {
  const b = G.b, [e1, e2, ax] = b.basis, T0 = rotate(e1, ax, b.spin), T1 = rotate(e2, ax, b.spin);
  return v3.norm(v3.add(v3.add(v3.mul(T0, Math.cos(lat) * Math.cos(lon)), v3.mul(T1, Math.cos(lat) * Math.sin(lon))), v3.mul(ax, Math.sin(lat))));
}
/** A camera alt km over a giant where the star stands mu high (mu null: over its storm), looking pitch rad down, turned yaw from across the star's way (yaw +pi/2: toward the star). */
function camAt(G, o) {
  const G0 = G, b = G.b, Ld = v3.norm(v3.mul(b.c, -1)), ax = b.basis[2], side = v3.norm(v3.cross(ax, Ld));
  let n, faceEq = null;
  if (o.lat != null || o.edge != null) {
    // (docs/giant-scale/: at a latitude (deg) and o.lonOff rad past the star's noon; o.edge: o.edge degrees on the lit side of the rings' shadow's inner edge (its latitude found
    // where the star's way from the point crosses the plane at the ring's inner edge, giant-scale.js ringShadowAt), facing into the shadow)
    const perp = v3.norm(v3.sub(Ld, v3.mul(ax, v3.dot(Ld, ax)))), east = v3.cross(ax, perp), lo = o.lonOff || 0, r0 = b.R * (o.radii || 1) + (o.alt || 0);
    const nAt = (la) => v3.norm(v3.add(v3.mul(v3.add(v3.mul(perp, Math.cos(lo)), v3.mul(east, Math.sin(lo))), Math.cos(la)), v3.mul(ax, Math.sin(la))));
    let la = (o.lat || 0) * D2R;
    if (o.edge != null) {
      const aL = v3.dot(Ld, ax), sg = aL > 0 ? -1 : 1, G = ringGeom(b.b, G0.scene.texSeed);
      const crossR = (l) => { const rel = v3.mul(nAt(l), r0), sd = -v3.dot(rel, ax) / aL; return sd > 0 ? v3.len(v3.add(rel, v3.mul(Ld, sd))) / b.R : 0; };
      let a = 0, c = sg * 40 * D2R;
      const edgeR = o.edgeR ?? G.inner; // (o.edgeR: another radius's line, in the giant's radii: the edge of a gap)
      for (let i = 0; i < 60; i++) { const m = 0.5 * (a + c); if (crossR(m) < edgeR) a = m; else c = m; }
      la = 0.5 * (a + c) - sg * o.edge * D2R;
      faceEq = sg; // (facing into the shadow: toward its pole, along the axis +1 north, -1 south)
    } else faceEq = la >= 0 ? -1 : 1; // (facing the equator)
    n = nAt(la);
  } else if (o.great) {
    // (over the great storm: greatstorm.js, dlat and dlon in its widths)
    const Gt = greatOf(weatherOf(b)), mt = G.scene.mt ?? 0;
    n = dirAt(G, Gt.latitude + (o.dlat || 0) * Gt.width, Gt.longitude + Gt.driftRadS * mt + (o.dlon || 0) * Gt.width);
  } else if (o.polar != null) {
    // (on the night side at latitude o.polar (deg), the north: for the auroras)
    const ax0 = b.basis[2], nd = v3.mul(Ld, -1), perp = v3.norm(v3.sub(nd, v3.mul(ax0, v3.dot(nd, ax0))));
    let la = o.polar * D2R;
    if (o.under) {
      // (o.under degrees short of where the oval is brightest on this meridian: aurora.js auroraField, in the body's own axes)
      const [e1, e2] = b.basis, T0 = rotate(e1, ax0, b.spin), T1 = rotate(e2, ax0, b.spin), A = auroraOf(b);
      let best = 0, bl = la;
      for (let l = 55; l <= 89; l += 0.5) {
        const w = v3.add(v3.mul(perp, Math.cos(l * D2R)), v3.mul(ax0, Math.sin(l * D2R))), e = auroraField(A, [v3.dot(w, T0), v3.dot(w, T1), v3.dot(w, ax0)], 40);
        if (e > best) { best = e; bl = l * D2R; }
      }
      la = bl - o.under * D2R;
    }
    n = v3.norm(v3.add(v3.mul(perp, Math.cos(la)), v3.mul(ax0, Math.sin(la))));
  } else if (o.storm) {
    const W = weatherOf(b), St = W.storm, mt = G.scene.mt ?? 0;
    n = dirAt(G, St.latitude + (o.dlat || 0) * St.width, St.longitude + St.driftRadS * mt + (o.dlon || 0) * St.width);
  } else {
    const mu = o.mu ?? 0.6, sn = Math.sqrt(1 - mu * mu);
    n = v3.norm(v3.add(v3.mul(Ld, mu), v3.mul(side, sn)));
  }
  const toSun = v3.norm(v3.sub(Ld, v3.mul(n, v3.dot(Ld, n)))), toPole = v3.norm(v3.sub(ax, v3.mul(n, v3.dot(ax, n))));
  let fw0 = o.polar != null ? toPole : faceEq != null ? v3.mul(toPole, faceEq) : v3.norm(v3.cross(n, toSun));
  if (o.great && (o.dlat || o.dlon)) {
    // (facing the great storm's middle)
    const Gt = greatOf(weatherOf(b)), cd = dirAt(G, Gt.latitude, Gt.longitude + Gt.driftRadS * (G.scene.mt ?? 0));
    fw0 = v3.norm(v3.sub(cd, v3.mul(n, v3.dot(cd, n))));
  }
  const yaw = o.yaw || 0, fw = v3.norm(v3.add(v3.mul(fw0, Math.cos(yaw)), v3.mul(toSun, Math.sin(yaw))));
  const pitch = o.pitch || 0, f = v3.norm(v3.add(v3.mul(fw, Math.cos(pitch)), v3.mul(n, -Math.sin(pitch)))), r = v3.norm(v3.cross(f, n)), u = v3.cross(r, f);
  return { p: v3.add(b.c, v3.mul(n, b.R * (o.radii || 1) + (o.alt || 0))), f, r, u, n, fw };
}

/** Each view: giant, camera, and what else (bolt: a lightning stroke struck now; vel: the ship's speed, m/s forward). */
const VIEWS = {
  orbit: { radii: 1.55, storm: true, pitch: Math.PI / 2 - 0.001 },
  far: { radii: 3.6, mu: 0.8, pitch: Math.PI / 2 - 0.001 },
  high900: { alt: 900, pitch: 0.75, mu: 0.55 },
  alt600: { alt: 600, pitch: 0.6, mu: 0.55 },
  alt500: { alt: 500, pitch: 0.6, mu: 0.55 },
  alt420: { alt: 420, pitch: 0.55, mu: 0.55 },
  alt250: { alt: 250, pitch: 0.42, mu: 0.55 },
  storm200: { alt: 200, storm: true, dlat: -2.2, pitch: 0.4, yaw: 0 },
  alt80: { alt: 80, pitch: 0.2, mu: 0.45, yaw: 0.5 },
  tops25: { alt: 25, pitch: 0.12, mu: 0.3, yaw: 0.9 },
  inside: { alt: 2, pitch: 0.05, mu: 0.6 },
  gap: { alt: -21, pitch: 0.0, mu: 0.6, yaw: 0.7 },
  deep: { alt: -48, pitch: 0.0, mu: 0.6, yaw: 0.7 },
  dusk: { alt: 45, pitch: 0.08, mu: 0.06, yaw: 1.3 },
  night: { alt: 120, pitch: 0.35, mu: -0.35, yaw: 0 },
  nightstorm: { alt: 90, storm: true, dlat: -1.4, pitch: 0.28 },
  flash: { alt: 6, pitch: 0.02, mu: 0.45, bolt: true },
  speed: { alt: 1, pitch: 0.03, mu: 0.5, yaw: 0.4, vel: 420 },
  // the great storm (greatstorm.js) and the auroras (aurora.js): docs/giant-polish/
  greatorbit: { radii: 1.45, great: true, pitch: Math.PI / 2 - 0.001 },
  great2500: { alt: 2500, great: true, dlat: -0.95, pitch: 0.3 },
  great200: { alt: 200, great: true, dlat: -0.34, pitch: 0.12 },
  greateye: { alt: 12, great: true, pitch: 0.02, yaw: 0.3 },
  greatwall: { alt: 3, great: true, dlat: -0.36, pitch: 0.0, yaw: 1.2 },
  aurorbit: { radii: 1.5, polar: 55, pitch: 1.05 },
  aurlimb: { radii: 1.25, polar: 40, pitch: 0.6 },
  aurin: { alt: 90, polar: 72, under: 0.5, pitch: -0.45 },
  // the air at its true scale (docs/giant-scale/): from the cloud tops to the horizon, up at the rings' arch, the rings' shadow on the decks, down between the decks
  horizon: { alt: 12, lat: 22, lonOff: 0.35, yaw: -1.25, pitch: 0.035 },
  arch: { alt: 14, lat: 25, lonOff: 0.3, pitch: -0.45 },
  archlow: { alt: 14, lat: 35, lonOff: 0.3, pitch: -0.2 },
  rshadow: { alt: 30, edge: 0.03, lonOff: 0.25, pitch: 0.5 },
  rshadowgap: { alt: 30, edge: 0.03, edgeR: 2.149, lonOff: 0.25, pitch: 0.5 }, // (Mavis 1102's ring gap's edge: the dense ring's shadow behind, the gap's light ahead)
  rshadowup: { alt: 14, edge: -0.03, lonOff: 0.25, pitch: -0.4, yaw: Math.PI },
  archhigh: { alt: 30, lat: 25, lonOff: 0.3, pitch: -0.45 }, // (over the high veil: the arch in a clear sky)
  between: { alt: -20, lat: 20, lonOff: 0.3, yaw: 1.2, pitch: 0.2 },
  water: { alt: -47, lat: 20, lonOff: 0.3, yaw: 1.2, pitch: 0.28 },
  // the lightning at night (docs/lightning/: tools/lightning-shots.mjs): between the decks, inside the main deck, over it, at the Sagan Spire's height, down at the water deck
  nbetween: { alt: -20, lat: 20, lonOff: 2.9, yaw: 1.2, pitch: 0.0 },
  nbetweenup: { alt: -20, lat: 20, lonOff: 2.9, yaw: 1.2, pitch: -0.45 },
  ninside: { alt: 2, lat: 20, lonOff: 2.9, yaw: 1.2, pitch: 0.05 },
  ntops: { alt: 25, lat: 20, lonOff: 2.9, yaw: 1.2, pitch: 0.9 },
  nspire: { alt: 18, lat: 20, lonOff: 2.9, yaw: 1.2, pitch: 0.5 },
  nwater: { alt: -47, lat: 20, lonOff: 2.9, yaw: 1.2, pitch: 0.4 },
  // (and looking down from between the decks at the lower decks far below: the ice giant's deep flashes; down at the water deck looking across the gap over it)
  nbelow: { alt: -20, lat: 20, lonOff: 2.9, yaw: 1.2, pitch: 0.42 },
  ngap: { alt: -47, lat: 20, lonOff: 2.9, yaw: 1.2, pitch: 0.12 },
  // sprites and elves over a big flash (docs/lightning/ RESEARCH.md section 6), at night: from high flight and from a low orbit over the storm
  nhigh60: { alt: 60, lat: 20, lonOff: 2.9, yaw: 1.2, pitch: -0.05 },
  nhigh150: { alt: 150, lat: 20, lonOff: 2.9, yaw: 1.2, pitch: 0.05 },
  norbit: { alt: 500, lat: 20, lonOff: 2.9, yaw: 1.2, pitch: 0.42 },
};
const POST = { gpu: true, frame: true, air: true, leftovers: true, airLight: true, fog: false, shafts: true, dof: 0, shadows: true, detail: true, tone: 'filmic' };
const renderers = {};
const cv = Object.assign(document.createElement('canvas'), { width: W0, height: H0 });
document.body.appendChild(cv);
const cvRun = Object.assign(document.createElement('canvas'), { width: W0, height: H0 }); // (run's: frame pacing on a canvas the card draws into, as in the game)

/**
 * A 3D flash (lightning3d.js) put in front of the camera for a picture: fo { kind, dist (km, level), seed, age (s after its first stroke lands; negative: before, in its leader),
 * tle (its sprites and elves: 'sprite', 'elf', 'both', 'none'; tle3d.js) }.
 * Returns the clock to draw it at (every frame of the shot drawn at that one moment), the renderer's own strikes held off.
 */
function flashAt(r, cam, G, fo) {
  const E = r.eyeInGiant(G.b, cam), born = 100;
  r.bolts = []; r.thunder = [];
  const q = { ...newFlash({ seed: fo.seed ?? 7, kind: fo.kind || 'down', OB: E.OB, R: E.R, B: E.B, dist: fo.dist ?? 8, toward: E.f, Ld: E.Ld, tle: fo.tle ?? null }), doneAt: null };
  r.bolts.push(q);
  let t = born;
  while (q.strikeAt == null && t < born + 5) { flashStep(q, t); t += 1 / 240; }
  const at = q.strikeAt + (fo.age ?? 0.004);
  q.over = false;
  return at;
}
function strike(r, t, giant) {
  r.thunder = [];
  for (let tick = 3000; tick < 3300; tick++) {
    r.bolts = [];
    r.spawnBolt(tick, giant.seed, t);
    const q = r.bolts[0];
    if (q && q.st && q.st.w === 32) { boltGrow(q.st, 5000); q.st.done = true; q.doneAt = t - 0.03; q.snd.distKm = 3; return; }
  }
}

/** One view of one giant ('mavis:alt500'), after `warm` frames; o.post: settings over POST. Returns { url (320 x 180), ms (median of the frames timed), air, syncs, readbacks, renderer }. */
async function shot(name, o = {}) {
  const [gid, view] = name.split(':'), G = GIANTS[gid];
  let V = (gid === 'gen' || gid === 'icewas') && view === 'orbit' ? { radii: 1.55, mu: 0.75, pitch: Math.PI / 2 - 0.001 } : VIEWS[view];
  if (G.altK && V.alt != null && Math.abs(V.alt) < 300) V = { ...V, alt: V.alt * G.altK }; // (the generated giant's storm is on its night side: seen from the day)
  if (V.great && !greatOf(weatherOf(G.b))) return { skip: `${gid} has no great storm` }; // (the ice giant: its storm views skipped, not crashed)
  const decision = gpuDecide('gpu', location.search);
  if (decision.path !== 'gpu') return { error: decision.reason };
  const r = renderers[gid] || (renderers[gid] = new GraphicsRenderer());
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const post = { ...POST, ...o.post }, times = [];
  // (a view of the great storm by day: the world turned for the shot so its storm is in the afternoon light, then turned back)
  const spin0 = G.b.spin;
  if (V.great && V.day !== false) {
    const [e1, e2] = G.b.basis, Ld = v3.norm(v3.mul(G.b.c, -1)), Gt = greatOf(weatherOf(G.b));
    G.b.spin = Math.atan2(v3.dot(Ld, e2), v3.dot(Ld, e1)) - (Gt.longitude + Gt.driftRadS * (G.scene.mt ?? 0)) - 0.55;
  }
  const cam = camAt(G, V), t = 40;
  const frames = (o.warm ?? 2) + (o.reps ?? 3);
  const fo = o.flash || (V.bolt ? { kind: 'down', dist: 25 } : null), ft = fo ? flashAt(r, cam, G, fo) : null;
  for (let i = 0; i < frames; i++) {
    const tt = ft ?? t + i / 60, vel = V.vel ? v3.mul(cam.f, V.vel / 1000) : [0, 0, 0];
    if (ft != null) r.boltTick = Math.floor(tt * 8); // (the flash put there alone: the storm's own strikes held off for the picture)
    else if (V.bolt) strike(r, tt, G.b); else r.bolts = [];
    const t0 = performance.now();
    r.render(ctx, { scene: G.scene, sky: G.sky, cam, t: tt, wt: G.wt + tt * 40, craft: null, models: [], lamps: [], spots: [], rocks: [], beams: [], cockpit: null, orbits: false, halos: false, figures: false, rounds: [], impacts: [], booms: [], vel, post }, 1);
    ctx.getImageData(0, 0, 1, 1); // (waits for the card: the time is the whole frame's)
    if (i >= (o.warm ?? 2)) times.push(performance.now() - t0);
    await new Promise((ok) => setTimeout(ok, 0));
  }
  G.b.spin = spin0;
  times.sort((a, b) => a - b);
  const f = r.stats.gpuFrame;
  return { url: cv.toDataURL('image/png'), ms: times[times.length >> 1], air: r.stats.gpuAir, airRings: r.leftovers ? r.leftovers.airRings || 0 : null, syncs: f ? f.syncs : null, readbacks: f ? f.readbacks : null, renderer: decision.probe && decision.probe.renderer };
}
/**
 * A descent in steps down one way (no pop from the ball to the volume, and the map kept as you go): from alt0 to alt1 km in `step` km, the view fixed. Each frame's mean change from
 * the last (levels of 255); returns { rows: [{ alt, diff }], strips (the map's, drawn a frame at a time), urls (every `every`th frame) }.
 */
async function descent(gid, { alt0 = 640, alt1 = 340, step = 5, every = 10, mu = 0.55, pitch = 0.6 } = {}) {
  const G = GIANTS[gid], r = renderers[gid] || (renderers[gid] = new GraphicsRenderer()), ctx = cv.getContext('2d', { willReadFrequently: true });
  gpuDecide('gpu', location.search);
  const rows = [], urls = [];
  let last = null, i = 0;
  for (let alt = alt0; alt >= alt1 - 1e-9; alt -= step, i++) {
    const cam = camAt(G, { alt, mu, pitch }), t = 40 + i / 60;
    r.render(ctx, { scene: G.scene, sky: G.sky, cam, t, wt: G.wt + 40 * 40, craft: null, models: [], lamps: [], spots: [], rocks: [], beams: [], cockpit: null, orbits: false, halos: false, figures: false, rounds: [], impacts: [], booms: [], vel: [0, 0, 0], post: { ...POST } }, 1);
    const d = ctx.getImageData(0, 0, W0, H0).data;
    if (last) { let s = 0; for (let k = 0; k < d.length; k += 4) s += (Math.abs(d[k] - last[k]) + Math.abs(d[k + 1] - last[k + 1]) + Math.abs(d[k + 2] - last[k + 2])) / 3; rows.push({ alt, diff: s / (W0 * H0) }); }
    last = d;
    if (i % every === 0) urls.push({ alt, url: cv.toDataURL('image/png') });
    await new Promise((ok) => setTimeout(ok, 0));
  }
  const GA = gpuAir();
  return { rows, urls, strips: GA && GA.map ? GA.map.strips : 0 };
}
/**
 * Frames in a row of one view with the clock running (1/60 s a frame), for frame pacing (tools/giant-perf.mjs): o { frames, warm, flash { kind, dist, seed, tle } (a 3D flash
 * born at the first timed frame and grown by the renderer itself, frame by frame, as in flight; the storm's own strikes held off), storm (true: the storm's own strikes left on),
 * hook { begin(i), end(i) } (round each frame's render, for the tool's timers), shotAt (the frame whose picture is returned; default the last) }.
 * Returns { ms: [frame ms: render + the wait for the card], js: [render's own ms], url, readbacks, syncs }.
 */
async function run(name, o = {}) {
  const [gid, view] = name.split(':'), G = GIANTS[gid];
  let V = (gid === 'gen' || gid === 'icewas') && view === 'orbit' ? { radii: 1.55, mu: 0.75, pitch: Math.PI / 2 - 0.001 } : VIEWS[view];
  if (G.altK && V.alt != null && Math.abs(V.alt) < 300) V = { ...V, alt: V.alt * G.altK };
  if (V.great && !greatOf(weatherOf(G.b))) return { skip: `${gid} has no great storm` };
  const decision = gpuDecide('gpu', location.search);
  if (decision.path !== 'gpu') return { error: decision.reason };
  const r = renderers[gid] || (renderers[gid] = new GraphicsRenderer());
  const ctx = cvRun.getContext('2d'); // (a card-backed canvas, as the game's own (card-picture.js): the shots' canvas reads back every pixel it is given)
  const post = { ...POST, ...o.post }, cam = camAt(G, V), warm = o.warm ?? 4, n = o.frames ?? 40, ms = [], js = [];
  const t0 = 40 + (o.t0 || 0), shotAt = o.shotAt ?? n - 1;
  let url = null;
  r.bolts = []; r.thunder = [];
  for (let i = -warm; i < n; i++) {
    const tt = t0 + i / 60, vel = V.vel ? v3.mul(cam.f, V.vel / 1000) : [0, 0, 0];
    if (o.flash && i === 0) { const E = r.eyeInGiant(G.b, cam); r.bolts = [{ ...newFlash({ seed: o.flash.seed ?? 7, kind: o.flash.kind || 'down', OB: E.OB, R: E.R, B: E.B, dist: o.flash.dist ?? 8, toward: E.f, Ld: E.Ld, tle: o.flash.tle ?? null }), doneAt: null }]; }
    if (!o.storm) { const k = Math.floor(tt * 8); r.boltTick = r.deepTick = r.superTick = r.bgTick = r.spiderTick = k; if (!o.flash || i < 0) r.bolts = []; }
    if (i >= 0 && o.hook) o.hook.begin(i);
    const a = performance.now();
    r.render(ctx, { scene: G.scene, sky: G.sky, cam, t: tt, wt: G.wt + tt * 40, craft: null, models: [], lamps: [], spots: [], rocks: [], beams: [], cockpit: null, orbits: false, halos: false, figures: false, rounds: [], impacts: [], booms: [], vel, post }, 1);
    const b = performance.now();
    if (i >= 0 && o.hook) o.hook.end(i); // (the tool's timers end with render: the wait below is the card's, not the frame's processor work)
    ctx.getImageData(0, 0, 1, 1); // (waits for the card: the frame's whole time)
    const c = performance.now();
    if (i >= 0) { ms.push(c - a); js.push(b - a); }
    if (i === shotAt) url = cvRun.toDataURL('image/png');
    await new Promise((ok) => setTimeout(ok, 0));
  }
  const f = r.stats.gpuFrame;
  return { ms, js, url, air: r.stats.gpuAir, syncs: f ? f.syncs : null, readbacks: f ? f.readbacks : null, renderer: decision.probe && decision.probe.renderer };
}
/**
 * A gravity-cruise approach (tools/ripple-sweep.mjs, the owner's ripples, 2026-12-30): body id (a giant's key, or any body of Mavis 1102's system by id: p2 rocky, p1 the water
 * world, pw Tamsin), the camera alt0 to alt1 km in n frames spaced evenly in log distance (and back up when o.back), the clock held (t fixed: only the motion changes), the view
 * fixed (o.cam: camAt's mu, yaw...; o.limb: the nose that far past the horizon's dip). For each frame:
 *   d1  its mean change from the last (levels of 255, over the picture)
 *   res what the motion does not explain: each pixel's ray met on the ball, that point found in the last frame (its camera) and its color there read (bilinear), the mean
 *       difference over the ball's pixels (levels of 255): a pattern fixed on the world gives ~0 however the view moves; one that swims, slides, pops or shimmers with the
 *       distance does not. (Away from the limb: the ball's pixels within 3 of its edge, and the air's halo, are left out. o.shellKm: the points met that far over the
 *       ball, for the cloud tops close in, where the ball's own level would be parallax.)
 * Every `every`th frame's picture and its residual image (x8) come back as urls.
 */
async function sweep(key, o = {}) {
  const G = GIANTS[key] || (GIANTS[key] = { id: key, scene: mavis.scene, sky: mavis.sky, b: mavis.scene.byId[key], wt: mavis.wt });
  if (!G.b) return { error: `no body ${key}` };
  gpuDecide('gpu', location.search);
  const r = renderers[`sweep:${key}`] || (renderers[`sweep:${key}`] = new GraphicsRenderer()), ctx = cv.getContext('2d', { willReadFrequently: true });
  const n = o.n ?? 120, a0 = o.alt0 ?? 200000, a1 = o.alt1 ?? 40, every = o.every ?? 10, t = o.t ?? 40, R = G.b.R, C = G.b.c, RS = R + (o.shellKm || 0);
  const alts = [];
  for (let i = 0; i < n; i++) alts.push(a0 * Math.pow(a1 / a0, i / (n - 1)));
  if (o.back) for (let i = n - 2; i >= 0; i--) alts.push(alts[i]);
  const rows = [], urls = [];
  let prev = null, pcam = null;
  for (let i = 0; i < alts.length; i++) {
    // (o.limb: the nose o.limb rad past the horizon's dip, so the disc far off and the clouds close by both fill the view, as an approach flown in looks)
    const cam = camAt(G, { ...o.cam, alt: alts[i], ...(o.limb != null ? { pitch: Math.min(Math.PI / 2 - 0.001, Math.acos(R / (R + alts[i])) + o.limb) } : {}) });
    r.render(ctx, { scene: G.scene, sky: G.sky, cam, t, wt: G.wt + t * 40, craft: null, models: [], lamps: [], spots: [], rocks: [], beams: [], cockpit: null, orbits: false, halos: false, figures: false, rounds: [], impacts: [], booms: [], vel: [0, 0, 0], post: { ...POST, ...o.post } }, 1);
    const d = ctx.getImageData(0, 0, W0, H0).data, F = r.R.focal;
    const keep = i % every === 0 || i === alts.length - 1;
    if (prev) {
      const img = keep ? ctx.createImageData(W0, H0) : null, oc = v3.sub(cam.p, C), ocp = v3.sub(pcam.p, C);
      let d1 = 0, res = 0, cnt = 0;
      if (img) for (let k = 3; k < img.data.length; k += 4) img.data[k] = 255;
      const hitAt = (x, y, cm, o2) => {
        const dx = (x + 0.5 - W0 / 2) / F, dy = -(y + 0.5 - H0 / 2) / F, D = v3.add(cm.f, v3.add(v3.mul(cm.r, dx), v3.mul(cm.u, dy)));
        const a = v3.dot(D, D), b = v3.dot(o2, D), c = v3.dot(o2, o2) - RS * RS, disc = b * b - a * c;
        if (disc <= 0) return null;
        const tt = (-b - Math.sqrt(disc)) / a;
        return tt > 0 ? { X: v3.add(o2, v3.mul(D, tt)) } : null;
      };
      for (let y = 0; y < H0; y++) for (let x = 0; x < W0; x++) {
        const k = (y * W0 + x) * 4;
        d1 += (Math.abs(d[k] - prev[k]) + Math.abs(d[k + 1] - prev[k + 1]) + Math.abs(d[k + 2] - prev[k + 2])) / 3;
        const h = hitAt(x, y, cam, oc);
        if (!h || !hitAt(x - 3, y, cam, oc) || !hitAt(x + 3, y, cam, oc) || !hitAt(x, y - 3, cam, oc) || !hitAt(x, y + 3, cam, oc)) continue;
        // (the point in the last frame: its camera's ray to it, back to pixels)
        const v = v3.sub(h.X, ocp), zf = v3.dot(v, pcam.f);
        if (zf <= 0) continue;
        const px = (v3.dot(v, pcam.r) / zf) * F + W0 / 2 - 0.5, py = -(v3.dot(v, pcam.u) / zf) * F + H0 / 2 - 0.5;
        if (px < 0 || py < 0 || px > W0 - 1.001 || py > H0 - 1.001) continue;
        const ix = px | 0, iy = py | 0, fx = px - ix, fy = py - iy, q = (iy * W0 + ix) * 4;
        let e = 0;
        for (let c = 0; c < 3; c++) {
          const s0 = prev[q + c] * (1 - fx) + prev[q + 4 + c] * fx, s1 = prev[q + W0 * 4 + c] * (1 - fx) + prev[q + W0 * 4 + 4 + c] * fx;
          e += Math.abs(d[k + c] - (s0 * (1 - fy) + s1 * fy));
        }
        res += e / 3; cnt++;
        if (img) { const vv = Math.min(255, (e / 3) * 8); img.data[k] = img.data[k + 1] = img.data[k + 2] = vv; img.data[k + 3] = 255; }
      }
      rows.push({ i, alt: +alts[i].toPrecision(5), d1: d1 / (W0 * H0), res: cnt ? res / cnt : 0, ball: cnt / (W0 * H0) });
      if (img) { const c2 = Object.assign(document.createElement('canvas'), { width: W0, height: H0 }); c2.getContext('2d').putImageData(img, 0, 0); urls.push({ i, alt: +alts[i].toPrecision(5), url: cv.toDataURL('image/png'), s2url: c2.toDataURL('image/png') }); }
    } else if (keep) urls.push({ i, alt: +alts[i].toPrecision(5), url: cv.toDataURL('image/png') });
    prev = d; pcam = cam;
    await new Promise((ok) => setTimeout(ok, 0));
  }
  return { rows, urls, body: { id: G.b.id, name: G.b.name, R } };
}
window.giantShots = { renderers, GIANTS, descent, sweep, camAt, SHOTS: Object.keys(GIANTS).flatMap((g) => Object.keys(VIEWS).map((v) => `${g}:${v}`)), shot, run };
window.giantShotsReady = true;
