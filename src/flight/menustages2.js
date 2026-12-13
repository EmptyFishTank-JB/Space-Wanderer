// The main menu's other ten backdrops (menustages.js lists all fifteen and stages the first five). Each is staged here
// as the others are: a stage { id, seed, scene, st (the station the lamps are drawn for, or null), base (the camera
// before it drifts) or camAt(t), drift, fps (how often the 3D is drawn a second), wtRate (how much faster the weather
// goes than the clock), models(t, cam), rocks(t, cam), skyOf(sky), update(t, cam) }, drawn by menuscene.js under the
// film look. Liberties with scale are taken where the truth would be a few pixels (a companion star brought in, a
// moon enlarged); each is said where it's taken.
import { systemScene, v3, stationFrame, fromStation, PADS, STATION, rotate, atLatLon } from './world3d.js';
import { MW1_SEED } from '../space/world.js';
import { FOCAL } from '../render/celestial.js';
import { hash } from '../render/gfx.js';
import { CLASSES } from './traffic.js';
import { aimed, placed, rayAt, driftOf, solScene, ortho } from './menustages.js';
import { hasFauna, faunaNear, faunaPop, faunaRng, altForBar } from './fauna.js';
import { weatherOf } from './atmosphere.js';
import { mavisAt } from '../space/authored.js';
import { QUIET, planeBasis, COMP_A } from './accretion.js';

const D2R = Math.PI / 180;
const cls = (id) => CLASSES.find((c) => c.id === id);
/** A model's frame: its starboard (the mesh's +y) to the right of the view, r = f × u, as the flight's own (craft.js's ortho); flipped, the hulls were seen as in a mirror. */
const mframe = (f, u) => { const o = ortho(f, u); return { f: o.f, r: o.r, u: o.u }; };
/** A ship model at p facing f with up u, drawn as an npc of a class. */
const npc = (id, c, p, f, u, extra = {}) => ({ id, mesh: 'npc', cls: cls(c), p, ...mframe(f, u), thrust: 0.2, ...extra });

// ───────── 6: Sagittarius A* ─────────
/**
 * The galaxy's central black hole (the game's own system 'real:sagittarius-a', its hole a lens), the camera some 900,000
 * km out so the lens is forty-odd pixels across, on the picture's right; behind it a core's crowd of stars (2,600
 * more stars than the catalog gives the game's sky, put across the view as a core's would crowd it) and a hot disk of
 * gas turning about it, tilted nearly edge-on, which the lens bends up over and under the shadow as it does the stars
 * (menurender.js). A ship of the game's own, a hundred and forty meters of it, hangs a couple of km from the camera,
 * lower right of the hole, to say how big nothing here is (it's in front of the lens, not bent by it).
 */
export const SGRA_SHOT = { L: 46, at: [222, 84], yaw: 0.0, pitch: 0.0, tilt: 5, roll: -12, ship: { at: [270, 136], km: 0.8 }, disk: { r0: 0.6, r1: 2.9, gain: 1.15, spin: 0.6 } };
export function stageSgrA(space, S = SGRA_SHOT) {
  const scene = systemScene(MW1_SEED, 'real:sagittarius-a', space, 0);
  scene.wlead = 0; scene.stations = []; scene.station = null; scene.bases = [];
  const star = scene.star;
  scene.bodies = [star]; scene.byId = { star };
  const rs3000 = 2.95 * (star.b.mass || 10) * 3000, dist = rs3000 / Math.tan(S.L / FOCAL);
  const o0 = aimed([0, 1, 0.12], [0, 0, 1], S.yaw, S.pitch);
  const base = placed(star.c, o0, S.at, dist);
  // the disk's plane: its normal tipped from the picture's up toward the camera, turned by roll
  const t = S.tilt * D2R, rr = S.roll * D2R;
  const up2 = v3.add(v3.mul(base.u, Math.cos(rr)), v3.mul(base.r, Math.sin(rr)));
  star.disk = { ...S.disk, n: v3.norm(v3.sub(v3.mul(up2, Math.cos(t)), v3.mul(base.f, Math.sin(t)))) };
  const shipAt = v3.add(base.p, v3.mul(rayAt(base, S.ship.at), S.ship.km));
  const shipAxis = v3.norm(v3.add(v3.add(v3.mul(base.f, -0.85), v3.mul(base.r, 0.5)), v3.mul(base.u, 0.18)));
  return {
    id: 'sgra', seed: MW1_SEED, scene, st: null, base, fps: 10, wt0: 0, wtRate: 1,
    // the camera sweeps a few degrees round the hole and back, the ship (flying with it) keeping its place on the picture
    camAt(t) {
      const a = 0.05 * Math.sin((2 * Math.PI * t) / 120), c = Math.cos(a), s = Math.sin(a);
      const rot = (v) => v3.add(v3.mul(v, c), v3.mul(v3.cross(base.u, v), s));
      const f = rot(base.f), r = rot(base.r), p = v3.sub(star.c, v3.mul(rayAt({ f, r, u: base.u }, S.at), dist));
      return { p, f, r, u: base.u };
    },
    models(t, cam) {
      const sp = v3.add(cam.p, v3.mul(rayAt(cam, S.ship.at), S.ship.km));
      return [{ id: 'ship', mesh: 'ship', p: sp, ...mframe(rot3(cam, shipAxis, base), cam.u), thrust: 0.15, amb: 0.8 }];
    },
    skyOf: crowd,
  };
}
// ───────── 16: a black hole with a thin bright disk ─────────
/**
 * Scene 6's shot again (its stage set: the same galactic-center system for the crowd of core stars, the ship for scale), with the
 * flight's own disk (accretion.js, traced through the bent light by render.js) in place of scene 6's painted one: the hole's
 * disk a volume (a thin flared slab) whose far side the light bends up over and under the shadow, a thin ring hugging the
 * shadow, the side coming toward us brighter and bluer, streaks and clumps orbiting at Keplerian rates. The hole is not named
 * in the scene and is not meant to be that galaxy's own: a fed stellar-style hole (activity 0.95) with a thin bright disk,
 * which a hole in the middle of a galaxy does not have, so the shot has a disk to show. Seen a little more open than scene
 * 6's, so the lensed far side shows.
 */
