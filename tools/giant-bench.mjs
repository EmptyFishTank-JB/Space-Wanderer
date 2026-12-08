// The gas giants' faces, timed: render() of whole frames over Mavis 1102, Jupiter, Saturn, Uranus, Neptune and a
// generated giant at the framings the giants are judged at (from afar to 700 km over the storm, the star 0.75 high
// over it), at render scales 1 and 2, each frame drawn a few times and the median kept. With --base DIR (a copy of
// another tree, e.g. main's: `git archive main | tar -x -C DIR`), that tree's renderer draws the same frames in the
// same process, the two taken turn about, so what else runs on the machine weighs on both alike.
//
//   node tools/giant-bench.mjs                         this tree's times
//   node tools/giant-bench.mjs --base /tmp/main        against another tree's, interleaved
//   node tools/giant-bench.mjs --reps 9 jupiter far    the framings named (any part of world or framing)
//
// Prints a line a world, framing and scale: the frame's ms and the giant's own share of it (the renderer's stats),
// for this tree and the base. Timings, not a test: they vary with the machine.
import { data, fresh } from '../tests/helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3, rotate } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';
import { neighbors } from '../src/space/galaxy.js';
import { weatherOf } from '../src/flight/atmosphere.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { solScene } from './render-hash.mjs';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : d; };
const BASE = opt('--base', null), REPS = +opt('--reps', 7), want = args.filter((a) => !a.startsWith('--'));
const Base = BASE ? (await import(new URL(`file://${BASE.replace(/\/$/, '')}/src/flight/render.js`).href)).SpaceRenderer : null;

/** The giants: each its scene and body. */
function giants() {
  const { scene: sol } = solScene();
  const s0 = fresh('clouds-a'), seed = s0.space.galaxySeed, at = mavisAt(seed, data.space), ms = systemScene(seed, at.systemId, data.space, 0);
  const out = [{ name: 'mavis', scene: ms, b: ms.byId[at.bodyId] }, ...['jupiter', 'saturn', 'uranus', 'neptune'].map((id) => ({ name: id, scene: sol, b: sol.byId[id] }))];
  for (const s of neighbors(seed, [0, 0, 0], 60, data.space).sort((a, b) => a.dist - b.dist)) {
    if (s.real) continue;
    const scene = systemScene(seed, s.id, data.space, 0), b = scene.bodies.find((q) => q.b && q.b.type === 'gas_giant' && !q.b.authored && !q.b.look);
    if (b) { out.push({ name: 'generated', scene, b }); break; }
  }
  return out;
}
/** A giant's framings over its storm (or a band in the middle latitudes, for a storm at a pole), the world turned so the star stands `sun` high over it in the morning. */
function framings(g, sun = 0.75) {
  const { b, scene } = g, W = weatherOf(b), S0 = W.storm, S = Math.abs(S0.latitude) > 1.2 ? { ...S0, latitude: -0.45, width: 0.05 } : S0;
  const ax = b.basis[2], Ld = v3.norm(v3.mul(b.c, -1)), slon = S.longitude + S.driftRadS * (scene.mt ?? 0);
  const dirAt = (spin, lat, lon) => { const T0 = rotate(b.basis[0], ax, spin), T1 = rotate(b.basis[1], ax, spin); return v3.norm(v3.add(v3.add(v3.mul(T0, Math.cos(lat) * Math.cos(lon)), v3.mul(T1, Math.cos(lat) * Math.sin(lon))), v3.mul(ax, Math.sin(lat)))); };
  let spin = b.spin, bd = 9;
  for (let q = 0; q < 1440; q++) {
    const sp = (q / 1440) * Math.PI * 2, s1 = v3.dot(dirAt(sp, S.latitude, slon), Ld);
    if (v3.dot(dirAt(sp + 0.01, S.latitude, slon), Ld) < s1) continue;
    if (Math.abs(s1 - sun) < bd) { bd = Math.abs(s1 - sun); spin = sp; }
  }
  const n0 = dirAt(spin, S.latitude, slon), nW = dirAt(spin, S.latitude - S.width * 0.9, slon);
  const back = (n, alt, off) => { const p = v3.add(b.c, v3.mul(v3.norm(v3.add(n, v3.mul(v3.norm(v3.cross(n, ax)), off))), b.R + alt)); return { p, ...ortho(v3.norm(v3.sub(v3.add(b.c, v3.mul(n, b.R)), p)), ax) }; };
  const look = (n, alt, pitch) => { const toSun = v3.norm(v3.sub(Ld, v3.mul(n, v3.dot(Ld, n)))), fw = v3.norm(v3.cross(n, toSun)), f = v3.norm(v3.add(v3.mul(fw, Math.cos(pitch)), v3.mul(n, -Math.sin(pitch)))); return { p: v3.add(b.c, v3.mul(n, b.R + alt)), ...ortho(f, n) }; };
  return { spin, list: [['far 3R', back(n0, 2 * b.R, 0.9)], ['0.35R', back(n0, 0.35 * b.R, 0.3)], ['30000 km', back(n0, 30000, 0.2)], ['8000 km', look(nW, 8000, 0.45)], ['3000 km', look(nW, 3000, 1.2)], ['700 km', look(nW, 700, 0.35)], ['500 km', look(nW, 500, 0.35)]] };
}
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
/** One frame drawn reps times by a renderer: the medians of the whole frame and of the giant's own share. */
function timed(R, o, scale, id, reps) {
  const r = new R();
  r.render(null, o, scale); // (its textures and fields made, its buffers grown)
  const all = [], own = [];
  for (let i = 0; i < reps; i++) { const t0 = performance.now(); r.render(null, o, scale); all.push(performance.now() - t0); own.push(r.stats[id] ?? 0); }
  return { all: median(all), own: median(own) };
}

for (const g of giants()) {
  const { spin, list } = framings(g), saved = g.b.spin;
  g.b.spin = spin;
  for (const [name, cam] of list) {
    if (want.length && !want.some((w) => `${g.name} ${name}`.toLowerCase().includes(w.toLowerCase()))) continue;
    if (g.name !== 'mavis' && g.name !== 'jupiter' && g.name !== 'saturn' && !/far|0.35/.test(name)) continue; // (the others from afar only)
    const o = { scene: g.scene, cam, t: 40, wt: 1e5, orbits: false };
    for (const scale of [1, 2]) {
      // (turn about: this tree, the base, this tree... a rep each at a time)
      const A = [], B = [];
      for (let i = 0; i < REPS; i++) { A.push(timed(SpaceRenderer, o, scale, g.b.id, 1)); if (Base) B.push(timed(Base, o, scale, g.b.id, 1)); }
      const a = { all: median(A.map((x) => x.all)), own: median(A.map((x) => x.own)) }, b = Base ? { all: median(B.map((x) => x.all)), own: median(B.map((x) => x.own)) } : null;
      console.log(`${g.name.padEnd(10)} ${name.padEnd(9)} ${scale}x  frame ${a.all.toFixed(1).padStart(6)} ms (giant ${a.own.toFixed(1).padStart(5)})${b ? `   base ${b.all.toFixed(1).padStart(6)} ms (giant ${b.own.toFixed(1).padStart(5)})` : ''}`);
    }
  }
  g.b.spin = saved;
}
