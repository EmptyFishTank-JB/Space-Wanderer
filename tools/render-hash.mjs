// The flight renderer's own pictures, as hashes: a set of Sol views drawn in Node (no canvas: the raster alone) at
// render scales 1 and 2 (and a few at 3 and 4), each picture's color bytes and depth buffer hashed (FNV-1a), and the
// star's place for its glare (starAt). Run it before and after a change to the renderer: a view whose hashes change
// is one whose picture changed.
//
//   node tools/render-hash.mjs            every view, its default scales
//   node tools/render-hash.mjs earthFar   the views named (any part of the name)
//   node tools/render-hash.mjs --hashes   without the times (two runs' output the same, line for line, when nothing changed)
//
// Prints one line a view and scale: name, scale, color hash / depth hash, the glare record's hash (- for none), how
// many pixels the world covers, ms. The time a view takes is the renderer's alone, and varies run to run; the rest
// doesn't (o.t is fixed).
import { loadData } from './node-data.mjs';
import { getSystem } from '../src/space/system.js';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, advance, v3, relief, atLatLon, fromBody, wetAt } from '../src/flight/world3d.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { ortho } from '../src/flight/craft.js';
import { skyFor } from '../src/render/sky.js';

const fnv = (u8) => { let h = 2166136261; for (let i = 0; i < u8.length; i++) h = Math.imul(h ^ u8[i], 16777619); return (h >>> 0).toString(16).padStart(8, '0'); };
/** The star's place for its glare as the renderer left it (x, y, size, color, pixel, depth), hashed; '-' for none. */
const starHash = (s) => (s ? fnv(new TextEncoder().encode(JSON.stringify(s))) : '-');

/** Sol at its start, and its sky: the scene every view is drawn in. */
export function solScene() {
  const data = loadData();
  const sol = getSystem(MW1_SEED, 'real:sol', data.space);
  const scene = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt);
  advance(scene, sol.startMt);
  return { scene, sky: skyFor(MW1_SEED, scene.sys, data.space) };
}

/** alt km over a world's sphere on its sunward side (a little round), looking at its middle or at another body. */
export function above(scene, id, alt, look = null) {
  const b = scene.byId[id], up = v3.norm(v3.add(v3.norm(v3.mul(b.c, -1)), [0, 0.3, 0.2])), p = v3.add(b.c, v3.mul(up, b.R + alt));
  return { p, ...ortho(v3.norm(v3.sub(look ? scene.byId[look].c : b.c, p)), up) };
}
/** k radii from a world's middle, phase degrees round from its sunward side, looking past it (it sits off to the left). */
export function offCenter(scene, id, k, phase) {
  const b = scene.byId[id], Ld = v3.norm(v3.mul(b.c, -1)), side = v3.norm(v3.cross(Ld, [0, 0, 1])), a = (phase * Math.PI) / 180;
  const dir = v3.norm(v3.add(v3.mul(Ld, Math.cos(a)), v3.mul(side, Math.sin(a)))), p = v3.add(b.c, v3.mul(dir, b.R * k)), fr = ortho(v3.mul(dir, -1), [0, 0, 1]);
  return { p, ...ortho(v3.norm(v3.add(fr.f, v3.mul(fr.r, -0.15))), [0, 0, 1]) };
}
/** The highest dry ground on a lat/lon grid over a world (body-fixed direction and its height, km). */
export function highGround(scene, id, step = 0.05) {
  const b = scene.byId[id];
  let best = null;
  for (let lat = -1.2; lat <= 1.2; lat += step) for (let lon = -Math.PI; lon < Math.PI; lon += step) {
    const n = atLatLon(b, lat, lon);
    if (wetAt(b, n)) continue;
    const h = relief(b, n);
    if (!best || h > best.h) best = { n, h };
  }
  return best;
}
/** alt km over the ground (the relief, not the sphere) at a body-fixed direction, looking along it pitched down. */
export function overGround(scene, id, n, alt, { heading = 0.6, pitch = 0.18 } = {}) {
  const b = scene.byId[id], h = relief(b, n), up = fromBody(b, n);
  const east = v3.norm(v3.cross(b.axis, up)), north = v3.cross(up, east);
  const tan = v3.add(v3.mul(east, Math.cos(heading)), v3.mul(north, Math.sin(heading)));
  const f = v3.norm(v3.sub(v3.mul(tan, Math.cos(pitch)), v3.mul(up, Math.sin(pitch))));
  return { p: v3.add(b.c, v3.mul(up, b.R + h + alt)), ...ortho(f, up) };
}