export const SGRA_TRUE_SHOT = { L: 42, at: [226, 86], yaw: 0.0, pitch: 0.0, tilt: 9, roll: -14, ship: { at: [272, 138], km: 0.8 }, activity: 0.95 };
export function stageSgrATrue(space, S = SGRA_TRUE_SHOT) {
  const st = stageSgrA(space, { ...SGRA_SHOT, L: S.L, at: S.at, yaw: S.yaw, pitch: S.pitch, tilt: S.tilt, roll: S.roll, ship: S.ship });
  const star = st.scene.star, n = star.disk.n;
  delete star.disk; // (no painted disk: the renderer's own gas)
  star.activity = S.activity; star.diskN = n; star.diskSpin = 1;
  return { ...st, id: 'sgratrue' };
}
// ───────── 17: Sagittarius A* (as observed) ─────────
/**
 * Sagittarius A* as the Event Horizon Telescope and GRAVITY show it, in place of the earlier v3 (the gap-style disk and the
 * ship): Sgr A* feeds on almost nothing (a hot, dim, thick, radiatively inefficient flow, no thin bright disk, no confirmed
 * jet), and the EHT favors a low inclination, so the picture is a ring: the shadow, a thin photon ring, a crescent brighter
 * on the side turning toward us (Doppler beaming), the soft haze of the flow round it (accretion.js style 'observed': the
 * gas's normal is kept 15 to 40 degrees off the line of sight, whichever way the shot's tilt would have it). Now and then
 * (every 44 s, for 19) a hot spot, a faint brightening blob, circles near the innermost stable orbit, as GRAVITY's flares
 * did every 30 to 70 minutes (sped up some 140 times for the menu). No jet, no ship: the same crowd of core stars. The
 * scene's id stays sgratruegap (scenes 6 and 16, the originals, are as they were). Liberties: the flare's pace; the
 * ring's size, 5 rs across the shadow, drawn as large as the lens is (the same writ-large lens as the other scenes).
 */
export const SGRA_OBSERVED_SHOT = { ...SGRA_TRUE_SHOT, L: 50, at: [228, 92], tilt: 30, roll: -25, activity: QUIET };
export function stageSgrATrueGap(space, S = SGRA_OBSERVED_SHOT) {
  const st = stageSgrATrue(space, S);
  st.scene.star.diskStyle = 'observed';
  return { ...st, id: 'sgratruegap', models: () => [] };
}
// ───────── 18: a feeding black hole ─────────
/**
 * A stellar black hole being fed by its companion star (the flight's 'feeding' style, accretion.js): a huge thick disk, 20-odd
 * rs across, turbulent and streaky along the orbit, white-hot at the hole and orange farther out, one side much brighter
 * (Doppler beaming); the far side arching over and under the shadow, a thin photon ring; every few seconds a plasma flare,
 * a blue-white plume or arch, erupts off the surface, rises, turns with the disk and fades; two narrow jets along the spin
 * axis, bent over the shadow's rim by the same lens (JETS in accretion.js, st.jets = false for none). And the companion
 * itself, an orange giant swollen to fill its Roche lobe, up and to the left of the hole: a limb-darkened disc pulled into a
 * teardrop toward the hole, a thin bright stream of gas leaving its inner tip (L1), curving along a ballistic arc and heating
 * from orange to white as it falls, with clumps running in along it, to strike the disk's outer edge in a hot spot. All of it
 * is traced through the hole's bent light with the gas (accretion.js companionView, traceRay), so the lens arches the stream
 * over the shadow as it does the disk. The star rocks 10 degrees each way about its place every three minutes (its pair's orbit would take
 * a little over ten, round and round: the rocking has it keep the picture, at the same pace of a few hundredths of a radian a second). The small planet of the earlier scene is gone: nothing survives so close
 * to a star being eaten, and the picture is the star's now (menurender.js planetAt and star.menuPlanet remain for a stage
 * that wants one). Liberties: the star's size and nearness (it is 42 rs from the hole here, with a lobe 7 rs across: a real
 * pair this close would orbit in minutes), the tilt (28 degrees, more open than the old scene's, so the star and the stream
 * show above the disk) and the size of the lens, as in the other scenes.
 */
