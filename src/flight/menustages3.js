// The main menu's last four backdrops (menustages.js lists them all and stages the first five; menustages2.js has the next
// twelve): a pulsar's lighthouse beams (scene 6, where the old painted Sagittarius A* was), a storm over a ridge on a moon of Mavis
// 1102, an outpost deep inside a nebula, and a dogfight seen from beside a wreck. Staged as the others are (a stage { id, seed, scene,
// st, base or camAt(t), drift, fps, models(t, cam), rocks, ... }, drawn by menuscene.js through menurender.js), each in the game's
// own worlds, ships, stations, rover, lightning (lightning.js), nebula clouds and fire (render.js beams and boom). Liberties with
// scale are said where they are taken.
import { systemScene, v3, STATION, rotate, relief, atLatLon, fromBody } from './world3d.js';
import { MW1_SEED } from '../space/world.js';
import { hash } from '../render/gfx.js';
import { CLASSES } from './traffic.js';
import { aimed, rayAt, solScene, ortho } from './menustages.js';
import { pulsarDir } from './menurender.js';
import { mavisAt } from '../space/authored.js';
import { growBolt, boltPhase } from './lightning.js';

const D2R = Math.PI / 180, TAU = Math.PI * 2;
const cls = (id) => CLASSES.find((c) => c.id === id);
/** A model's frame (the models' right is up × forward: the camera's, ortho's, is the other way). */
const mframe = (f, u) => ortho(f, u); // (a hull's frame, right-handed like the flight's camera: starboard on the right; the mirror fix)
/** A ship model at p facing f with up u, drawn as an npc of a class. */
const npc = (id, c, p, f, u, extra = {}) => ({ id, mesh: 'npc', cls: cls(c), p, ...mframe(f, u), thrust: 0.2, ...extra });
/** A station of our own at c (km), its axis (unit) and turn (rad). */
const station = (type, c, axis, host, spin = 0.4) => ({ id: 'stn:menu', name: '', type, host, off: [0, 0, 0], c, axis: v3.norm(axis), spin, rate: STATION.spin });
const only = (scene, ...sts) => { scene.stations = sts; scene.station = sts[0] || null; scene.bases = []; };
/** A frame of directions in a camera's terms, as a world vector: x right, y forward, z up. */
const camDir = (b, q) => v3.norm(v3.add(v3.add(v3.mul(b.r, q[0]), v3.mul(b.f, q[1])), v3.mul(b.u, q[2])));
const at3 = (b, q) => v3.add(v3.add(v3.mul(b.r, q[0]), v3.mul(b.f, q[1])), v3.mul(b.u, q[2]));

// ───────── 6: a pulsar ─────────
/**
 * A neutron star spinning fast (the flight's own neutron star, render.js exotic: a tiny intensely bright blue-white point), drawn
 * by menurender.js pulsar: a white pixel in a layered glow (core, halo, a faint wide bloom, faint diffraction spikes), no disc.
 * Two lighthouse beams from its magnetic poles sweep round a spin axis the magnetic axis leans from, here a turn in 12 s so that
 * the eye can follow them (a real pulsar turns many times a second). Each beam is a soft cone, not a line: a hot core in a
 * Gaussian falloff across, widening and fading along its length, faint in empty space and much brighter where it crosses gas.
 * Ten wisps of nebula sit on the beams' cone (their lit color blue-white, their own faint violet), each brightest as a beam
 * sweeps over it and glowing a moment after. The axis leans toward us enough that each turn a beam swings within some 20 degrees
 * of the line of sight: the star flares then (bloom and spikes grow, a streak and a veil of light cross the frame). The spin axis
 * has a wind nebula of its own, in synchrotron blue-white to violet, apart from the beams: a faint torus (knotty rings and
 * diffuse gas in the plane square to the spin axis, not the magnetic axis) and two soft polar jets along it with knots flowing
 * out. A small station (a patchwork outpost) shelters behind a moon, on the line from the star through the moon, in its shadow
 * (the station dimmed by menurender.js station; its own lamps the menu's, over it).
 * Liberties: the star is 35 km from the moon (a neutron star's own light would scour any moon that near), the moon is 19 km across
 * (Luna's face on a small world, a Phobos), the star 58 km from the camera and the moon 57 (a station farther than 90 km is only a speck),
 * the beams' turn, and the wind nebula's size (a torus 30 km across: a real one is light-years, and it is not there round a
 * pulsar so near a moon). Drawn by the flight renderer's neutron star path (on the GPU path a pass of the one GPU frame since stage 5c: render-post.js neutronOnCard).
 */
