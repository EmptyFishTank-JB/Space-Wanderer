// The benchmark's scenes (dev/benchmark.html): each case of dev/benchmark-cases.js built from the game's own code and data
// (the Milky Way seed), the camera setups of dev/gpu-parity.html (flight), dev/galmap-cases.js and dev/galmap-shot.js (the
// map) and the menu's own MenuBackdrop. build(id) does the heavy setup once; start({ gpu, scale, canvas }) makes a run of it
// on the processor or the card, whose frame(i) draws frame i (the camera drifting a little each frame, as a flown one does,
// so nothing a still view would cache is timed) and whose stats() gives that frame's breakdown.
import { loadData } from '../src/load.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { systemScene, advance, v3, rotate } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';
import { skyFor } from '../src/render/sky.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { holeGas } from '../src/flight/accretion.js';
import { FOCAL } from '../src/render/celestial.js';
import { MenuBackdrop } from '../src/flight/menuscene.js';
import { MenuRenderer } from '../src/flight/menurender.js';
import { MENU_SCENES } from '../src/flight/menustages.js';
import { mavisAt } from '../src/space/authored.js';
import { coastFrame } from '../src/flight/coast.js';
import { bubbleStats, geoStats, STAR_BUDGET_GPU } from '../src/flight/panels.js';
import { STAR_BUDGET_CPU } from '../src/flight/galview.js';
import { SHOTS, GEO_SHOTS } from './galmap-cases.js';
import { MODEL_CASES } from './benchmark-cases.js';
import { modelShots } from './gpu-models-shots.js';
import { galmapShooter } from './galmap-shot.js';

const D2R = Math.PI / 180;
/** The frame options the flight's own settings give (fog off, no depth of field: dev/gpu-parity.html's POST). */
const POST = { fog: false, shafts: false, dof: 0, shadows: true, detail: true };
const FEED = 'mw1:-1.-1.-1.32'; // a hole with a companion star (dev/blackhole.html's default): fed, the 'feeding' style
const SGRA = 'real:sagittarius-a';

let dataP = null;
const dataOnce = () => dataP || (dataP = loadData());

/** A camera turned in place: yaw about its up, pitch about its right (rad). */
function turned(cam, yaw, pitch = 0) {
  const f = rotate(cam.f, cam.u, yaw), r = rotate(cam.r, cam.u, yaw), f2 = rotate(f, r, pitch), u2 = rotate(cam.u, r, pitch);
  return { p: cam.p, f: f2, r, u: u2 };
}
/** The slow turn each flown frame gets: a sway of about a degree each way, so the view is never the one before. */
const sway = (i) => ({ yaw: 0.02 * Math.sin(i / 14), pitch: 0.008 * Math.sin(i / 23) });