export const FEEDING_SHOT = { L: 21, at: [250, 110], tilt: 30, roll: -10, activity: 0.92, planet: null, comp: { Rs: 6.2, color: [1, 0.72, 0.4], want: [-0.75, 0.6], amp: 1.15, swing: [0.18, 180] } };
export function stageFeeding(space, S = FEEDING_SHOT) {
  const st = stageSgrA(space, { ...SGRA_SHOT, L: S.L, at: S.at, tilt: S.tilt, roll: S.roll });
  const star = st.scene.star, n = star.disk.n;
  delete star.disk;
  star.activity = S.activity; star.diskN = n; star.diskSpin = 1; star.diskStyle = 'feeding';
  if (S.planet) star.menuPlanet = S.planet;
  if (S.comp) {
    // the star's angle in the disk's plane: the one that puts it where the shot wants it on the picture (want: right, up; unit)
    const [p1, p2] = planeBasis(n), B = st.base, w = S.comp.want;
    let best = 0, bd = 1e9;
    for (let k = 0; k < 720; k++) {
      const an = (k * Math.PI) / 360, u = v3.add(v3.mul(p1, Math.cos(an)), v3.mul(p2, Math.sin(an))), d = Math.hypot(v3.dot(u, B.r) - w[0], v3.dot(u, B.u) - w[1]);
      if (d < bd) { bd = d; best = an; }
    }
    star.menuCompanion = { cls: 'K', a: COMP_A, Rs: S.comp.Rs, color: S.comp.color, amp: S.comp.amp, ang: best, swing: S.comp.swing };
  }
  return { ...st, id: 'feeding', models: () => [] };
}
const rot3 = (cam, axis, base) => v3.add(v3.add(v3.mul(cam.f, v3.dot(axis, base.f)), v3.mul(cam.r, v3.dot(axis, base.r))), v3.mul(cam.u, v3.dot(axis, base.u)));
/** The sky with a core's crowd in it: thousands more stars, warm and thick, brighter toward the middle of the view. */
function crowd(sky) {
  const stars = sky.stars.slice(), N = 3600;
  const pal = [[255, 232, 200], [255, 210, 160], [255, 190, 130], [240, 235, 255], [255, 245, 225], [255, 170, 120]];
  for (let i = 0; i < N; i++) {
    const az = Math.PI / 2 + (hash(i, 1, 6001) - 0.5) * 2.6, el = 0.12 + (hash(i, 2, 6001) - 0.5) * 1.5;
    const u = hash(i, 3, 6001);
    stars.push({ az, el, m: 2.6 + 4.2 * Math.pow(u, 0.55), c: pal[Math.floor(hash(i, 4, 6001) * pal.length)], id: `crowd:${i}`, pulsar: false });
  }
  return { ...sky, stars, nebulae: [], asterisms: [] };
}


/** A station of our own at c (km), its axis (unit) and turn (rad): the menu's, as menuscene.js and menustages.js make theirs. */
const station = (type, c, axis, host, spin = 0.4) => ({ id: 'stn:menu', name: '', type, host, off: [0, 0, 0], c, axis: v3.norm(axis), spin, rate: STATION.spin });
/** Only these stations in the scene (the first is the one the lamps are drawn for). */
const only = (scene, ...sts) => { scene.stations = sts; scene.station = sts[0] || null; scene.bases = []; };
/** A frame of directions in a camera's terms, as a world vector: x right, y forward, z up. */
const camDir = (b, q) => v3.norm(v3.add(v3.add(v3.mul(b.r, q[0]), v3.mul(b.f, q[1])), v3.mul(b.u, q[2])));

// ───────── 7: a station at a black hole ─────────
/**
 * A generated black hole (mw1:-6.-5.1.14, a stellar one: 11 solar masses), the camera 570,000 km out so the lens is forty
 * pixels across, on the right; no disk, a sparse field of stars behind, and a companion star far behind the hole on the
 * picture's upper right, which the lens bends into a bright arc and a faint one (the hole is moved off the system's origin,
 * where the companion, the system's only light, stands: so the station and the ships are lit by it, from the upper right).
 * A ring station with pylons hangs 22 km from the camera in front of the lens.
 */
