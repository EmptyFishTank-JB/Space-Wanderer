// What the planet generator costs the processor (terrain version 4 against version 3 on the same worlds, in Node): the plates, the cube map's faces, the climate (whole and its longest slice), the
// map, the old drainage, the dry regions, stage 5's level 0, and a warm and a cold height sample.
//   node tools/planet-cost.mjs [--worlds name:system:body,...] [--json out.json]
import fs from 'node:fs';
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const { MW1_SEED } = await import('../src/space/world.js');
const { systemScene, terrainOf } = await import('../src/flight/world3d.js');
const { data } = await import('../tests/helpers.mjs');
const { setDefaultVersion } = await import('../src/flight/terrain-version.js');
const { facesGen, settleRivers } = await import('../src/flight/terrain.js');
const { climateGen, climAt } = await import('../src/flight/planet-climate.js');
const { heightSmooth3, dryOf, riversOf, planetFlags } = await import('../src/flight/terrain3.js');
const { nodeOf } = await import('../src/flight/rivers.js');
const { bodyTexture } = await import('../src/render/celestial.js');
const WORLDS = opt('--worlds', 'earth5:mw1:0.-6.-2.3:p2,earth3:mw1:6.-4.6.4:p2').split(',').map((s) => { const [name, ...r] = s.split(':'); return { name, body: r.pop(), system: r.join(':') }; });
const ms = (f) => { const t = performance.now(); const r = f(); return [performance.now() - t, r]; };
const fib = (N) => Array.from({ length: N }, (_, i) => { const z = 1 - (2 * i + 1) / N, a = i * 2.399963, r = Math.sqrt(1 - z * z); return [r * Math.cos(a), r * Math.sin(a), z]; });
const out = [];
for (const w of WORLDS) for (const v of [3, 4]) {
  setDefaultVersion(v);
  const body = systemScene(MW1_SEED, w.system, data.space, 0).byId[w.body], row = { world: w.name, version: v };
  [row.platesMs] = ms(() => terrainOf(body));
  const P = terrainOf(body);
  [row.facesMs] = ms(() => { for (const _ of facesGen(P)); });
  if (P.pg && P.living) {
    const g = climateGen(P, body.b); let worst = 0, t = performance.now(), slices = 0;
    const t0 = t; while (!g.next().done) { const now = performance.now(); worst = Math.max(worst, now - t); t = now; slices++; }
    row.climateMs = +(performance.now() - t0).toFixed(1); row.climateSlices = slices; row.climateWorstSliceMs = +worst.toFixed(2);
    const n = fib(20000); [row.climAtUs] = ms(() => { for (const q of n) climAt(P.clim, q); }); row.climAtUs = +((row.climAtUs * 1000) / n.length).toFixed(2);
  }
  [row.drainageMs] = ms(() => settleRivers(P));
  [row.mapMs] = ms(() => bodyTexture(body.b, body.texSeed));
  [row.dryMs] = ms(() => dryOf(body));
  [row.riversMs] = ms(() => { const rv = riversOf(body); if (rv && rv.levels.length) nodeOf(rv, 0, 0, 0, 0); });
  // (a player's ground: 300 points within 2 km of a spot on land, at the finest drawn spacing's order)
  const c0 = fib(400).find((q) => heightSmooth3(body, q, 4000)[0] > 0.2) || [1, 0, 0], t1 = [c0[1], -c0[0], 0].map((x, _, a) => x / (Math.hypot(...a) || 1)), t2 = [c0[1] * t1[2] - c0[2] * t1[1], c0[2] * t1[0] - c0[0] * t1[2], c0[0] * t1[1] - c0[1] * t1[0]];
  const pts = Array.from({ length: 300 }, (_, i) => { const a = i * 2.399963, r = (Math.sqrt((i + 0.5) / 300) * 2) / body.R, q = [0, 1, 2].map((k) => c0[k] + (t1[k] * Math.cos(a) + t2[k] * Math.sin(a)) * r), l = Math.hypot(...q); return q.map((x) => x / l); });
  [row.coldUs] = ms(() => { for (const q of pts) heightSmooth3(body, q, 2); }); row.coldUs = +((row.coldUs * 1000) / pts.length).toFixed(0);
  [row.warmUs] = ms(() => { for (let k = 0; k < 3; k++) for (const q of pts) heightSmooth3(body, q, 2); }); row.warmUs = +((row.warmUs * 1000) / (3 * pts.length)).toFixed(0);
  if (v === 4) { const n = fib(2000); let t0 = performance.now(); for (const q of n) planetFlags(body, q); row.planetFlagsUs = +(((performance.now() - t0) * 1000) / n.length).toFixed(1); }
  for (const k of Object.keys(row)) if (typeof row[k] === 'number' && k.endsWith('Ms')) row[k] = +row[k].toFixed(1);
  out.push(row); console.log(JSON.stringify(row));
  setDefaultVersion(null);
}
if (opt('--json', '')) fs.writeFileSync(opt('--json', ''), JSON.stringify({ note: 'Node, the cloud container (shared with other sessions\' runs: rough); ms whole jobs, us a sample', rows: out }, null, 1));