/**
 * The views: the stage-1 guard's eight (src/flight/render.js's worlds, near and far), three that stage 0's fixes
 * change on purpose: Mars off to the side (its air's halo, cut by the old box at scales over 1), Venus turning
 * backward (its clouds' row), and 150 m over high ground (the rocks drawn there); and 250 km down in Saturn's air,
 * looking at the star: its rings drawn alone, over its clouds and where its air doesn't hide them (the world the
 * worlds' loop hands to giantAir).
 */
export function views(scene) {
  const hi = highGround(scene, 'luna');
  return [
    { name: 'earthFar', cam: above(scene, 'earth', 13600) },
    { name: 'venusFar', cam: above(scene, 'venus', 9000) },
    { name: 'marsPhobos', cam: above(scene, 'phobos', 50, 'mars') },
    { name: 'lunaToEarth', cam: above(scene, 'luna', 80, 'earth') },
    { name: 'earthGround', cam: above(scene, 'earth', 0.15, 'luna') },
    { name: 'jupiter', cam: above(scene, 'jupiter', 35000) },
    { name: 'starMercury', cam: above(scene, 'mercury', 2000, 'star') },
    { name: 'saturnTitan', cam: above(scene, 'titan', 3000, 'saturn') },
    { name: 'marsOffCenter', cam: offCenter(scene, 'mars', 3.0, 40), scales: [1, 2, 3, 4] },
    { name: 'venusBackward', cam: above(scene, 'venus', 4000), spin: { venus: -2.4 } },
    { name: 'lunaHighGround', cam: overGround(scene, 'luna', hi.n, 0.15) },
    { name: 'saturnInAir', cam: above(scene, 'saturn', 250, 'star') },
  ];
}

/** One view drawn at a scale: the renderer's raster after it, and the hashes. */
export function draw(scene, sky, v, s) {
  const saved = {};
  for (const [id, sp] of Object.entries(v.spin || {})) { saved[id] = scene.byId[id].spin; scene.byId[id].spin = sp; }
  try {
    const r = new SpaceRenderer(), t0 = performance.now();
    r.render(null, { scene, sky, cam: v.cam, t: 12.5, orbits: false }, s);
    const ms = performance.now() - t0, R = r.R;
    let covered = 0;
    for (let k = 0; k < R.depth.length; k++) if (R.depth[k] > 0) covered++;
    return { r, R, color: fnv(R.bytes), depth: fnv(new Uint8Array(R.depth.buffer)), covered, star: starHash(r.starAt), ms };
  } finally {
    for (const [id, sp] of Object.entries(saved)) scene.byId[id].spin = sp;
  }
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const args = process.argv.slice(2), bare = args.includes('--hashes'), want = args.filter((a) => !a.startsWith('--'));
  const { scene, sky } = solScene();
  for (const v of views(scene)) {
    if (want.length && !want.some((w) => v.name.toLowerCase().includes(w.toLowerCase()))) continue;
    for (const s of v.scales || [1, 2]) {
      const d = draw(scene, sky, v, s);
      console.log(`${v.name.padEnd(15)} ${String(s).padEnd(2)} ${d.color}/${d.depth}  star ${d.star.padEnd(8)}  ${String(d.covered).padStart(7)} px${bare ? '' : `  ${d.ms.toFixed(0).padStart(5)} ms`}`);
    }
  }
}