export const BH_SHOT = { id: 'mw1:-6.-5.1.14', L: 50, at: [198, 94], hole: [0.07, 1, 0.02], comp: { at: [236, 50], km: 4.2e7, R: 1.8e6, color: '#ffb778' }, st: { at: [240, 128], D: 21, axis: [0.55, -0.7, 0.35], type: 'pylons', spin: 0.9 } };
export function stageBlackHole(space, S = BH_SHOT) {
  const scene = systemScene(MW1_SEED, S.id, space, 0);
  scene.wlead = 0; scene.bases = [];
  const hole = scene.star, rs3000 = 2.95 * (hole.b.mass || 10) * 3000, dist = rs3000 / Math.tan(S.L / FOCAL);
  const o0 = aimed(S.hole, [0, 0, 1]);
  // the camera first, the hole on pixel `at` dist km out; then the companion put at the system's origin
  const base = placed([0, 0, 0], o0, S.at, dist);
  hole.c = [0, 0, 0];
  const compC = v3.add(base.p, v3.mul(rayAt(base, S.comp.at), S.comp.km));
  // (everything shifted so the companion is at the origin: the light of the scene)
  const shift = (q) => v3.sub(q, compC);
  hole.c = shift(hole.c); base.p = shift(base.p);
  const comp = { ...hole, id: 'comp', name: 'Companion', b: { cls: 'K', label: 'K star', color: S.comp.color, heat: 0, rate: 0, tempK: 4400, mass: 0.8, radius: 1, lum: 0.3, type: 'K' }, c: [0, 0, 0], R: S.comp.R, disk: null, scoopable: false };
  scene.bodies = [hole, comp]; scene.byId = { star: hole, comp };
  const stC = v3.add(base.p, v3.mul(rayAt(base, S.st.at), S.st.D));
  const axis = camDir(base, S.st.axis);
  const st = station(S.st.type, stC, axis, 'star', S.st.spin);
  only(scene, st);
  return { id: 'blackhole', seed: MW1_SEED, scene, st, base, drift: driftOf(S.st.D, 1.3), fps: 10, wt0: 0, wtRate: 1 };
}

// ───────── 8: above Saturn's rings ─────────
/**
 * Saturn from out past its rings, 10,000 km over their plane (a camera a few degrees above the plane of the rings, lit
 * side up), looking in toward the planet across the real rings (data/sol.json's: the C, B, Cassini Division, A, the
 * Encke gap), swept from the lower left foreground in toward the globe, the planet's shadow across them. A refinery
 * orb 18 km from the camera hangs over them (liberty: it is thousands of km up, not "just above": the ring plane under
 * it is the real one, the rest being the same picture).
 */
export const SATURN_SHOT = { r: 3.0, h: 21000, az: 34, yaw: -0.3, pitch: 0.12, up: 1, st: { at: [176, 138], D: 20, axis: [0.8, -0.45, 0.25], type: 'orb', spin: 0.5 } };
export function stageSaturn(space, S = SATURN_SHOT) {
  const { scene } = solScene(space, 0, null);
  const Sa = scene.byId.saturn, [e1, e2, ax] = Sa.basis;
  const sunDir = v3.norm(v3.mul(Sa.c, -1)), sgn = v3.dot(sunDir, ax) >= 0 ? 1 : -1;
  // the camera's way round: az degrees from the Sun's side, in the ring plane
  const s0 = v3.norm(v3.sub(sunDir, v3.mul(ax, v3.dot(sunDir, ax)))), s1 = v3.cross(ax, s0), a = S.az * D2R;
  const out = v3.add(v3.mul(s0, Math.cos(a)), v3.mul(s1, Math.sin(a)));
  const p = v3.add(Sa.c, v3.add(v3.mul(out, Sa.R * S.r), v3.mul(ax, sgn * S.h)));
  const o = aimed(v3.sub(Sa.c, p), v3.mul(ax, sgn), S.yaw, S.pitch);
  const base = { p, f: o.f, r: o.r, u: o.u };
  const c = v3.add(p, v3.mul(rayAt(base, S.st.at), S.st.D));
  const st = station(S.st.type, c, camDir(base, S.st.axis), 'saturn', S.st.spin);
  only(scene, st);
  return { id: 'saturn', seed: MW1_SEED, scene, st, base, drift: { period: 120, side: 0.45, rise: 0.12, dolly: 0.7, pan: 0.01 }, fps: 12, wt0: 0 };
}

// ───────── 9: the deep of Mavis 1102 ─────────
/**
 * Mavis 1102's giant a hundred kilometers under the 1-bar level (about 10 bar: the Knockbells' band) in the white spot's
 * storm: the dark of the lower deck, the cloud lit from inside by the lightning (src/flight/lightning.js: the storm's
 * bolts, as the flight has them) now and then, and Knockbells (their own green glow, render.js faunaGlow) hanging in
 * three groups round the camera, nearer than they'd spawn in the flight (a liberty: the flight keeps them a few km off).
 */
