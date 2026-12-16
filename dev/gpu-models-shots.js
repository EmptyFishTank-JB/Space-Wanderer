// The models' parity shots (dev/gpu-parity.html, tools/gpu-parity.mjs models; the benchmark's cases too): scenes with
// ships, stations, rocks and the rover, each a function from the clock to the flight renderer's frame options, built from
// the game's own code and data (Sol, the menu scenes' stages). Nothing here is 320 x 180: a shot is drawn at any render
// scale by the page. A shot: { name, why, opts(t) -> frame options without post (the page adds the graphics settings),
// t (its clock), scene }.
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { systemScene, advance, v3, groundUnder, fromBody } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';
import { skyFor } from '../src/render/sky.js';
import { stageOf } from '../src/flight/menustages.js';
import { CLASSES } from '../src/flight/traffic.js';
import { relicFrame } from '../src/flight/charon.js';
import { speedMeshOf } from '../src/flight/speedermesh.js';

const D2R = Math.PI / 180;
const cls = (id) => CLASSES.find((c) => c.id === id);

/** Sol, advanced to its start (the scene the parity page's worlds use too). */
function sol(data) {
  const s = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, s.startMt);
  advance(scene, s.startMt);
  return { scene, sky: skyFor(MW1_SEED, scene.sys, data.space) };
}
/** k radii from a world, phase degrees round from its sunward side, looking past its middle. */
function far(B, id, k, phase, nudge = 0.15) {
  const b = B[id], Ld = v3.norm(v3.mul(b.c, -1)), side = v3.norm(v3.cross(Ld, [0, 0, 1]));
  const dir = v3.norm(v3.add(v3.mul(Ld, Math.cos(phase * D2R)), v3.mul(side, Math.sin(phase * D2R))));
  const p = v3.add(b.c, v3.mul(dir, b.R * k)), fr = ortho(v3.mul(dir, -1), [0, 0, 1]);
  return { p, ...ortho(v3.norm(v3.add(fr.f, v3.mul(fr.r, -nudge))), [0, 0, 1]) };
}
/** A point in the camera's frame (m: right, up, ahead) as world km. */
const ahead = (cam, r, u, f) => v3.add(cam.p, v3.mul(v3.add(v3.add(v3.mul(cam.r, r), v3.mul(cam.u, u)), v3.mul(cam.f, f)), 0.001));
/** A model of a class at a point, nose toward a direction (world), up toward `up`. */
const npc = (id, c, p, dir, up, extra = {}) => ({ id, mesh: 'npc', cls: cls(c), p, ...ortho(dir, up), thrust: 0.7, fr: null, ...extra });
const hash = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** A menu stage's frame options at its clock t: as MenuBackdrop.render builds them (scene, sky, camera, models, rounds). */
function menuOpts(S, sky, t) {
  const cam = S.camAt ? S.camAt(t) : null;
  if (S.update) S.update(t, cam);
  return { scene: S.scene, sky, cam, t, wt: (S.mt0 || 0) + t * (S.wtRate ?? 40), craft: null, models: S.models ? S.models(t, cam) : [], lamps: S.lamps ? S.lamps(t, cam) : [], spots: S.spots ? S.spots(t, cam) : [], rocks: S.rocks ? S.rocks(t, cam) : [], beams: S.beams ? S.beams(t, cam) : [], cockpit: null, orbits: false, figures: false, rounds: S.rounds ? S.rounds(t, cam) : [], impacts: S.impacts ? S.impacts(t, cam) : [], booms: S.booms ? S.booms(t, cam) : [], frameXf: S.frameXf, frameToWorld: (d) => d };
}
async function menuShot(data, name, why, n, t) {
  const { driftCam } = await import('../src/flight/menustages.js');
  const S = stageOf(n - 1, data.space), sky0 = skyFor(S.seed, S.scene.sys, data.space), sky = S.skyOf ? S.skyOf(sky0) : sky0;
  const own = S.camAt, camAt = (tt) => (own ? own.call(S, tt) : driftCam(S, tt));
  S.camAt = camAt;
  return { name, why, t, scene: S.scene, opts: (tt) => menuOpts(S, sky, tt), post: S.post || {} };
}