// ───────── flight cases ─────────
function solScene(data) {
  const sol = getSystem(MW1_SEED, 'real:sol', data.space);
  const scene = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt);
  advance(scene, sol.startMt);
  return { scene, sky: skyFor(MW1_SEED, scene.sys, data.space) };
}
/** k radii from a world, phase degrees round from its sunward side, looking past its middle (gpu-parity.html far()). */
function far(B, id, k, phase, nudge = 0.15, lift = 0) {
  const b = B[id], Ld = v3.norm(v3.mul(b.c, -1)), side = v3.norm(v3.cross(Ld, [0, 0, 1]));
  const dir = v3.norm(v3.add(v3.add(v3.mul(Ld, Math.cos(phase * D2R)), v3.mul(side, Math.sin(phase * D2R))), v3.mul([0, 0, 1], lift)));
  const p = v3.add(b.c, v3.mul(dir, b.R * k)), fr = ortho(v3.mul(dir, -1), [0, 0, 1]);
  return { p, ...ortho(v3.norm(v3.add(fr.f, v3.mul(fr.r, -nudge))), [0, 0, 1]) };
}
/** A black hole's view (gpu-parity.html holeShot): system id, the lens L px wide, the eye el degrees over the disk, the hole at `at` on the picture. */
function holeView(data, { id, L, el, at = [160, 90], t = 12.5 }) {
  const sc = systemScene(MW1_SEED, id, data.space, 0);
  sc.wlead = 0; sc.stations = []; sc.station = null; sc.bases = [];
  const star = sc.star;
  sc.bodies = [star]; sc.byId = { star };
  const G = holeGas(star, sc), n = G ? G.n : [0, 0, 1], a = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], p1 = v3.norm(v3.cross(n, a)), e = el * D2R;
  const c = v3.add(v3.mul(p1, Math.cos(e)), v3.mul(n, Math.sin(e))), f = v3.mul(c, -1), r = v3.norm(v3.cross(f, n)), u = v3.cross(r, f);
  const dist = (2.95 * (star.b.mass || 10) * 3000) / Math.tan(L / FOCAL), base = { p: v3.add(star.c, v3.mul(c, dist)), f, r, u };
  const ax = (at[0] - W0 / 2) / FOCAL, ay = -(at[1] - H0 / 2) / FOCAL, ff = v3.norm(v3.add(v3.add(f, v3.mul(r, -ax)), v3.mul(u, -ay))), rr = v3.norm(v3.cross(ff, u));
  return { scene: sc, sky: skyFor(MW1_SEED, sc.sys, data.space), cam: { p: base.p, f: ff, r: rr, u: v3.cross(rr, ff) }, t, hole: !!G };
}
async function flightCase(id) {
  const data = await dataOnce();
  let shot;
  if (id === 'rocky-third') {
    // Mars, its disc a third of the picture's width across (53 px a radius): k radii off, from its sunward side, the star in the same view
    const S = solScene(data), k = FOCAL / ((W0 / 3) / 2);
    shot = { ...S, cam: far(S.scene.byId, 'mars', k, 55), t: 12.5 };
  } else if (id === 'gas-giant') {
    const S = solScene(data);
    shot = { ...S, cam: far(S.scene.byId, 'jupiter', 2.0, 50), t: 12.5 };
  } else if (id === 'water-orbit') {
    // Earth 1.9 radii off, from its sunward side's quarter: its seas and glint, the cloud sheet over them, the air's rim, a good share of the view
    const S = solScene(data);
    shot = { ...S, cam: far(S.scene.byId, 'earth', 1.9, 65), t: 12.5 };
  } else if (id === 'storm-afar') {
    // Damian 1020 (a moon of Mavis 1102 with its own seas) 2.2 radii straight over Blackwater's storm: the cumulus, the storm's cloud standing up
    const at = mavisAt(MW1_SEED, data.space), sc = systemScene(MW1_SEED, at.systemId, data.space, 0);
    sc.wlead = 0; advance(sc, 0);
    const b = sc.bodies.find((x) => x.b && x.b.authored === 'damian'), n = coastFrame(b).n0, T0 = rotate(b.basis[0], b.basis[2], b.spin), T1 = rotate(b.basis[1], b.basis[2], b.spin), ax = b.basis[2];
    const d = v3.norm(v3.add(v3.add(v3.mul(T0, n[0]), v3.mul(T1, n[1])), v3.mul(ax, n[2])));
    shot = { scene: sc, sky: skyFor(MW1_SEED, sc.sys, data.space), cam: { p: v3.add(b.c, v3.mul(d, b.R * 2.2)), ...ortho(v3.mul(d, -1), ax) }, t: 12.5 };
  } else if (id === 'ringed') {
    // Saturn with its rings an ellipse across the view (ball and rings both on the card: one pass, gpu-rings.js), the eye on the sun's side of the
    // ring plane: at the scene's start the sun stands 8.6 degrees south of it, so the camera is lowered (lift -1.0 puts it about 30 degrees south) to see the
    // lit face, the planet's shadow across the rings behind it and the rings' shadow on the ball. (From the north, as this case once was, the eye saw
    // the unlit face: dense rings dark, only the shadowed arc and the thin C ring and Cassini Division showing: a physically right picture that reads wrong.)
    const S = solScene(data);
    shot = { ...S, cam: far(S.scene.byId, 'saturn', 3.6, 60, -0.1, -0.8), t: 12.5 };
  } else if (id === 'feed-close') shot = holeView(data, { id: FEED, L: 60, el: 20, t: 20.3 });
  else if (id === 'feed-medium') shot = holeView(data, { id: FEED, L: 24, el: 25, at: [252, 128], t: 8.1 }); // (the hole off to the side, the companion's stream in view)
  else if (id === 'sgra') shot = holeView(data, { id: SGRA, L: 60, el: 25, t: 9.5 });
  else throw new Error(`no flight case ${id}`);
  // (the frame's options as the game would hand them, camera swaying as a flown one does: without post, which the caller adds: the whole-frame parity page, dev/gpu-frame-parity.js, uses it)
  const opts = (i) => { const w = sway(i); return { scene: shot.scene, sky: shot.sky, cam: turned(shot.cam, w.yaw, w.pitch), t: shot.t + i / 30, orbits: false }; };
  return {
    describe: { hole: !!shot.hole },
    opts,
    start({ gpu, scale, canvas }) {
      canvas.width = Math.round(W0 * scale); canvas.height = Math.round(H0 * scale);
      const r = new GraphicsRenderer(), ctx = canvas.getContext('2d');
      return {
        frame(i) {
          r.stats.gas = null; r.stats.gpuWorlds = null; r.stats.gpuHole = null;
          // (the one GPU frame with the card, as the game flies it: the frame's trips are the report's rb, up, dc)
          r.render(ctx, { ...opts(i), post: { ...POST, gpu, frame: gpu } }, scale);
          r.stats.gpuFrameLast = r.stats.gpuFrame;
        },
        // (a gas giant's pass on the card is the worlds' own number in the report: gw)
        // (readbacks: the frame's trips back to the processor, from the GPU frame's own counts (stage 5): 0 where the frame ended on the card)
        stats: () => ({ gas: r.stats.gas, gpuWorlds: r.stats.gpuWorlds ?? r.stats.gpuGiant ?? r.stats.gpuOcean, gpuHole: r.stats.gpuHole, ...(r.stats.gpuFrameLast ? { readbacks: r.stats.gpuFrameLast.readbacks } : {}) }),
        onCard: () => r.stats.gpuWorlds != null || r.stats.gpuHole != null || r.stats.gpuGiant != null || r.stats.gpuOcean != null,
      };
    },
  };
}

