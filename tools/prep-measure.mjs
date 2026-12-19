// The arrival hitch of a living (or rocky) world, in Node: what the first look at a world cost when its ground and map were
// built whole on demand (BEFORE), and what the longest frame costs now that world-prep.js builds them in slices while the
// world is still far (AFTER: an approach from 2500 radii in to 1.2 at 60 frames a second, the target set).
//   node tools/prep-measure.mjs [--type earth_like|rocky] [--frames 6000]
// Prints the worst single frame, the 99th percentile and the mean of the prepTick() calls, the frame on which each stage
// landed, and the bytes the world's maps take (the base 384 x 192 map, its clouds, and the 1024 x 512 fine map).
import { terrainFor, terrainUnit } from '../src/flight/terrain.js';
import { bodyTexture, setLazyTextures, textureBytes, textureHasHi } from '../src/render/celestial.js';
import { prepTick, prepState, prepStats, resetPrepStats, PREP } from '../src/flight/world-prep.js';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const type = opt('--type', 'earth_like'), frames = +opt('--frames', 6000);
const sim = (id) => ({ id, type, kind: 'planet', radiusKm: 6371, atmosphere: 'thick', tempK: 288 });
const ms = (f) => { const t = performance.now(); f(); return performance.now() - t; };

// BEFORE: each stage on demand, whole (the order the game asked: the plates when the ground was first needed, the first height, the texture when the ball first drew)
{
  const b = sim('m0'); let P;
  const a = ms(() => { P = terrainFor(b, 'sysM'); }), h = ms(() => terrainUnit(P, [1, 0, 0])), t = ms(() => bodyTexture(b, 'sysM'));
  console.log(`BEFORE (whole, on demand): plates ${a.toFixed(0)} ms, first height (faces${type === 'earth_like' ? ', drainage' : ''}) ${h.toFixed(0)} ms, texture ${t.toFixed(0)} ms: worst single frame ${Math.max(a, h, t).toFixed(0)} ms, all three in one frame ${(a + h + t).toFixed(0)} ms`);
}
// AFTER: sliced
{
  setLazyTextures(true);
  const b = sim('m1'), body = { id: 'm1', texSeed: 'sysM', R: 6371, c: [0, 0, 0], b }, scene = { bodies: [body] };
  resetPrepStats();
  const per = [], landed = {};
  let last = '';
  for (let f = 0; f < frames; f++) {
    const d = Math.max(1.2, 2500 * Math.pow(0.9972, f)) * 6371;
    const r = prepTick(scene, [d, 0, 0], 1 / 60, { targetId: 'm1' });
    per.push(r.ms);
    const st = prepState(body), tag = `${st.rivers}/${st.texture ? 'tex' : '-'}/${st.hi ? 'hi' : '-'}`;
    if (tag !== last) { landed[tag] = `frame ${f}, ${(d / 6371).toFixed(0)} radii`; last = tag; }
  }
  per.sort((p, q) => p - q);
  console.log(`AFTER (sliced, budget ${PREP.budgetMs} ms, x${PREP.nearK} within 6 radii): worst frame ${per[per.length - 1].toFixed(2)} ms, p99 ${per[Math.floor(per.length * 0.99)].toFixed(2)} ms, mean ${(per.reduce((p, q) => p + q, 0) / per.length).toFixed(3)} ms, ticks that did work ${per.filter((x) => x > 0.05).length} of ${per.length}`);
  for (const [k, v] of Object.entries(landed)) console.log(`  ${k.padEnd(18)} from ${v}`);
  console.log(`  settled whole (player low before the slices were done): ${prepStats.settled}`);
  console.log(`  maps in memory: ${(textureBytes(b, 'sysM') / 1048576).toFixed(2)} MB (fine map ${textureHasHi(b, 'sysM') ? 'built' : 'not built'}; the card adds the same again for its copy, mips included: about ${(textureBytes(b, 'sysM') * (textureHasHi(b, 'sysM') ? 1.2 : 1) / 1048576).toFixed(1)} MB)`);
}
