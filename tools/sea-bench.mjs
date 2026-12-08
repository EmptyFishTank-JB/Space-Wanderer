// The sea's frame time in Node: Damian 1020 over its Windward Reach (sea.js, sea-draw.js), at heights from 30 m to
// orbit, at render scales 1 and 2, the camera flying on at 120 m/s a frame at a time (30 fps) with the mission's clock,
// each frame drawn by SpaceRenderer (the software renderer, as SOFTWARE draws it). Prints a line a height and scale:
// the median of FRAMES frames (8) after six to warm up (ms), and the sea pass's own parts (its grids and the spectrum built,
// the march over the crests, the shading), how many cells it shaded on their own and how many block middles.
// The budget the sea was built to: a whole frame of at most 30 ms at 1x and 45 ms at 2x near the surface in Chromium
// (Node's V8 is about as quick; tools/run.mjs and the browser for the real thing). Not a test: times vary by machine.
//
//   node tools/sea-bench.mjs                 30 m, 300 m, 3 km, 30 km, 300 km and 800 km, at 1x and 2x
//   node tools/sea-bench.mjs 30 3000         those heights (m)
//   SCALES=1 FRAMES=12 node tools/sea-bench.mjs
import { loadData } from './node-data.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, advance, v3, fromBody, toBody } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { skyFor } from '../src/render/sky.js';
import { coastToBody, coastFrame } from '../src/flight/coast.js';

const data = loadData(), at = mavisAt(MW1_SEED, data.space), mt0 = 1058098.55; // (the sun 15 degrees up over the coast)
const scene = systemScene(MW1_SEED, at.systemId, data.space, mt0), sky = skyFor(MW1_SEED, scene.sys, data.space);
advance(scene, mt0);
const b = scene.bodies.find((q) => q.b && q.b.authored === 'damian');
/** A camera h m over (x, y) m of the coast's frame, rel rad off the sun's bearing, pitched by pitch. */
function cam(x, y, h, rel, pitch) {
  const nB = coastToBody(b, x, y), F = coastFrame(b), up = nB, east = v3.norm(v3.sub(F.e, v3.mul(up, v3.dot(F.e, up)))), north = v3.cross(up, east);
  const L = toBody(b, v3.norm(v3.mul(b.c, -1))), az = Math.atan2(v3.dot(L, north), v3.dot(L, east)) + rel, hd = v3.add(v3.mul(east, Math.cos(az)), v3.mul(north, Math.sin(az)));
  const f = v3.norm(v3.add(v3.mul(hd, Math.cos(pitch)), v3.mul(up, Math.sin(pitch))));
  return { p: v3.add(b.c, fromBody(b, v3.mul(nB, b.R + h / 1000))), ...ortho(fromBody(b, f), fromBody(b, up)) };
}
const heights = process.argv.slice(2).map(Number).filter((h) => h > 0);
const HS = heights.length ? heights : [30, 300, 3000, 30000, 300000, 800000];
const SCALES = (process.env.SCALES || '1,2').split(',').map(Number), FRAMES = +(process.env.FRAMES || 8), WARM = 6;
for (const s of SCALES) for (const h of HS) {
  const r = new SpaceRenderer(), times = [];
  let sp = null;
  for (let i = -WARM; i < FRAMES; i++) {
    const mt = mt0 + i / 30;
    advance(scene, mt);
    const c = cam(-790 + (120 * i) / 30, -690, h, -0.56, h > 100000 ? -0.9 : h > 10000 ? -0.5 : h > 1000 ? -0.35 : -0.12);
    const t0 = performance.now();
    r.render(null, { scene, sky, cam: c, t: 40 + i / 30, orbits: false }, s);
    if (i >= 0) times.push(performance.now() - t0);
    sp = r.stats.seaPass && r.stats.sea !== undefined && h < 300000 ? r.stats.seaPass : null;
  }
  const rest = times.sort((p, q) => p - q), med = rest[rest.length >> 1];
  const parts = sp ? `  sea: grids ${sp.build} ms, march ${sp.march}, shade ${sp.shade}; cells on their own ${sp.own}, block middles ${sp.mids}` : '';
  console.log(`${String(h).padStart(7)} m  ${s}x  ${med.toFixed(1).padStart(6)} ms${parts}`);
}