// ───────── menu scenes ─────────
async function menuCase(n) {
  const data = await dataOnce();
  const bd = new MenuBackdrop(data.space, { search: `?menuscene=${n}`, announce: false });
  if (bd.pick.index !== n - 1) throw new Error(`menu scene ${n} not picked (got ${bd.pick.index + 1})`);
  const fps = bd.stage.fps || 12;
  return {
    describe: { scene: MENU_SCENES[n - 1].id },
    start({ gpu, scale, canvas }) {
      canvas.width = Math.round(W0 * scale); canvas.height = Math.round(H0 * scale);
      // the backdrop's own render (the lamps, the stage's updates and all), its renderer told this scale (the menu itself draws at 1x)
      const r = new MenuRenderer(), ctx = canvas.getContext('2d');
      bd.R = r; bd.cache = null; bd.at = -1;
      const orig = r.render.bind(r);
      r.render = (c, o, s) => orig(c, o, scale);
      return {
        frame(i) {
          r.stats.gas = null; r.stats.gpuWorlds = null; r.stats.gpuHole = null;
          bd.render(5 + i / fps, gpu);
          ctx.drawImage(bd.cache, 0, 0, canvas.width, canvas.height);
        },
        stats: () => ({ gas: r.stats.gas, gpuWorlds: r.stats.gpuWorlds ?? r.stats.gpuOcean, gpuHole: r.stats.gpuHole }),
        onCard: () => r.stats.gpuWorlds != null || r.stats.gpuHole != null || r.stats.gpuOcean != null,
      };
    },
  };
}