export const PULSAR_SHOT = {
  star: { at: [252, 108], D: 58 }, moon: { at: [176, 66], D: 57, R: 9.6 }, gap: 5,
  station: { type: 'orb', axis: [0.5, -0.5, 0.4], spin: 0.5 },
  // the spin axis (in the camera's right, forward, up: leaning up and a little toward us), how far the beams lean from it, the turn
  axis: [0.7, -0.65, 0.5], tilt: 0.7, w: TAU / 12, phase0: 0.4, glow: 0.8, len: 230, reach: 110, beam: 0.5, halo: 1, flare: 0.45,
  // the wisps: [azimuth on the cone (rad), pole (1 north, -1 south), range km from the star, radius km, polar offset (rad)]
  wisps: [[0.52, 1, 20, 6, 0], [4.45, 1, 20, 6, 0.02], [4.97, 1, 26, 7, 0], [1.05, 1, 14, 5, 0], [5.5, 1, 20, 6, -0.02],
    [1.05, -1, 20, 7, 0], [2.1, -1, 26, 8, 0.02], [4.19, -1, 20, 6, 0], [1.57, -1, 33, 8, -0.02], [3.3, -1, 20, 6, 0.01]],
};
export function stagePulsar(space, S = PULSAR_SHOT) {
  const { scene } = solScene(space, 885600, null);
  const star = scene.star, moon = scene.byId.luna;
  // the neutron star: the data's class N, a spin to it, its own light's color
  star.b = { ...star.b, cls: 'N', variant: 'PSR', label: 'neutron star', color: '#d6e4ff', spinS: 0.08, tempK: 400000, radiusSun: 1.5e-5, lum: 0.005 };
  star.R = 12;
  scene.bodies = [star, moon]; scene.byId = { star, luna: moon };
  moon.R = S.moon.R;
  // the camera: the star at the origin (the light of the scene), on its pixel, D km out
  const o0 = aimed([0.6, 0.8, 0.05], [0, 0, 1]);
  const base = { p: [0, 0, 0], f: o0.f, r: o0.r, u: o0.u };
  base.p = v3.sub([0, 0, 0], v3.mul(rayAt(base, S.star.at), S.star.D));
  star.c = [0, 0, 0];
  moon.c = v3.add(base.p, v3.mul(rayAt(base, S.moon.at), S.moon.D));
  // the station on the line from the star through the moon, a gap beyond the moon's far limb: in its shadow
  const away = v3.norm(moon.c), stC = v3.add(moon.c, v3.mul(away, moon.R + S.gap));
  const st = station(S.station.type, stC, camDir(base, S.station.axis), 'luna', S.station.spin);
  st.shade = [0.26, 0.3, 0.44]; st.shadeR = 6;
  only(scene, st);
  // the beams' cone, and the wisps of gas on it
  const axis = camDir(base, S.axis), e1 = v3.norm(v3.cross(axis, base.f)), e2 = v3.cross(axis, e1);
  const P = { axis, e1, e2, tilt: S.tilt, w: S.w, phase0: S.phase0, glow: S.glow, len: S.len, reach: S.reach, beam: S.beam, halo: S.halo, samples: 150, focus: 40, wisps: [] };
  S.wisps.forEach(([phi, sg, range, r, dpol], i) => {
    // (the wisp's own direction: on the cone, nudged off it by dpol along the polar angle)
    const dir = pulsarDir({ ...P, tilt: S.tilt + dpol }, phi, sg), h = (k) => hash(i, k, 6006);
    // (a filament: puffs strung along a curve across the line of sight, thinning at its ends)
    const tv = v3.norm(v3.cross(dir, [h(7) - 0.5, h(8) - 0.5, h(9) - 0.5])), nv = v3.norm(v3.cross(dir, tv)), puffs = [];
    for (let k = 0; k < 7; k++) {
      const u = (k - 3) * 0.5 * r, bend = Math.sin(k * 0.8 + h(4) * 6) * 0.35 * r, end = 1 - Math.abs(k - 3) / 4.5;
      puffs.push({ off: v3.add(v3.mul(tv, u), v3.mul(nv, bend + (h(20 + k) - 0.5) * 0.3 * r)), r: r * (0.5 + 0.35 * h(40 + k)) * (0.6 + 0.5 * end), k: 0.6 + 0.6 * end, seed: 1 + Math.floor(h(60 + k) * 900) });
    }
    // (how squarely the beam crosses it: the beam's half-width, 0.09 rad, against how far off the cone's own angle it lies)
    P.wisps.push({ phi, sg, dir, range, r, puffs, gate: Math.exp(-((dpol / 0.09) ** 2)), c: [120 + 30 * h(1), 70 + 30 * h(2), 170 + 30 * h(3)], base: 0.22, peak: 0.7 });
  });
  star.menuPulsar = P;
  return { id: 'pulsar', seed: MW1_SEED, scene, st, base, pulsar: P, moon, drift: { period: 120, side: 3.5, rise: 1, dolly: 6, pan: 0.01 }, fps: 10, wt0: 0, wtRate: 1 };
}



// ───────── 19: a storm on a ridge on a moon of Mavis 1102 ─────────
/**
 * Dusk on Mavis 1102's rocky moon (the first: 5 km across, in the data a bare world; here a thin air is given it, a liberty:
 * a storm wants one), on a ridge crest of the ground's own relief with the ground falling away down the far slope toward a
 * storm on the horizon. The Trailglass Beetle is parked on the crest, work light on, turned broadside; the survey ship stands
 * on its gear 250 m off along the crest to the right, on a flat of its own, landing lights on. The star is low behind the camera, a red
 * dwarf's light, so the rover's flank and the cloud's front are lit warm; Mavis 1102, 24 degrees across, rises over the storm's
 * right shoulder, its lower rim just in the picture. The storm is a wall of cloud nine kilometers off, its anvil lit pink by the
 * dusk, its bolts grown by lightning.js (the dielectric breakdown model, as Mavis's own storms' are, the leader stepping out
 * and the return stroke, then the flickering re-strikes: boltPhase), each lighting the cloud from inside and the ground and the
 * rover's flank by the flash (a light in the picture, render.js spotlight, in the cold color of lightning). All a function of the
 * clock: a strike is where the clock puts it (STRIKES, a loop of 120 s) and the bolt's shape is its seed's.
 */
