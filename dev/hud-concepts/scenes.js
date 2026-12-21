// The frames the HUD concepts are drawn over: real flight frames from the game's own renderer (the same scenes the GPU parity page and the
// benchmark use), each with the state a HUD would be showing in it. Dev-only: nothing here is loaded by the game.
import { loadData } from '../../src/load.js';
import { v3 } from '../../src/flight/world3d.js';
import { GraphicsRenderer } from '../../src/flight/render-post.js';
import { W as W0, H as H0 } from '../../src/render/gfx.js';
import { FOCAL } from '../../src/render/celestial.js';
import { modelShots } from '../gpu-models-shots.js';
import { MW1_SEED } from '../../src/space/world.js';
import { getSystem } from '../../src/space/system.js';
import { systemScene, advance } from '../../src/flight/world3d.js';
import { ortho } from '../../src/flight/craft.js';
import { skyFor } from '../../src/render/sky.js';

const POST = { fog: false, shafts: false, dof: 0, shadows: true, detail: true, gpu: false };
let dataP = null;
export const dataOnce = () => dataP || (dataP = loadData());

/** A world point in the camera's frame: { x, y, z } (km): right, up, ahead. */
export const inCam = (cam, p) => { const d = v3.sub(p, cam.p); return { x: v3.dot(d, cam.r), y: v3.dot(d, cam.u), z: v3.dot(d, cam.f) }; };
/** Where a world point falls on a layer w x h units (k: layer units to a picture pixel): { on, x, y, z } or, off screen, the way round the rim ({ a }). */
export function project(cam, p, w, h, k) {
  const q = inCam(cam, p);
  if (q.z > 0) { const x = w / 2 + (FOCAL * k * q.x) / q.z, y = h / 2 - (FOCAL * k * q.y) / q.z; if (x > 4 && x < w - 4 && y > 4 && y < h - 4) return { on: true, x, y, z: q.z }; }
  return { on: false, a: Math.atan2(-q.y, q.x), ahead: q.z > 0, z: q.z };
}

/**
 * The backdrops: { id, title, frame(ctx, scale), cam, t, bodies: world things the state refers to }.
 *   flight   a drum station with traffic, a planet behind (normal space, a target set, calm)
 *   combat   a dogfight over Earth: seven ships, rounds, a hostile targeted
 *   cruise   gravity drive toward Jupiter with its moons
 */
export async function makeScenes() {
  const data = await dataOnce();
  const shots = await modelShots(data), by = (n) => shots.find((s) => s.name === n);
  const out = {};
  const wrap = (id, title, shot, t, extra = {}) => {
    const r = new GraphicsRenderer();
    const opts = shot.opts(t);
    out[id] = { id, title, t, opts, cam: opts.cam, scene: opts.scene, models: opts.models || [], rounds: opts.rounds || [], ...extra,
      /** Draw the frame into a ctx of the picture's size, at render scale s. */
      frame(ctx, s = 1) { r.render(ctx, { ...opts, post: { ...POST, ...(shot.post || {}) } }, s); } };
  };
  wrap('flight', 'Station approach', by('stationApproach'), 14);
  wrap('combat', 'Dogfight over Earth', by('dogfight'), 12.5);
  // gravity drive at Jupiter: the planet 14 radii off, a little to the left of the nose, its moons and the star about
  {
    const sol = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt);
    advance(scene, sol.startMt);
    const sky = skyFor(MW1_SEED, scene.sys, data.space), b = scene.byId.jupiter, Ld = v3.norm(v3.mul(b.c, -1)), side = v3.norm(v3.cross(Ld, [0, 0, 1])), ph = 38 * Math.PI / 180;
    const dir = v3.norm(v3.add(v3.mul(Ld, Math.cos(ph)), v3.mul(side, Math.sin(ph)))), p = v3.add(b.c, v3.mul(dir, b.R * 6.5)), fr = ortho(v3.mul(dir, -1), [0, 0, 1]);
    const cam = { p, ...ortho(v3.norm(v3.add(fr.f, v3.mul(fr.r, 0.34))), [0, 0, 1]) }, opts = { scene, sky, cam, t: 12.5, orbits: false };
    out.cruise = { id: 'cruise', title: 'Gravity drive at Jupiter', t: 12.5, opts, cam, scene, models: [], rounds: [],
      frame(ctx, s = 1) { new GraphicsRenderer().render(ctx, { ...opts, post: { ...POST } }, s); } };
  }
  return out;
}
export { W0, H0 };