/** The shots, built (the heavy setup once). */
export async function modelShots(data) {
  const { scene, sky } = sol(data), B = scene.byId, out = [];
  // a station approach with traffic: the drum and its ships (menu scene 14), a few seconds in
  out.push(await menuShot(data, 'stationApproach', 'a drum station and its traffic (menu scene 14): the hull plating by distance, the lamps blinking, ships on their way in and out', 14, 14));
  // docking inside the hangar: the pads (their glyphs unmirrored), the parked ships, the ship on its pad (menu scene 12)
  out.push(await menuShot(data, 'hangar', 'a ship in the hangar (menu scene 12): the pads and their glyphs, the floodlit faces, the ship\'s gear down', 12, 9));
  // the menu's dogfight, seen from beside a wreck (menu scene 21): tracers, a derelict, ships under thrust
  out.push(await menuShot(data, 'menuCombat', 'menu scene 21: a dogfight beside a wreck, tracers, the derelict dark', 21, 31));
  // a ring-rock field: rocks round the eye, near ones shapes, far ones points
  {
    const cam = far(B, 'saturn', 2.6, 40), rocks = [];
    for (let i = 0; i < 90; i++) {
      const d = 25 + 900 * hash(i) ** 2, a = hash(i + 100) * 6.283, e = (hash(i + 200) - 0.5) * 1.6, r = (0.0006 + 0.012 * hash(i + 300) ** 3) * (d > 400 ? 1.4 : 1);
      rocks.push({ p: ahead(cam, d * Math.cos(e) * Math.sin(a) * 0.7, d * Math.sin(e), d * Math.cos(e) * Math.cos(a) * 0.6 + d * 0.5), r, seed: 1000 + i * 37, spin: (hash(i + 400) - 0.5) * 0.4, tint: [150 + 40 * hash(i + 500), 138 + 20 * hash(i + 600), 124] });
    }
    // (a ship among them, for the depth between the two)
    const ship = npc('miner', 'barrow', ahead(cam, 6, -3, 70), v3.add(cam.f, v3.mul(cam.r, 0.3)), cam.u);
    out.push({ name: 'rockField', why: 'a ring-rock field: 90 rocks round the eye (the shapes, the points), a miner among them', t: 12.5, scene, opts: (t) => ({ scene, sky, cam, t, models: [ship], rocks, orbits: false }) });
  }
  // a dogfight with tracers: ships of every class under thrust, one dark, rounds and a flash
  {
    const cam = far(B, 'earth', 3.6, 55), mk = (i, c, r, u, f, extra = {}) => npc(`f${i}`, c, ahead(cam, r, u, f), v3.add(v3.mul(cam.f, -0.4 + 0.2 * i), v3.mul(cam.r, 0.5 - 0.2 * i)), cam.u, extra);
    const models = [mk(0, 'kestrel', -30, 6, 150), mk(1, 'courser', 22, -4, 120, { thrust: 1, flash: 0.35 }), mk(2, 'linnet', 8, 14, 90), mk(3, 'wren', -12, -9, 60), mk(4, 'tern', 40, 20, 220), mk(5, 'mule', -60, 2, 260, { dark: true, thrust: 0 }), mk(6, 'latchwing', 2, -2, 300, { gearDown: false, pose: { gear: false, scoop: true, vector: 0.4, roll: 0.3 } })];
    const rounds = [0, 1, 2, 3, 4, 5].map((i) => ({ p: ahead(cam, -20 + i * 9, 2 - i, 60 + i * 12), d: v3.norm(v3.add(cam.f, v3.mul(cam.r, 0.1 * (i - 2.5)))), len: 0.012, c: i % 2 ? [255, 120, 80] : [120, 200, 255], big: i % 3 === 0 }));
    out.push({ name: 'dogfight', why: 'a dogfight: seven ships (a built hull with its drives swiveled, a derelict), rounds and a hit flash over Earth', t: 12.5, scene, opts: (t) => ({ scene, sky, cam, t, models, rounds, orbits: false }) });
  }
  // racers' opaque canopies in the sun (the glass's gloss, GLASS_SPEC): a grid of four hover racers and a saucer, each turned so that its canopy's facets mirror the star to the eye by a few degrees more or less
  {
    const cam = far(B, 'earth', 3.6, 55), mk = (i, craft, r, u, f, tilt) => {
      const p = ahead(cam, r, u, f), Ld = v3.norm(v3.mul(p, -1)), Vd = v3.norm(v3.sub(cam.p, p)), Hd = v3.norm(v3.add(Ld, Vd));
      const up = v3.norm(v3.add(Hd, v3.mul(cam.r, tilt))), dir = v3.norm(v3.cross(up, cam.f));
      return { id: `canopy${i}`, mesh: 'speeder', craft, tint: i % 5, p, ...ortho(dir, up), fr: null, thrust: 0.4, skip: ['cockpit', 'cabin'] };
    };
    const models = [mk(0, 'hover-racer', -14, 5, 55, -0.12), mk(1, 'hover-racer', 4, 5, 55, 0), mk(2, 'hover-racer', 22, 5, 55, 0.12), mk(3, 'hover-racer', -6, -8, 42, 0.05), mk(4, 'hover-saucer', 16, -8, 46, 0)];
    out.push({ name: 'racerCanopy', why: 'four hover racers and a saucer in sunlight, each with its opaque canopy turned to the star (skip: cockpit, cabin, as a rival beyond the nearest two has them): the glass\'s glint and rim, GLASS_SPEC', t: 12.5, scene, opts: (t) => ({ scene, sky, cam, t, models, orbits: false }) });
  }
  // one racer close, its canopy a good many pixels: the glass alone decides the comparison. Each is turned so that its biggest upward pane's normal is `off` radians from the mirror of the star to the eye (0: the glint at its peak)
  {
    const cam = far(B, 'earth', 3.6, 55), glass = speedMeshOf({ mesh: 'speeder', craft: 'hover-racer', skip: ['cockpit', 'cabin'] }).filter((q) => q.kind === 'glass' && q.n && q.n[2] > 0.3);
    const area = (q) => v3.len(v3.cross(v3.sub(q.pts[1], q.pts[0]), v3.sub(q.pts[2], q.pts[0]))), pane = glass.reduce((a, q) => (area(q) > area(a) ? q : a));
    const turn = (v, ax, a) => v3.add(v3.add(v3.mul(v, Math.cos(a)), v3.mul(v3.cross(ax, v), Math.sin(a))), v3.mul(ax, v3.dot(ax, v) * (1 - Math.cos(a))));
    const mk = (i, r, u, f, off) => {
      const p = ahead(cam, r, u, f), Ld = v3.norm(v3.mul(p, -1)), Vd = v3.norm(v3.sub(cam.p, p)), Hd = v3.norm(v3.add(Ld, Vd));
      const fr0 = ortho(cam.r, cam.u), n0 = v3.add(v3.add(v3.mul(fr0.f, pane.n[0]), v3.mul(fr0.r, pane.n[1])), v3.mul(fr0.u, pane.n[2])); // (the pane's normal in the world with the craft nose to the right)
      const ax = v3.cross(n0, Hd), sa = v3.len(ax), ang = Math.atan2(sa, v3.dot(n0, Hd)), k = sa > 1e-9 ? v3.mul(ax, 1 / sa) : cam.f;
      const pp = v3.norm(v3.cross(Hd, cam.f)), spin = (v) => turn(turn(v, k, ang), pp, off);
      return { id: `close${i}`, mesh: 'speeder', craft: 'hover-racer', tint: 2 + i, p, f: spin(fr0.f), r: spin(fr0.r), u: spin(fr0.u), fr: null, thrust: 0.4, skip: ['cockpit', 'cabin'] };
    };
    const models = [mk(0, -5.5, 1, 17, 0), mk(1, 5.5, 1, 17, 0.3)];
    out.push({ name: 'racerCanopyClose', why: 'a hover racer 17 m off with its big canopy pane on the mirror angle to the star (the glint at its peak), and one turned 17 degrees off it: the glass\'s glint and rim over many pixels (GLASS_SPEC)', t: 12.5, scene, opts: (t) => ({ scene, sky, cam, t, models, orbits: false }) });
  }
  // the rover on a surface (Mars): its wheels turned and rolling, its headlights, the ground drawn by the processor
  {
    const b = B.mars, up = v3.norm([0.3, 0.5, 0.8]), east = v3.norm(v3.cross([0, 0, 1], up)), at = v3.add(b.c, v3.mul(up, b.R)), g = groundUnder(scene, at), surf = v3.add(b.c, v3.mul(up, b.R + g.h + 0.0012));
    const fr = ortho(east, up), rover = { id: 'rover', mesh: 'rover', p: surf, ...fr, roverUtility: 'survey', roverKit: 'cargo', wheelRoll: 0.9, wheelSteer: 0.35, lights: true, gearDown: true, thrust: 0, fr: { kind: 'spin', id: 'mars' } };
    const eye = v3.add(v3.add(surf, v3.mul(up, 0.0035)), v3.add(v3.mul(fr.f, -0.0095), v3.mul(fr.r, 0.0042))), cam = { p: eye, ...ortho(v3.norm(v3.sub(v3.add(surf, v3.mul(up, 0.0016)), eye)), up) };
    out.push({ name: 'rover', why: 'the rover on Mars: six wheels posed (rolling, steered), the cargo kit, its headlamps; the ground and sky by the processor', t: 12.5, scene, opts: (t) => ({ scene, sky, cam, t, models: [rover], lamps: [], orbits: false }) });
  }
  // the DSCF Charon (a placeholder model): dark at 41 AU, its rings turning, a few km off the bow and broadside
  {
    const r = scene.sys.relics[0], fr = relicFrame(r), at = (a, b, c) => v3.add(r.p, v3.add(v3.add(v3.mul(fr.f, a), v3.mul(fr.r, b)), v3.mul(fr.u, c)));
    const charon = { id: 'charon', mesh: 'charon', p: r.p, ...fr, fr: null };
    const eye1 = at(1.5, 1.2, 0.6), c1 = { p: eye1, ...ortho(v3.sub(at(0.05, 0, 0), eye1), fr.u) };
    out.push({ name: 'charonApproach', why: 'the DSCF Charon a few km off the bow: the docking port with its amber, the cone, the rings turning, the spine behind', t: 12.5, scene, opts: (t) => ({ scene, sky, cam: c1, t, models: [charon], orbits: false }) });
    const eye2 = at(0, 0.85, 0.05), c2 = { p: eye2, ...ortho(v3.sub(at(0, 0, 0), eye2), fr.u) };
    out.push({ name: 'charonSide', why: 'the DSCF Charon broadside, starboard: the rings, the spine, the research wing, the radiator panels, the canted drive array', t: 12.5, scene, opts: (t) => ({ scene, sky, cam: c2, t, models: [charon], orbits: false }) });
  }
  void fromBody;
  return out;
}