export const STORM_SHOT = {
  body: 'p4m0', mt: 38000, lat: 59, lon: 94.85, az: 167, pitch: 0.05, eye: 3.4,
  rover: { F: 26, R: -3.4, head: 38 }, ship: { F: 235, R: 96, head: 80 }, flat: 0.1, drop: 0,
  // the storm: its middle (degrees right of the view, km off), the cloud's base and top (km over the ground), its width (km)
  storm: { az: 12, dist: 15, base: 0.7, top: 3.4, width: 14 },
};
/**
 * The strikes of a loop of 120 s: [when (s), degrees right of the view, km off, seed, reach (how far down the bolt comes, 0..1)]. Most
 * are in the storm's face; three are near, at the right edge of the picture, their bolts rising out of its top.
 */
export const STRIKES = [[7.5, 14, 15, 11, 1], [10.3, 6, 14, 12, 0.9], [24, 22, 16, 13, 1], [33.2, 31, 3.4, 14, 1], [41, 10, 15.5, 15, 0.85], [56.5, 3, 14, 16, 1], [58.1, 24, 13, 17, 0.9], [74, 34, 3.8, 18, 1], [88.5, 18, 16, 19, 1], [97, 8, 14.5, 20, 1], [109, 29, 3.1, 21, 0.95]];
/** Heat lightning, no bolt: flashes in the cloud now and then. [when, how bright (0..1)] */
export const SHEETS = [[3, 0.35], [15.5, 0.5], [28, 0.4], [47, 0.45], [64, 0.35], [80, 0.5], [93.5, 0.4], [104, 0.4], [116, 0.35]];
const BOLT_LIFE = { leader: 0.2, stroke: 0.16, after: 0.7 };
/** How the lightning shows at t: [{ k (index), age, ph (boltPhase) }] for each strike alive now, and the total flash 0..1. Pure. */
export function stormAt(t) {
  const tt = ((t % 120) + 120) % 120, alive = [];
  let flash = 0;
  STRIKES.forEach((q, k) => {
    for (const w of [0, -120]) {
      const age = tt - q[0] - w; // (a strike at 118 s still going when the loop comes round)
      const ph = boltPhase(age, BOLT_LIFE);
      if (ph) { alive.push({ k, age, ph }); flash = Math.max(flash, ph.flash * (q[2] < 5 ? 1 : 0.7)); }
    }
  });
  for (const [t0, a] of SHEETS) { const age = tt - t0; if (age >= 0 && age < 0.9) flash = Math.max(flash, a * Math.max(0, Math.sin(age * 9)) ** 2 * (1 - age / 0.9) * 1.2); }
  return { alive, flash: Math.min(1, flash) };
}
export function stageStorm(space, S = STORM_SHOT) {
  const at = mavisAt(MW1_SEED, space);
  const scene = systemScene(MW1_SEED, at.systemId, space, S.mt);
  scene.wlead = 0; scene.stations = []; scene.station = null; scene.bases = [];
  const moon = scene.byId[S.body], Mav = scene.byId[at.bodyId];
  moon.atmosphere = 'thick'; // (liberty: a thin air with weather; in the data this moon has none)
  const Rm = moon.R, up0 = atLatLon(moon, S.lat * D2R, S.lon * D2R), east = v3.norm(v3.cross(moon.basis[2], up0)), north = v3.cross(up0, east);
  const az = S.az * D2R, fwd = v3.add(v3.mul(north, Math.cos(az)), v3.mul(east, Math.sin(az))), right = v3.cross(fwd, up0);
  // a place on the ground F m ahead and R m to the right of the site, in body-fixed terms: its direction, the ground's height (km)
  const dirOf = (F, R) => v3.norm(v3.add(v3.add(v3.mul(up0, Rm), v3.mul(fwd, F / 1000)), v3.mul(right, R / 1000)));
  const W = (b) => fromBody(moon, b); // (body-fixed to world: the moon's turn at this moment)
  // the survey ship's flat, put in before anything is placed on the ground
  const shipDir = dirOf(S.ship.F, S.ship.R);
  moon.flats = [{ n: shipDir, r: S.flat, h: relief(moon, shipDir) - S.drop }]; // (the ship's flat, level with the ground there)
  const groundP = (F, R, up = 0) => { const d = dirOf(F, R); return v3.add(moon.c, W(v3.mul(d, Rm + relief(moon, d) + up / 1000))); };
  const upAt = (F, R) => W(dirOf(F, R));
  const o0 = aimed(W(fwd), W(up0), 0, S.pitch);
  const eye = groundP(0, 0, S.eye);
  const base = { p: eye, f: o0.f, r: o0.r, u: o0.u };
  // a craft standing on the ground: its heading (deg ccw from the view's forward, seen from above), the ground's slope under it
  const stand = (F, R, headDeg, half, lift) => {
    const h = headDeg * D2R, hf = v3.add(v3.mul(W(fwd), Math.cos(h)), v3.mul(W(right), -Math.sin(h))), up = upAt(F, R);
    const hh = v3.norm(v3.sub(hf, v3.mul(up, v3.dot(hf, up)))), hr = v3.cross(hh, up);
    const df = [Math.cos(h), -Math.sin(h)], dr = [Math.sin(h), Math.cos(h)]; // (the heading and its right, in the view's F, R)
    const hgt = (a, b) => v3.dot(v3.sub(groundP(F + df[0] * a + dr[0] * b, R + df[1] * a + dr[1] * b), moon.c), up);
    const along = (hgt(half[0], 0) - hgt(-half[0], 0)) / (2 * half[0]) * 1000, across = (hgt(0, half[1]) - hgt(0, -half[1])) / (2 * half[1]) * 1000;
    const f = v3.norm(v3.add(hh, v3.mul(up, along))), u0 = v3.norm(v3.sub(up, v3.mul(hr, across)));
    return { p: v3.add(groundP(F, R), v3.mul(up, lift / 1000)), f, u: u0 };
  };
  const rov = stand(S.rover.F, S.rover.R, S.rover.head, [3, 1.8], 1.05), shp = stand(S.ship.F, S.ship.R, S.ship.head, [30, 20], 9.85);
  // the storm: where it stands and the cloud's puffs, in world terms
  const sa = S.storm.az * D2R, sF = S.storm.dist * 1000 * Math.cos(sa), sR = S.storm.dist * 1000 * Math.sin(sa);
  const aimAt = (azDeg, distKm) => { const a2 = azDeg * D2R; return [distKm * 1000 * Math.cos(a2), distKm * 1000 * Math.sin(a2)]; };
  const pointAt = (F, R, hKm) => { const d = dirOf(F, R); return v3.add(moon.c, W(v3.mul(d, Rm + relief(moon, d) + hKm))); };
  const cloudAt = (dF, dR, hKm) => pointAt(sF + dF, sR + dR, hKm);
  const puffs = [], N = 140;
  for (let i = 0; i < N; i++) {
    const h = (k) => hash(i, k, 7007), u = h(1) * 2 - 1, depth = (h(2) - 0.5) * 3600;
    // (a tower rising in the middle, an anvil spread at the top, a flat dark base all across)
    const layer = h(3), wall = S.storm.width * 500;
    let hk, rr, dR;
    if (layer < 0.3) { hk = S.storm.base + h(4) * 0.4; rr = 900 + 900 * h(5); dR = u * wall * 1.05; }
    else if (layer < 0.78) { const tw = h(6) ** 1.4; hk = S.storm.base + 0.4 + tw * (S.storm.top - S.storm.base - 1.2); rr = 800 + 1000 * h(5) * (1 - 0.4 * tw); dR = u * wall * (0.85 - 0.55 * tw); }
    else { hk = S.storm.top - 0.8 + h(4) * 0.7; rr = 900 + 1200 * h(5); dR = u * wall * 1.3; }
    puffs.push({ c: cloudAt(depth, dR, hk), r: rr / 1000, k: 0.75 + 0.5 * h(7), seed: 1 + Math.floor(h(8) * 800), hk, h: h(9) });
  }
  // the storm's leading edge, over the right of the picture: a low dark shelf the near strikes come out of
  for (let i = 0; i < 9; i++) {
    const h = (k) => hash(i, k, 7009), [F, R] = aimAt(24 + 22 * h(1), 4 + 3 * h(2));
    puffs.push({ c: pointAt(F, R, 2.6 + 0.9 * h(3)), r: 1.3 + 0.9 * h(4), k: 0.9, seed: 1 + Math.floor(h(5) * 800), hk: 2.2, h: h(6) });
  }
  // the bolts: each its own shape, from inside the cloud to the ground, where the strike's bearing and distance put it
  const bolts = STRIKES.map((q, k) => {
    const [F, R] = aimAt(q[1], q[2]), h = (j) => hash(k, j, 7008);
    return { st: growBolt({ w: 32, h: 48, eta: 1.1 + 0.9 * h(1), mode: 'down', seed: q[3] * 131 + 7, maxSteps: 420 }), top: pointAt(F, R, q[2] < 5 ? 2.7 : 2.3), bottom: pointAt(F + 200 * (h(2) - 0.5), R + 200 * (h(3) - 0.5), 0.0 + (1 - q[4]) * 0.8), wide: 0.8 + 0.5 * h(4), dist: q[2] };
  });
  scene.menuStorm = { puffs, bolts, sun: v3.norm(v3.mul(moon.c, -1)), up: W(up0), top: S.storm.top, at: stormAt };
  return {
    id: 'storm', seed: MW1_SEED, scene, st: null, base, moon, giant: Mav, drift: { period: 120, side: 0.0016, rise: 0.0003, dolly: 0.0022, pan: 0.008 }, fps: 10, wt0: 0, wtRate: 1, shot: S,
    post: { fog: true },
    models() {
      const out = [];
      out.push({ id: 'rover', mesh: 'rover', p: rov.p, ...mframe(rov.f, rov.u), roverUtility: 'worklight', lights: true, amb: 0.05, sun: 0.35, thrust: 0 }); // (the dusk's light on it dim: the strikes are what show it)
      out.push({ id: 'ship', mesh: 'ship', p: shp.p, ...mframe(shp.f, shp.u), gearDown: true, thrust: 0, amb: 0.2, sun: 0.7 });
      return out;
    },
    // the lights on the ground: the sky's glow (a broad lamp overhead, so the ground isn't black at dusk), the ship's gear lamps, the rover's headlamps
    lamps() {
      return [{ p: v3.add(eye, v3.mul(W(up0), 0.5)), d: v3.mul(W(up0), -1), range: 3500, k: 0.5 }, { p: shp.p, d: v3.mul(shp.u, -1), range: 260, k: 0.9 }, { p: v3.add(rov.p, v3.mul(rov.f, 0.003)), d: v3.norm(v3.add(rov.f, v3.mul(rov.u, -0.25))), range: 70, k: 1.1 }];
    },
    // the ship's landing lights, and the flash of a strike as a light of the storm's side, cold
    spots(t) {
      const out = [];
      for (const side of [-1, 1]) {
        const lp = v3.add(shp.p, v3.add(v3.mul(shp.f, 0.062), v3.add(v3.mul(mframe(shp.f, shp.u).r, side * 0.012), v3.mul(shp.u, -0.006))));
        const aim = v3.norm(v3.sub(v3.add(rov.p, v3.mul(rov.u, -0.001)), lp));
        out.push({ p: lp, d: v3.norm(v3.add(v3.mul(aim, 1), v3.mul(mframe(shp.f, shp.u).r, side * 0.12))), range: 500, k: 1.15, inner: 0.2, outer: 0.5 });
      }
      // (a strike lights the scene from where it is: the nearer, the harder; the cloud's heat lightning from the storm's middle)
      const st = stormAt(t), look = v3.add(rov.p, v3.mul(rov.u, 0.002));
      for (const q of st.alive.slice().sort((x, y) => y.ph.flash - x.ph.flash).slice(0, 1)) { // (the strongest: each light is a pass over the picture)
        const B = bolts[q.k], p = v3.mul(v3.add(B.top, B.bottom), 0.5), dm = v3.len(v3.sub(p, look)) * 1000;
        if (q.ph.flash > 0.02) out.push({ p, d: v3.norm(v3.sub(look, p)), range: dm * 2.4, k: (B.dist < 5 ? 3.2 : 2.2) * q.ph.flash, inner: 0.5, outer: 1.0, c: [140, 170, 255] });
        // (and the same strike picking out the rover and the ground round it: a narrow beam of it, the rover a few thousandths of a radian across from there)
        if (q.ph.flash > 0.02) out.push({ p, d: v3.norm(v3.sub(look, p)), range: dm * 2.4, k: 2.4 * q.ph.flash, inner: 0.003, outer: 0.011, c: [150, 180, 255] });
      }
      if (!st.alive.length && st.flash > 0.02) { const p = pointAt(sF, sR, 1.6); out.push({ p, d: v3.norm(v3.sub(look, p)), range: 30000, k: 1.4 * st.flash, inner: 0.5, outer: 1.0, c: [120, 145, 230] }); }
      return out;
    },
  };
}