// ───────── the galaxy map ─────────
const named = (list, name) => (list.find((s) => s.name === name) || { o: null }).o;
const hazeOf = (id) => id.endsWith('-haze'); // (map-sol-haze: the same view as map-sol with the territory as haze)
function mapOptions(id) {
  id = id.replace(/-haze$/, '');
  if (id === 'map-sol') return { ...named(SHOTS, 'real-sol'), dist: 90 }; // (the dense Sol view, zoomed out)
  if (id === 'map-thal') return { ...named(SHOTS, 'real-thal-a') };
  if (id === 'map-route') return { ...named(GEO_SHOTS, 'route-lanes') };
  throw new Error(`no map case ${id}`);
}
async function mapCase(id) {
  const base = mapOptions(id), haze = hazeOf(id);
  if (!base || !base.focus) throw new Error(`the map case ${id} is missing from dev/galmap-cases.js`);
  await dataOnce();
  return {
    describe: { bubbles: !haze, haze },
    start({ gpu, scale, canvas }) {
      canvas.width = Math.round(W0 * scale); canvas.height = Math.round(H0 * scale);
      const ctx = canvas.getContext('2d');
      ctx.setTransform(scale, 0, 0, scale, 0, 0); // (the map is drawn in the 320x180 picture's units, scaled up as the UI layer is)
      const shot = galmapShooter(ctx);
      let last = null;
      return {
        // (the shot's own time for drawGalaxy: the stars' records and the field's choosing are the pilot's, not the map's; the camera orbits so no picture is reused)
        frame(i) {
          // (the card gets the card's star budget, as the game gives it; the processor its own)
          last = shot({ ...base, budget: gpu ? STAR_BUDGET_GPU : STAR_BUDGET_CPU, fieldKey: `bench:${id}:${gpu ? 'gpu' : 'cpu'}`, yaw: (base.yaw ?? -1.2) + 0.012 * i, t: 2 + i / 30, gpu: !!gpu, territory: haze ? 'haze' : 'bubbles', finish: true, fillSync: false, frames: 1 });
          return { ms: last.ms };
        },
        stats: () => ({ [haze ? 'haze' : 'bubbles']: last && last.drawn.ms, geometry: last && last.geo.gpu ? last.geo.ms : null }), // (the geometry's own figure is the card's passes: the processor's is inside the frame's)
        onCard: () => !!(last && (last.drawn.gpu || last.geo.gpu)),
      };
    },
  };
}

// ───────── the models on the card (stage 4a) ─────────
/** A models case (dev/benchmark-cases.js MODEL_CASES): the shot of dev/gpu-models-shots.js, the camera swaying a little each frame; the stats say the card's pass in ms and the frame's readbacks and uploads (models + worlds + hole). */
async function modelsCase(id) {
  const data = await dataOnce(), shots = await modelShots(data), c = MODEL_CASES.find((x) => x.id === id), shot = shots.find((x) => x.name === c.shot);
  if (!shot) throw new Error(`no models shot ${c.shot}`);
  return {
    describe: { models: true },
    start({ gpu, scale, canvas }) {
      canvas.width = Math.round(W0 * scale); canvas.height = Math.round(H0 * scale);
      const r = new GraphicsRenderer(), ctx = canvas.getContext('2d');
      const trips = () => {
        const sc = r.stats.gpuScene && r.stats.gpuScene.ok ? r.stats.gpuScene : null;
        return { readbacks: (sc ? sc.readbacks : 0) + (r.stats.gpuWorlds != null ? 1 : 0) + (r.stats.gpuHole != null ? 1 : 0), uploads: sc ? sc.uploads : 0 };
      };
      return {
        frame(i) {
          r.stats.gpuWorlds = null; r.stats.gpuHole = null; r.stats.gpuModels = null; r.stats.gpuScene = null;
          r.render(ctx, { ...shot.opts(shot.t + i / 30), post: { ...POST, ...shot.post, gpu, frame: gpu } }, scale);
        },
        // (in the GPU frame the readbacks are its own count: 0 where it ended on the card)
        stats: () => ({ gpuModels: r.stats.gpuModels, gpuWorlds: r.stats.gpuWorlds, ...trips(), ...(r.stats.gpuFrame ? { readbacks: r.stats.gpuFrame.readbacks, uploads: r.stats.gpuFrame.uploads } : {}) }),
        onCard: () => !!(r.stats.gpuScene && r.stats.gpuScene.ok),
      };
    },
  };
}

/** The case id's scene, built (the heavy setup, once). Throws where it can't be (the runner logs it and goes on). */
export async function build(id) {
  if (MODEL_CASES.some((c) => c.id === id)) return modelsCase(id);
  if (id.startsWith('menu-')) return menuCase(Number(id.slice(5)));
  if (id.startsWith('map-')) return mapCase(id);
  return flightCase(id);
}
export { bubbleStats, geoStats };