export const DEEP_SHOT = { bar: 11, lat: 0.272, lon: 0.8, yaw: -0.25, pitch: 0.05, groups: [[135, 60, 8, 5], [230, -90, 30, 4], [110, -70, -20, 4], [300, 150, -10, 5], [180, 5, 25, 4], [70, 20, -30, 3], [420, -20, 10, 5]], seed: 11 };
export function stageMavisDeep(space, S = DEEP_SHOT) {
  const at = mavisAt(MW1_SEED, space);
  const scene = systemScene(MW1_SEED, at.systemId, space, 0);
  scene.wlead = 0; scene.stations = []; scene.station = null; scene.bases = [];
  const giant = scene.bodies.find(hasFauna), W = weatherOf(giant);
  const alt = altForBar(giant, S.bar, S.lat, S.lon);
  const nb = atLatLon(giant, S.lat, S.lon), ax = giant.axis;
  const toW = (q) => rotate(q, ax, giant.spin);
  const pFixed = v3.mul(nb, giant.R + alt), p = v3.add(giant.c, toW(pFixed));
  const up = v3.norm(toW(nb));
  const east = v3.norm(v3.cross(ax, up)), north = v3.cross(up, east);
  const o = aimed(v3.add(v3.mul(east, 1), v3.mul(north, 0.25)), up, S.yaw, S.pitch);
  const base = { p, f: o.f, r: o.r, u: o.u };
  // the Knockbell groups, in the camera's terms (m ahead, right, up), as the fauna spawner makes them
  const pop = faunaPop(faunaRng(S.seed));
  pop.body = giant.id;
  const fixed = (q) => rotate(v3.sub(q, giant.c), ax, -giant.spin);
  S.groups.forEach((g, i) => {
    const w = v3.add(p, v3.mul(v3.add(v3.add(v3.mul(base.f, g[0]), v3.mul(base.r, g[1])), v3.mul(base.u, g[2])), 0.001));
    const P = fixed(w), n = v3.norm(P);
    pop.groups.push({ id: `knockbell:r${i}`, sp: 'knockbell', size: g[3], seed: 4001 + i * 77, roam: { P0: P, v: v3.mul(v3.norm(v3.cross(n, [0, 0, 1])), 0.0012), t0: 0, alt0: v3.len(P) - giant.R, bob: null } });
  });
  return {
    id: 'mavisdeep', seed: MW1_SEED, scene, st: null, giant, base, drift: { period: 120, side: 0.04, rise: 0.012, dolly: 0.05, pan: 0.015 }, fps: 8, wt0: 0, wtRate: 1, pop, shot: S,
    models(t, cam) {
      const out = [];
      for (const m of faunaNear(scene, giant, fixed(cam.p), t, scene.seed, scene.mt, pop)) out.push({ id: `fauna:${m.id}`, mesh: 'fauna', sp: m.sp, p: m.p, f: m.f, r: m.r, u: m.u, frame: m.frame, amb: 0.35 });
      return out;
    },
  };
}

// ───────── 10: an asteroid belt outpost ─────────
/**
 * Sol's main belt, 2.7 AU from the Sun: a hollowed-rock base (stationtypes.js 'rock') among some two hundred drifting
 * rocks of every size from a few meters to a few hundred, a Barrow (86 m of miner) three-quarters of a km from it
 * working a rock with its laser, and the Sun a point of light at the right edge of the picture.
 */
export const BELT_SHOT = { au: 2.7, yaw: 0.0, D: 15, at: [214, 92], axis: [0.35, -0.8, 0.3], sunAt: [300, 26], ship: { at: [128, 126], D: 1.0 } };
export function stageBelt(space, S = BELT_SHOT) {
  const { scene } = solScene(space, 0, null);
  const Rb = S.au * 1.496e8;
  // the Sun at pixel sunAt: the camera looks that far off the Sun's direction
  const dir = [0.8, 0.6, 0.0], toSun = v3.mul(v3.norm(dir), -1);
  const o0 = aimed(toSun, [0, 0, 1]);
  const sunRay = v3.norm(v3.add(v3.add(o0.f, v3.mul(o0.r, (S.sunAt[0] - 160) / FOCAL)), v3.mul(o0.u, -(S.sunAt[1] - 90) / FOCAL)));
  // (the camera frame whose ray through sunAt runs toward the Sun: the frame o0 turned the other way by that angle)
  const o = aimed(v3.sub(o0.f, v3.sub(sunRay, o0.f)), [0, 0, 1]);
  const base0 = { f: o.f, r: o.r, u: o.u };
  const C = v3.mul(v3.norm(dir), Rb);
  const base = { p: C, ...base0 };
  const c = v3.add(C, v3.mul(rayAt(base, S.at), S.D));
  const st = station('rock', c, camDir(base, S.axis), 'star', 0.2);
  st.rate = STATION.spin * 0.4;
  only(scene, st);
  // the rocks: round the station out to 7 km, mostly small; each drifting its own slow way
  const rocks = [];
  for (let i = 0; i < 260; i++) {
    const h = (k) => hash(i, k, 7100), big = h(4) ** 3.4;
    const q = [(h(1) - 0.5) * 52, (h(2) - 0.5) * 28, (h(3) - 0.5) * 36];
    const r = 0.004 + 0.38 * big;
    const pos = v3.add(c, v3.add(v3.add(v3.mul(base.r, q[0]), v3.mul(base.f, q[1] * 0.9 + 0.5)), v3.mul(base.u, q[2])));
    if (v3.len(v3.sub(pos, c)) < 5.5) continue; // (the station's own hull and its room)
    const dv = [(h(5) - 0.5) * 0.004, (h(6) - 0.5) * 0.004, (h(7) - 0.5) * 0.004];
    rocks.push({ p0: pos, v: dv, r, seed: Math.floor(h(8) * 1e6), tint: [150 + 40 * h(9), 138 + 30 * h(9), 120 + 20 * h(9)] });
  }
  // the miner's rock: one of the big ones near the ship
  const shipP = v3.add(C, v3.mul(rayAt(base, S.ship.at), S.ship.D));
  const target = { p0: v3.add(shipP, v3.mul(v3.add(v3.mul(base.r, 0.34), v3.add(v3.mul(base.f, 0.2), v3.mul(base.u, 0.0))), 0.9)), v: [0, 0, 0], r: 0.1, seed: 4242, tint: [168, 150, 128] };
  rocks.push(target);
  return {
    id: 'belt', seed: MW1_SEED, scene, st, base, drift: driftOf(S.D, 1.5), fps: 12, wt0: 0, wtRate: 1,
    rocks: (t) => rocks.map((k) => ({ p: v3.add(k.p0, v3.mul(k.v, t)), r: k.r, seed: k.seed, tint: k.tint })),
    models: (t, cam) => [npc('miner', 'barrow', v3.add(shipP, v3.mul(base.u, 0.003 * Math.sin(t * 0.3))), v3.norm(v3.sub(target.p0, shipP)), base.u, { thrust: 0.12, amb: 0.5 })],
    beams: (t) => (Math.sin(t * 1.7) > -0.3 ? [{ from: v3.add(shipP, v3.mul(v3.norm(v3.sub(target.p0, shipP)), 0.04)), to: v3.sub(target.p0, v3.mul(v3.norm(v3.sub(target.p0, shipP)), target.r * 0.9)), c: [255, 90, 60], hit: true }] : []),
  };
}