// ───────── 21: a dogfight, seen from beside a wreck ─────────
/**
 * Sol's belt, 2.2 AU from the Sun (it is a point of light off the picture's right: the light comes from there), a ship hanging
 * back a few hundred meters from the hulk of a liner (a Heron, dark, its lights dead but for the red beacon, turning once in two
 * minutes), debris round it (rocks, each turning its own slow way, drifting on small loops), and a kilometer beyond it
 * a dogfight: a liner (a Heron, the one they are after), two Kestrels and a Tern of the patrol against two pirate Coursers, each flying
 * a loop of its own that comes round in the 120 s of the scene. Their guns fire in bursts at one another (the flight's own rounds,
 * render.js beams: a multi-cannon's tracers thin and pale, a cannon's thick and orange, slowed here to under a kilometer a second
 * so the eye follows them at ten pictures a second), some bursts hitting and flashing on the shield (blue, render.js impacts),
 * the last rounds into a ship that is dying flashing orange on its hull; then it blows up (render.js boom: the flash, the fireball, the
 * shockwave, the fragments), and a new one jumps in some seconds later with a flash. Liberties: the weapons' speed and range, the
 * fight's nearness (the ships are 5 to 15 pixels long, where at the weapons' own range they would be a pixel or two).
 */
export const COMBAT_SHOT = {
  au: 2.2, sunAz: 78, // the Sun this many degrees to the right of the way the camera looks
  center: [320, 900, 60], // m: right, ahead, up
  wreck: { at: [85, 235, -52], axis: [0.3, 0.45, 0.84], f0: [0.8, 0.15, 0.1], u0: [0.1, -0.5, 0.85], hulk: 'heron' },
  speed: 0.9, // km/s
};
// each flier: its class, side, its loop (amplitude m (before the scene's 0.62), turns a loop in the 120 s, phase) in x, y, z, whom it shoots at (index), its bursts (a period in s that divides 120, offset)
const FLIERS = [
  { cls: 'heron', side: 'liner', A: [230, 150, 90], k: [2, 3, 2], ph: [0.5, 1.9, 0.3], aim: -1, die: 36 },
  { cls: 'kestrel', side: 'patrol', A: [520, 330, 210], k: [7, 5, 6], ph: [0.2, 2.6, 1.1], aim: 3, per: 3, off: 0.6, die: 88 },
  { cls: 'kestrel', side: 'patrol', A: [560, 310, 160], k: [6, 8, 7], ph: [2.4, 0.4, 3.3], aim: 4, per: 2.4, off: 1.9 },
  { cls: 'courser', side: 'pirate', A: [480, 360, 230], k: [9, 7, 5], ph: [4.0, 1.2, 0.2], aim: 0, per: 2.5, off: 0.3, die: 108 },
  { cls: 'courser', side: 'pirate', A: [430, 310, 190], k: [8, 6, 9], ph: [1.1, 3.9, 2.0], aim: 0, per: 2.0, off: 1.3 },
  { cls: 'tern', side: 'patrol', A: [600, 290, 140], k: [5, 6, 8], ph: [3.1, 5.0, 0.9], aim: 3, per: 4, off: 2.2 },
];
const DEAD_FOR = 12; // s a ship that has blown up is away, till a new one jumps in
/** Whether flier i is alive at t (a loop of 120 s): false for the DEAD_FOR seconds after it blows up. Pure. */
export function aliveAt(i, t) {
  const d = FLIERS[i].die;
  if (d == null) return true;
  const tt = ((t % 120) + 120) % 120;
  return !(tt >= d && tt < d + DEAD_FOR);
}
/** The sky with fewer faint stars in it (the combat scene's: the fight and the wreck are the picture, not the field). */
const thinSky = (sky) => ({ ...sky, band: sky.band ? { ...sky.band, points: sky.band.points.filter((_, i) => i % 3 === 0), field: (sky.band.field || 0) * 0.35 } : sky.band, asterisms: [] });
export function stageCombat(space, S = COMBAT_SHOT) {
  const { scene } = solScene(space, 0, null);
  const Rb = S.au * 1.496e8, dir = [0.8, 0.6, 0.0];
  const toSun = v3.mul(v3.norm(dir), -1), a = S.sunAz * D2R;
  // the camera looks S.sunAz degrees to the left of the Sun (so the Sun is off to the right), level
  let f0 = rotate(toSun, [0, 0, 1], a); // (turned one way: the Sun is to the right if the camera's right has a positive part along toSun, else the other)
  if (v3.dot(ortho(f0, [0, 0, 1]).r, toSun) < 0) f0 = rotate(toSun, [0, 0, 1], -a);
  const o0 = ortho(f0, [0, 0, 1]), base = { p: v3.mul(v3.norm(dir), Rb), f: o0.f, r: o0.r, u: o0.u };
  scene.stations = []; scene.station = null; scene.bases = [];
  const W = (q) => v3.add(base.p, v3.mul(at3(base, q), 0.001)); // (camera-frame meters to world km)
  const flier = (i, t) => {
    const F = FLIERS[i], w = (k) => (TAU * k) / 120, c = S.center, A = F.A.map((v) => v * 0.62);
    return [c[0] + A[0] * Math.sin(w(F.k[0]) * t + F.ph[0]), c[1] + A[1] * Math.sin(w(F.k[1]) * t + F.ph[1]), c[2] + A[2] * Math.sin(w(F.k[2]) * t + F.ph[2])];
  };
  const velOf = (i, t) => {
    const F = FLIERS[i], w = (k) => (TAU * k) / 120, A = F.A.map((v) => v * 0.62);
    return [A[0] * w(F.k[0]) * Math.cos(w(F.k[0]) * t + F.ph[0]), A[1] * w(F.k[1]) * Math.cos(w(F.k[1]) * t + F.ph[1]), A[2] * w(F.k[2]) * Math.cos(w(F.k[2]) * t + F.ph[2])];
  };
  const vmul = (a2, k) => [a2[0] * k, a2[1] * k, a2[2] * k], vadd = (a2, b2) => [a2[0] + b2[0], a2[1] + b2[1], a2[2] + b2[2]], vsub = (a2, b2) => [a2[0] - b2[0], a2[1] - b2[1], a2[2] - b2[2]];
  const vlen = (a2) => Math.hypot(a2[0], a2[1], a2[2]), vnorm = (a2) => vmul(a2, 1 / (vlen(a2) || 1));
  // the bursts: for shooter i, every FLIERS[i].per s from its offset, four rounds 0.11 s apart; a burst hits (or not) by its hash
  const BURST = 4, GAP = 0.11, SPEED = S.speed * 1000, LIFE = 3.2; // m/s
  const bursts = (i, t) => {
    const F = FLIERS[i], out = [];
    if (F.per == null) return out;
    const n0 = Math.floor((t - LIFE - F.off) / F.per) - 1, n1 = Math.floor((t - F.off) / F.per);
    for (let n = n0; n <= n1; n++) {
      const T0 = F.off + n * F.per, Tm = ((T0 % 120) + 120) % 120;
      if (!aliveAt(i, Tm) || !aliveAt(F.aim, Tm)) continue;
      const hit = hash(n, i, 8101) < 0.55;
      // where the burst is aimed: at the target where it will be when the round arrives (two passes of the lead), or a little off it
      let pt = flier(F.aim, T0), T = T0;
      for (let k = 0; k < 3; k++) { const d = vlen(vsub(pt, flier(i, T0))) / SPEED; T = T0 + d; pt = flier(F.aim, T); }
      const miss = hit ? [0, 0, 0] : [(hash(n, i, 8102) - 0.5) * 160, 0, (hash(n, i, 8103) - 0.5) * 160];
      out.push({ n, T0, hit, aim: vadd(pt, miss), flight: T - T0, T, target: F.aim });
    }
    return out;
  };
  const big = (i) => FLIERS[i].side === 'pirate' || FLIERS[i].cls === 'heron';
  const wreckC = W(S.wreck.at), wAxis = camDir(base, S.wreck.axis);
  // the debris: rocks and plates round the hulk, each on a small loop and turning its own way
  const debris = [];
  for (let i = 0; i < 34; i++) {
    const h = (k) => hash(i, k, 8200), near = h(7) < 0.6;
    debris.push({ c: v3.add(S.wreck.at, [(h(1) - 0.5) * (near ? 300 : 900), (h(2) - 0.5) * (near ? 160 : 700), (h(3) - 0.5) * (near ? 180 : 500)]), loop: [(h(4) - 0.5) * 70, (h(5) - 0.5) * 70, (h(6) - 0.5) * 70], ph: h(8) * TAU, r: (near ? 0.0025 : 0.002) + 0.012 * h(9) ** 3, seed: Math.floor(h(10) * 1e6), spin: (h(11) - 0.5) * 0.5, tint: [118 + 50 * h(12), 112 + 40 * h(12), 104 + 30 * h(12)] });
  }
  const fl = (t, i) => W(flier(i, t));
  const frameOf = (i, t) => { const v = velOf(i, t), f = vnorm(v), up = [0, 0, 1], f2 = camDir(base, f), u2 = camDir(base, up); return mframe(f2, u2); };
  return {
    id: 'combat', seed: MW1_SEED, scene, st: null, base, skyOf: thinSky, drift: { period: 120, side: 0.012, rise: 0.004, dolly: 0.03, pan: 0.01 }, fps: 10, wt0: 0, wtRate: 1, shot: S,
    models(t) {
      const out = [];
      // the hulk: dark, its lights dead but for the beacon, turning once in the loop
      const ang = (TAU * t) / 120, ax = wAxis, f0 = camDir(base, S.wreck.f0), u0 = camDir(base, S.wreck.u0);
      const hf = rotate(f0, ax, ang), hu = rotate(u0, ax, ang);
      out.push(npc('wreck', S.wreck.hulk, wreckC, hf, hu, { dark: true, sun: 0.9, amb: 0.3, thrust: 0, burn: false }));
      for (let i = 0; i < FLIERS.length; i++) {
        const tt = ((t % 120) + 120) % 120, d = FLIERS[i].die;
        if (!aliveAt(i, tt)) continue;
        // (a new one jumps in with a flash: its first moments)
        const since = d != null ? ((((tt - d - DEAD_FOR) % 120) + 120) % 120) : 99, flash = since < 0.7 ? 1 - since / 0.7 : 0;
        out.push({ id: `f${i}`, mesh: 'npc', cls: cls(FLIERS[i].cls), p: fl(tt, i), ...frameOf(i, tt), thrust: FLIERS[i].cls === 'heron' ? 0.25 : 0.7, amb: 0.3, flash });
      }
      return out;
    },
    rocks(t) {
      const ang = (TAU * t) / 120;
      return debris.map((k) => ({ p: W(vadd(k.c, [k.loop[0] * Math.sin(ang + k.ph), k.loop[1] * Math.cos(ang + k.ph), k.loop[2] * Math.sin(2 * ang + k.ph)])), r: k.r, seed: k.seed, tint: k.tint, spin: k.spin }));
    },
    rounds(t) {
      const out = [], tt = t;
      for (let i = 0; i < FLIERS.length; i++) {
        for (const b of bursts(i, tt)) {
          for (let r = 0; r < BURST; r++) {
            const Ts = b.T0 + r * GAP, age = tt - Ts;
            if (age < 0 || age > LIFE) continue;
            const o2 = vadd(flier(i, Ts), vmul(vnorm(velOf(i, Ts)), 12)), d = vnorm(vsub(b.aim, o2)), p = vadd(o2, vmul(d, SPEED * age));
            if (b.hit && age > b.flight) continue; // (it struck: its flash is the impacts')
            out.push({ p: W(p), d: camDir(base, d), len: 0.07, c: big(i) ? [255, 190, 110] : [255, 225, 150], big: big(i) });
          }
        }
      }
      return out;
    },
    impacts(t) {
      const out = [];
      for (let i = 0; i < FLIERS.length; i++) {
        for (const b of bursts(i, t)) {
          if (!b.hit) continue;
          for (let r = 0; r < BURST; r++) {
            const age = t - (b.T0 + r * GAP + b.flight);
            if (age < 0 || age > 0.4) continue;
            const dying = FLIERS[b.target].die != null && ((((b.T0 % 120) + 120) % 120) > FLIERS[b.target].die - 4);
            out.push({ p: W(flier(b.target, b.T0 + r * GAP + b.flight)), k: 1 - age / 0.4, shield: !dying });
          }
        }
      }
      return out;
    },
    booms(t) {
      const out = [], tt = ((t % 120) + 120) % 120;
      FLIERS.forEach((F, i) => {
        if (F.die == null) return;
        const age = tt - F.die;
        if (age >= 0 && age < 3) out.push({ p: fl(F.die, i), age, size: F.cls === 'heron' ? 190 : F.cls === 'kestrel' ? 120 : 90, seed: 11 + i * 7 });
      });
      return out;
    },
  };
}

