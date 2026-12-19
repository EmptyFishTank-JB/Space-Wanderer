// City scale shots (dev/city-scale.html, tools/city-scale-shots.mjs): Port Merrow's street by day and night, seen from the rover's cab, from the ship's seat (landed on a pad), and on foot,
// with the rover, a person and the ship set in it at their real sizes, to compare each view's sense of scale with the city's meters (a lane, a storey, a door, a person, a car).
import { loadData } from '../src/load.js';
import { MW1_SEED } from '../src/space/world.js';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, advance, v3, fromBody } from '../src/flight/world3d.js';
import { ortho, SPEC } from '../src/flight/craft.js';
import { skyFor } from '../src/render/sky.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { gpuDecide, gpuDevice } from '../src/render/gpu/context.js';
import { cityOf, siteHour } from '../src/city/site.js';
import { setConditionsOverride } from '../src/city/conditions.js';
import { ROVER_EYE } from '../src/flight/rover-cab.js';
import { FOV_DEFAULT } from '../src/flight/freecam.js';

const data = await loadData();
const at = mavisAt(MW1_SEED, data.space);
const scene = systemScene(MW1_SEED, at.systemId, data.space, 0);
const sky = skyFor(MW1_SEED, scene.sys, data.space);
const body = scene.byId.pw, site = scene.bases.find((b) => b.city);
const plan = cityOf(body, site);
const canvas = document.getElementById('c'), ctx = canvas.getContext('2d');
const decision = gpuDecide('gpu', location.search);
const rend = new GraphicsRenderer();
setConditionsOverride('clear');