// ───────── 11: Sirius ─────────
/**
 * Sirius A (data's own: an A1 star, 1.7 solar radii) filling the right of the picture, brilliant white, a spire station
 * 14 km from the camera against its face, a silhouette, its lamps the only light on it. Sirius B, the white dwarf, is
 * brought in (liberty: it is 20 AU from A; here a few tenths of an AU) as a blue-white point with its glow, lower right,
 * each bright out of all proportion to what the star's light would give a 12,000 km dwarf.
 */
export const SIRIUS_SHOT = { dA: 7.4e6, at: [236, 82], yaw: 0.0, st: { at: [218, 96], D: 13, axis: [0.75, -0.35, 0.2], type: 'spire', spin: 1.2 }, comp: { at: [292, 138], km: 2.6e7, R: 40000, color: '#cfe0ff' } };
export function stageSirius(space, S = SIRIUS_SHOT) {
  const scene = systemScene(MW1_SEED, 'real:sirius', space, 0);
  scene.wlead = 0; scene.bases = [];
  const A = scene.star;
  scene.bodies = [A]; scene.byId = { star: A };
  const o0 = aimed([0.3, 1, 0.05], [0, 0, 1], S.yaw, 0);
  const base = placed(A.c, o0, S.at, S.dA);
  const comp = { ...A, id: 'comp', name: 'Sirius B', b: { cls: 'D', label: 'white dwarf', color: S.comp.color, heat: 0, rate: 0, tempK: 25000, mass: 1, radius: 0.0001, lum: 0.03, type: 'D' }, c: v3.add(base.p, v3.mul(rayAt(base, S.comp.at), S.comp.km)), R: S.comp.R, scoopable: false };
  scene.bodies = [A, comp]; scene.byId = { star: A, comp };
  const c = v3.add(base.p, v3.mul(rayAt(base, S.st.at), S.st.D));
  const st = station(S.st.type, c, camDir(base, S.st.axis), 'star', S.st.spin);
  only(scene, st);
  return { id: 'sirius', seed: MW1_SEED, scene, st, base, drift: driftOf(S.st.D, 1.2), fps: 12, wt0: 0, wtRate: 1 };
}

// ───────── 12: a ship in a hangar ─────────
/**
 * The inside of a drum station's hangar (the game's: an octagonal prism 880 m long, 660 across, a pad on every face),
 * the survey ship on the large pad in the floor at the back, two other ships on pads round the walls, and the camera
 * circling the ship at some 160 m, a little above it, the way a docked player's camera might.
 */