// ───────── 20: an outpost inside a nebula ─────────
/**
 * Deep in a nebula: an outpost (a patchwork of the game's, 17 km off) in haze that goes back in six layers, each a plane across the view
 * (menurender.js nebulaHaze: violet at the back, then rose, a teal-blue, a warm one, and two near wisps), drifting slowly on its own
 * and sliding across the view as the camera sways (the near ones far, the far ones hardly: the parallax), lit from within by four
 * young hot stars (blue-white points in glows, one of them the star the outpost is lit by) so the haze glows near them and falls
 * dark away from them. Small ships (the game's own Wren, Linnet, Courser, Tern and Latchwing) drift across at one to three kilometers,
 * each a hull a few pixels long and a glowing engine, veiled by whatever layer lies between. A ship's engine glow is laid among the
 * layers as the stars are (the flight's own plumes know nothing of haze). Liberties: the stars are tens of kilometers off (young
 * stars are light-years apart), the haze planes a few kilometers apart.
 */
export const NEBULA_SHOT = {
  star: { at: [272, 40], D: 12 }, outpost: { at: [212, 100], D: 17, type: 'patchwork', axis: [0.55, -0.5, 0.35], spin: 0.25 },
  stars: [
    { at: [272, 40], D: 12, c: [190, 212, 255], power: 3.0, reach: 22, R: 0.5, glare: 1.2 }, // (the one at the origin, the outpost's light)
    { at: [306, 124], D: 100, c: [165, 195, 255], power: 2.4, reach: 30, R: 0.6, glare: 1.0 },
    { at: [206, 16], D: 48, c: [215, 228, 255], power: 2.0, reach: 18, R: 0.4, glare: 0.9 },
    { at: [168, 150], D: 130, c: [170, 190, 255], power: 1.8, reach: 40, R: 0.5, glare: 0.9 },
  ],
  // the layers, far to near: [distance km, scale km (a tile of the noise), color, thickness, cut (how much of the noise is clear), ambient light, drift km/s]
  layers: [[420, 170, [120, 52, 150], 0.8, 0.18, 0.55, [0.2, 0.05]], [130, 64, [168, 62, 120], 0.62, 0.36, 0.45, [-0.1, 0.03]], [40, 26, [66, 118, 176], 0.52, 0.4, 0.3, [0.06, 0.0]], [15, 11, [196, 112, 96], 0.42, 0.45, 0.22, [-0.04, 0.02]], [4.5, 3.6, [86, 140, 168], 0.32, 0.5, 0.2, [0.02, -0.01]], [1.7, 1.3, [150, 118, 170], 0.26, 0.6, 0.3, [-0.012, 0.006]]],
  // the ships: [class, y (m ahead), from (x, z m), to (x, z m), phase (0..1 of the loop)]
  ships: [['wren', 750, [-1200, 90], [1200, 60], 0.15], ['linnet', 1900, [2600, -170], [-2600, -140], 0.55], ['courser', 560, [-950, 40], [950, 20], 0.82], ['tern', 2400, [-3600, -300], [3600, -260], 0.4], ['latchwing', 1000, [300, -800], [340, 800], 0.3]],
};
/** A sky with no nebula of its own in it, few faint stars: the haze is the picture. */
const clearSky = (sky) => ({ ...sky, nebulae: [], asterisms: [], band: sky.band ? { ...sky.band, points: sky.band.points.filter((_, i) => i % 3 === 0), field: (sky.band.field || 0) * 0.5 } : sky.band });
export function stageNebula(space, S = NEBULA_SHOT) {
  const { scene } = solScene(space, 0, null);
  const star = scene.star;
  star.b = { ...star.b, cls: 'O', color: '#bcd4ff', label: 'O star', tempK: 38000 };
  star.R = 0.03; star.c = [0, 0, 0]; // (a point: the haze's own glow draws it)
  scene.bodies = [star]; scene.byId = { star };
  const o0 = aimed([0.7, 0.7, 0.04], [0, 0, 1]);
  const base = { p: [0, 0, 0], f: o0.f, r: o0.r, u: o0.u };
  base.p = v3.sub([0, 0, 0], v3.mul(rayAt(base, S.star.at), S.star.D));
  const c = v3.add(base.p, v3.mul(rayAt(base, S.outpost.at), S.outpost.D));
  const st = station(S.outpost.type, c, camDir(base, S.outpost.axis), 'star', S.outpost.spin);
  only(scene, st);
  const stars = S.stars.map((q) => ({ p: v3.add(base.p, v3.mul(rayAt(base, q.at), q.D)), c: q.c, power: q.power, reach: q.reach, R: q.R, glare: q.glare }));
  stars[0].p = [0, 0, 0];
  const layers = S.layers.map(([z, scale, c, k, cut, amb, drift]) => ({ z, scale, c, k, cut, amb, drift }));
  // the traffic: each ship along its line, a loop of the 120 s, its hull turned the way it goes
  const camFrame = (q) => v3.add(base.p, v3.mul(at3(base, q), 0.001));
  const place = (sh, t) => {
    const [, y, a, b, ph] = sh, u = (((t / 120 + ph) % 1) + 1) % 1;
    return [a[0] + (b[0] - a[0]) * u, y, a[1] + (b[1] - a[1]) * u];
  };
  const hullOf = (sh, t) => { const [, , a, b] = sh, d = [b[0] - a[0], 0, b[1] - a[1]]; return mframe(camDir(base, v3.norm(d)), base.u); };
  const ships = S.ships;
  const stage = {
    id: 'nebula', seed: MW1_SEED, scene, st, base, skyOf: clearSky, drift: { period: 120, side: 0.18, rise: 0.05, dolly: 0.5, pan: 0.008 }, fps: 10, wt0: 0, wtRate: 1, shot: S,
    models(t) {
      return ships.map((sh, i) => ({ id: `t${i}`, mesh: 'npc', cls: cls(sh[0]), p: camFrame(place(sh, t)), ...hullOf(sh, t), thrust: 0.4, burn: false, amb: 0.35 }));
    },
    // the engine glows, among the haze's layers
    glows(t) {
      const out = [];
      ships.forEach((sh, i) => {
        const k = cls(sh[0]), m = hullOf(sh, t), p0 = camFrame(place(sh, t)), tail = v3.sub(p0, v3.mul(m.f, (k.len / 2 + 2) / 1000)), fl = 0.9 + 0.1 * Math.sin(t * 6 + i);
        out.push({ p: tail, c: [150, 195, 255], r: 0.003 + k.len / 12000, a: fl });
        // (the wake the engine leaves, fading: a few smaller glows along the way it came)
        for (let j = 1; j <= 4; j++) out.push({ p: v3.sub(tail, v3.mul(m.f, (j * k.len * 0.55) / 1000)), c: [110, 150, 235], r: (0.003 + k.len / 12000) * (1 - j * 0.16), a: 0.5 * (1 - j / 5) * fl });
      });
      return out;
    },
  };
  scene.menuNebula = { layers, stars, axes: { r: base.r, u: base.u }, items: (t) => stage.glows(t) };
  return stage;
}

export const NEW_STAGES3 = { pulsar: stagePulsar, storm: stageStorm, nebula: stageNebula, combat: stageCombat };