const sunEl = () => v3.dot(fromBody(body, site.nb), v3.norm(v3.mul(body.c, -1)));
function timeFor(want, falling) {
  let best = null;
  for (let mt = 0; mt < 3 * 86400; mt += 240) {
    advance(scene, mt); const a = sunEl(); advance(scene, mt + 240); const b = sunEl();
    if ((b < a) !== falling) continue;
    const err = Math.abs(a - want);
    if (!best || err < best.err) best = { mt, err };
  }
  advance(scene, best.mt);
  return best;
}
const upW = () => fromBody(body, site.nb);
/** A point of the port's frame (x north, y east, z up, m) as world km. */
function world(x, y, z) {
  const up = upW(), f = fromBody(body, site.f), r = fromBody(body, site.r), P0 = v3.add(body.c, v3.mul(up, body.R + site.h));
  return v3.add(P0, v3.mul(v3.add(v3.add(v3.mul(f, x), v3.mul(r, y)), v3.mul(up, z)), 0.001));
}
const dirW = (x, y, z = 0) => v3.norm(v3.add(v3.add(v3.mul(fromBody(body, site.f), x), v3.mul(fromBody(body, site.r), y)), v3.mul(upW(), z)));
const POST = { fog: false, shafts: false, dof: 0, shadows: false, detail: true, gpu: true, frame: true, ground: true };
const FOV = FOV_DEFAULT; // (the game's own lens: horizontal, radians)
/** The camera's pinhole: a port-frame point to the picture's pixels (320 x 180 units), for the numbers beside the pictures. */
function projector(cam) {
  const W = 320, H = 180, focal = W / 2 / Math.tan(FOV / 2);
  return (x, y, z) => { const d = v3.sub(world(x, y, z), cam.p), f = v3.dot(d, cam.f), r = v3.dot(d, cam.r), u = v3.dot(d, cam.u); return f > 0 ? [W / 2 + (focal * r) / f, H / 2 - (focal * u) / f, f * 1000] : null; };
}
/** One frame: `eye`, a look direction, models: [{ mesh, at: [x, y, z], yaw (rad, 0 along +x of the port's frame) }] in the port's frame (m). */
function frame(eye, look, models, opts = {}) {
  const p = world(...eye), cam = { p, ...ortho(v3.norm(v3.add(v3.mul(dirW(1, 0), look[0]), v3.add(v3.mul(dirW(0, 1), look[1]), v3.mul(upW(), look[2])))), upW()) };
  const ms = models.map((m) => {
    const o = ortho(v3.add(v3.mul(dirW(1, 0), Math.cos(m.yaw || 0)), v3.mul(dirW(0, 1), Math.sin(m.yaw || 0))), upW());
    return { id: m.mesh, mesh: m.mesh, p: world(...m.at), f: o.f, r: o.r, u: o.u, fr: null, thrust: 0, roverUtility: 'survey', roverKit: 'empty', ...(m.extra || {}) };
  });
  rend.render(ctx, { scene, sky, cam, t: opts.t ?? 12.5, orbits: false, fov: opts.fov ?? FOV, models: ms, post: { ...POST, ...(window.cityScalePost || {}) } }, 1);
  const s = rend.stats;
  return { cam: { eye, look }, project: projector(cam), frame: s.gpuFrame && { readbacks: s.gpuFrame.readbacks }, city: s.gpuCity };
}
const STREET_Y = 48, LANE_Y = STREET_Y + 4.5; // (the east-west street's middle, and its lane running north)
const CLEAR = SPEC.rover.clear * 1000; // (the rover's origin over the road, m)
const roverAt = (x) => ({ mesh: 'rover', at: [x, LANE_Y, CLEAR], yaw: 0 });
const personAt = (x, y) => ({ mesh: 'settler', at: [x, y, 0], yaw: Math.PI, extra: { suit: [214, 120, 60], frame: 0 } });
const night = () => timeFor(-0.5, true), day = () => timeFor(0.55, true);
let lastProj = null;
const SHOTS = {
  // the rover's cab: its driver's eye (ROVER_EYE over the origin, which rides 1.3 m over the road), the head turned a little down as the game's seat view does
  roverDay: () => { day(); const x = 100; return frame([x + ROVER_EYE[0], LANE_Y, CLEAR + ROVER_EYE[2]], [1, 0, -0.08], [roverAt(x), personAt(x + 38, STREET_Y + 7.4), personAt(x + 44, STREET_Y + 8.2)]); },
  roverNight: () => { night(); const x = 100; return frame([x + ROVER_EYE[0], LANE_Y, CLEAR + ROVER_EYE[2]], [1, 0, -0.08], [roverAt(x), personAt(x + 38, STREET_Y + 7.4), personAt(x + 44, STREET_Y + 8.2)]); },
  // the rover from outside: behind and above, as the chase view stands
  roverChase: () => { day(); const x = 100; return frame([x - 18, LANE_Y, 7], [1, 0, -0.14], [roverAt(x), personAt(x + 12, STREET_Y + 7.4)]); },
  // on foot: the suit's eyes, 1.7 m over the road's sidewalk, the rover parked by the curb a few meters on
  footDay: () => { day(); const x = 100; return frame([x, STREET_Y + 7.4, 0.17 + 1.7], [1, 0.12, -0.02], [roverAt(x + 14), personAt(x + 6, STREET_Y + 7.0)]); },
  footNight: () => { night(); const x = 100; return frame([x, STREET_Y + 7.4, 0.17 + 1.7], [1, 0.12, -0.02], [roverAt(x + 14), personAt(x + 6, STREET_Y + 7.0)]); },
};
window.cityScale = {
  run: (name) => { const r = SHOTS[name](); lastProj = r.project; return { cam: r.cam, frame: r.frame, city: r.city }; },
  /** Pixel (of 320 x 180) and distance (m) of a port-frame point in the last shot. */
  at: (x, y, z) => lastProj && lastProj(x, y, z),
};
// the ship landed on the port's pad (the 28 m Courser, its origin 4 m over the pad): the city seen from its seat (the type's own: 1.25 m over the origin), and the ship seen from the street's end
const pad = (plan.pads && plan.pads[1]) || { x: -100, y: 0, r: 60 }, SHIP = { mesh: 'courser', at: [pad.x, pad.y, 4.0], yaw: 0, extra: { gearDown: true } };
Object.assign(SHOTS, {
  shipSeat: () => { day(); return frame([pad.x + 9.4, pad.y, 4.0 + 1.25], [1, 0.2, -0.05], [SHIP]); },
  shipOutside: () => { day(); return frame([pad.x - 60, pad.y - 40, 2.2], [0.8, 0.55, 0.1], [SHIP, personAt(pad.x - 30, pad.y - 22)]); },
});
window.cityScale = {
  decision, renderer: gpuDevice() && gpuDevice().probe.renderer, names: Object.keys(SHOTS),
  run: (name) => { const r = SHOTS[name](); lastProj = r.project; return { cam: r.cam, frame: r.frame, city: r.city }; },
  /** Pixel (of 320 x 180) and distance (m) of a port-frame point in the last shot. */
  at: (x, y, z) => lastProj && lastProj(x, y, z),
};
window.cityScaleReady = true;