export const HANGAR_SHOT = { pad: 1, orbit: [135, 150], height: 34, look: 12, period: 120, others: [[10, 'mule'], [24, 'tern'], [17, 'wren']] };
export function stageHangar(space, S = HANGAR_SHOT) {
  const { scene } = solScene(space, 29224800, 'earth');
  const E = scene.byId.earth;
  const st0 = station('drum', v3.add(E.c, [7000, 3000, 800]), [1, 0.3, 0.1], 'earth', 0.3);
  st0.rate = STATION.spin;
  only(scene, st0);
  const pad = PADS.find((q) => q.n === S.pad);
  const sc = scene;
  const Wd = (fr, d) => v3.add(v3.add(v3.mul(fr.f, d[0]), v3.mul(fr.r, d[1])), v3.mul(fr.u, d[2]));
  const mid = [pad.c[0], pad.c[1], pad.c[2]];
  return {
    id: 'hangar', seed: MW1_SEED, scene: sc, st: null, base: { p: st0.c, f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] }, fps: 8, wt0: 0, wtRate: 1,
    camAt(t) {
      const fr = stationFrame(st0, t), a = (2 * Math.PI * t) / S.period + 0.5, c = Math.cos(a), sn = Math.sin(a);
      // (round the ship, a little above it, higher over its tail, where the back wall is close)
      const q = [Math.max(-448, mid[0] + S.orbit[0] * c), mid[1] + S.orbit[1] * sn, mid[2] + pad.up[2] * (S.height + 95 * (1 - c) / 2)];
      const look = [mid[0] + 5, mid[1], mid[2] + pad.up[2] * S.look];
      const p = fromStation(fr, q), f = v3.norm(Wd(fr, v3.sub(look, q))), u = Wd(fr, pad.up);
      return { p, ...ortho(f, u) };
    },
    models(t) {
      const fr = stationFrame(st0, t), out = [];
      const put = (id, q, up, extra) => out.push({ id, p: fromStation(fr, q), ...mframe(Wd(fr, [1, 0, 0]), Wd(fr, up)), fr: { kind: 'station' }, gearDown: true, thrust: 0, ...extra });
      put('ship', [mid[0], mid[1], mid[2] + pad.up[2] * 14], pad.up, { mesh: 'ship', amb: 0.4 });
      S.others.forEach(([n, c], i) => { const q = PADS.find((x) => x.n === n), k = cls(c); put(`npc:${i}`, [q.c[0], q.c[1] + q.up[1] * (k.hgt / 2 + 2), q.c[2] + q.up[2] * (k.hgt / 2 + 2)], q.up, { mesh: 'npc', cls: k, amb: 0.8 }); });
      return out;
    },
  };
}

// ───────── 13: Jupiter and Io ─────────
/**
 * Jupiter (its own banded face, the Great Red Spot, drawn three times its size) 560,000 km out with Io, enlarged to
 * 3.5 times, crossing in front of it left to right (it takes some 160 seconds to cross the picture, and is already near the planet's limb as the scene begins), a
 * habitat cylinder 38 km from the camera low on the right.
 */
export const JUPITER_SHOT = { dJ: 5.6e5, jK: 3, ioK: 3.5, ioD: 1.45e5, at: [214, 84], az: 52, st: { at: [262, 144], D: 38, axis: [0.8, -0.3, 0.45], type: 'cylinder', spin: 0.3 }, period: 160, start: 66 };
export function stageJupiter(space, S = JUPITER_SHOT) {
  const { scene } = solScene(space, 0, null);
  const J = scene.byId.jupiter, Io = scene.byId.io;
  J.R *= S.jK; Io.R *= S.ioK;
  const sun = v3.norm(v3.mul(J.c, -1)), s1 = v3.norm(v3.cross(sun, [0, 0, 1])), a = S.az * D2R;
  const dir = v3.add(v3.mul(sun, Math.cos(a)), v3.mul(s1, Math.sin(a))); // from Jupiter toward the camera
  const o0 = aimed(v3.mul(dir, -1), [0, 0, 1], 0, 0);
  const base = placed(J.c, o0, S.at, S.dJ);
  const c = v3.add(base.p, v3.mul(rayAt(base, S.st.at), S.st.D));
  const st = station(S.st.type, c, camDir(base, S.st.axis), 'jupiter', S.st.spin);
  only(scene, st);
  const ioAt = (t) => [-30 + 380 * (((t + S.start) % S.period) / S.period), 80 + 10 * Math.sin(t * 0.02)];
  return {
    id: 'jupiter', seed: MW1_SEED, scene, st, base, drift: driftOf(S.st.D, 1.2), fps: 12, wt0: 0, wtRate: 40,
    update(t, cam) { const q = ioAt(t); Io.c = v3.add(cam.p, v3.mul(rayAt(cam, q), S.ioD)); },
  };
}

// ───────── 14: a drum station and its traffic ─────────
/**
 * Luna's own drum station (data/sol.json's, 'stn:real:sol:luna'), the camera 3.5 km out along its axis and a little to the side,
 * looking in at the slot, Luna's gray globe behind it; ships queue along the axis out toward the camera, each in
 * its turn flying in down the slot (turning with the drum, as the game's traffic does), a new one dropping in at the
 * back of the line, with a flash, every twenty seconds.
 */
export const DRUM_SHOT = { mt: 885600, cam: [4300, 1000, 380], look: [330, 0, 0], yaw: -0.2, ships: ['mule', 'heron', 'barrow', 'courser', 'tern'], period: 100 };
export function stageDrum(space, S = DRUM_SHOT) {
  const { scene, st } = solScene(space, S.mt, 'luna');
  const M = scene.byId.luna;
  // the camera: out along the station's axis (the way its slot faces) and to the side, looking back at it
  // the camera: beside the queue, out along the axis, looking in at the slot (the camera's place from the station at its start)
  const fr0 = stationFrame(st, 0), W0 = (q) => fromStation(fr0, q);
  const p0 = W0(S.cam), o = aimed(v3.sub(W0(S.look), p0), fr0.u, S.yaw, 0);
  const base = { p: p0, f: o.f, r: o.r, u: o.u };
  const N = S.ships.length, gap = S.period / N, XL = [-250, 700, 1450, 2200, 2950, 3700];
  return {
    id: 'drum', seed: MW1_SEED, scene, st, base, drift: { period: 120, side: 0.09, rise: 0.03, dolly: 0.15, pan: 0.012 }, fps: 12, wt0: 0, wtRate: 1,
    models(t) {
      const fr = stationFrame(st, t), out = [], W = (q) => fromStation(fr, q), Wd = (d) => v3.add(v3.add(v3.mul(fr.f, d[0]), v3.mul(fr.r, d[1])), v3.mul(fr.u, d[2]));
      for (let i = 0; i < N; i++) {
        // each ship goes round the line: waits at one place after another toward the slot, then in; the clock is its own
        const u = (((t / gap + i) % N) + N) % N; // 0 at the back of the line, N at the slot
        const k = Math.min(N - 1e-6, u), j = Math.floor(k), f = k - j;
        const ease = f * f * (3 - 2 * f), hold = Math.min(1, f * 1.0);
        let x;
        if (j < N - 1) x = XL[N - 1 - j] + (XL[N - 2 - j] - XL[N - 1 - j]) * ease; // (to the next place in line)
        else x = XL[0] + (-250 - XL[0]) * ease; // (the one at the front: into the slot)
        const into = Math.max(0, Math.min(1, (700 - x) / 500)), flash = u < 0.04 ? 1 - u / 0.04 : 0;
        const sx = 120 * Math.sin(i * 2.1) * (1 - into), sz = 40 * Math.cos(i * 1.3) * (1 - into);
        if (x < -120) continue;
        const q = [x, sx, sz];
        out.push({ id: `q:${i}`, mesh: 'npc', cls: cls(S.ships[i]), p: W(q), ...mframe(Wd([-1, 0, 0]), Wd([0, 0, 1])), thrust: 0.25 + 0.5 * (1 - into) * (f > 0.7 ? 1 : 0), flash });
      }
      return out;
    },
  };
}

// ───────── 15: Earth eclipsing the Sun ─────────
/**
 * Sol from 26,000 km behind Earth (the side away from the Sun): Earth a dark disc 56 pixels in radius with the Sun
 * hidden behind it, a thin ring of sunlight through its air round it, brightest on the Sun's side and reddest at its
 * very edge (menurender.js lays it: the flight's worlds give nothing round a disc whose Sun is behind it); a ring station
 * with pylons, silhouetted 22 km from the camera across the ring's brightest arc, its own lamps the only light on it.
 */
export const ECLIPSE_SHOT = { mt: 29224800, dE: 26000, at: [214, 88], sunOff: [-0.028, -0.026], st: { at: [248, 56], D: 24, axis: [0.45, -0.75, 0.3], type: 'pylons', spin: 0.7 } };
export function stageEclipse(space, S = ECLIPSE_SHOT) {
  const { scene } = solScene(space, S.mt, null);
  const E = scene.byId.earth, sun = v3.norm(v3.mul(E.c, -1));
  const b0 = aimed(sun, [0, 0, 1]);
  const e = v3.norm(v3.add(sun, v3.add(v3.mul(b0.r, S.sunOff[0]), v3.mul(b0.u, S.sunOff[1])))); // camera to Earth
  const f1 = v3.norm(v3.sub(v3.add(e, v3.mul(b0.u, (S.at[1] - 90) / FOCAL)), v3.mul(b0.r, (S.at[0] - 160) / FOCAL)));
  const o = ortho(f1, [0, 0, 1]);
  const base = { p: [0, 0, 0], f: o.f, r: o.r, u: o.u };
  base.p = v3.sub(E.c, v3.mul(rayAt(base, S.at), S.dE));
  const c = v3.add(base.p, v3.mul(rayAt(base, S.st.at), S.st.D));
  const st = station(S.st.type, c, camDir(base, S.st.axis), 'earth', S.st.spin);
  only(scene, st);
  scene.backlit = ['earth'];
  return { id: 'eclipse', seed: MW1_SEED, scene, st, base, drift: { period: 120, side: 0.4, rise: 0.1, dolly: 0.6, pan: 0.006 }, fps: 12, wt0: 0, wtRate: 40 };
}

export const NEW_STAGES = { sgra: stageSgrA, sgratrue: stageSgrATrue, sgratruegap: stageSgrATrueGap, feeding: stageFeeding, blackhole: stageBlackHole, saturn: stageSaturn, mavisdeep: stageMavisDeep, belt: stageBelt, sirius: stageSirius, hangar: stageHangar, jupiter: stageJupiter, drum: stageDrum, eclipse: stageEclipse };
