// The clouds' polish pass (src/flight/gpu-cloud-wx-glsl.js, gpu-cloud-layers-glsl.js, gpu-sea-draw.js, render-post.js, gpu-ground-draw.js): each genus has its own shape function, the ground's shade is the card's from
// the full weather volume (the same function the sea uses, zero readbacks), the lightning, the cockpit's veil, the speed knobs. The shaders are checked by their text (no card in the tests).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { WX, flashOf } from '../src/flight/weather.js';
import { WX_LIB } from '../src/flight/gpu-cloud-wx-glsl.js';
import { SEA_FS_CLOUDL, SEA_FS_SHADOW, SEA_FS_VEIL } from '../src/flight/gpu-cloud-layers-glsl.js';
import { CLOUD3D_LIB } from '../src/flight/gpu-cloud3d-lib-glsl.js';
import { CLOUD_NODES, CLOUD_NODES_H } from '../src/flight/gpu-clouds.js';
import { gpuCloudShadow } from '../src/render/gpu/context.js';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const body = (src, name, endMark) => { const i = src.indexOf(name); assert.ok(i >= 0, name); const j = src.indexOf(endMark, i + name.length); return src.slice(i, j < 0 ? undefined : j); };

test('every genus has its own shape function: cells, billows, ridged fibers, a flat base and a rounded top', () => {
  const dens = body(WX_LIB, 'vec4 wxDens(', 'float wxTauAbove');
  for (const k of ['wxN(', 'wxBil(', 'wxWor(']) assert.ok(dens.includes(k), `${k} in the densities`);
  // stratocumulus: a Worley lattice (cells with gaps: F2 - F1 against a threshold the cover sets)
  const sc = body(dens, '// stratocumulus', '// cumulus:');
  assert.ok(/wxWor\(/.test(sc) && /wo\.y - wo\.x/.test(sc) && /open/.test(sc), 'stratocumulus: closed and open cells');
  // cumulus and cumulonimbus: three scales of billows (abs of a noise), the cumulus's flat base at the lifting level
  const cu = body(dens, '// cumulus:', '// the storm');
  assert.equal((cu.match(/wxBil\(/g) || []).length, 3, 'cumulus: three scales of billows');
  assert.ok(/w\.lcl/.test(cu) && /smoothstep\(0\.0, 0\.04, x\)/.test(cu), 'cumulus: a flat base at the lifting level');
  const cb = body(dens, '// cumulonimbus:', '// nimbostratus');
  assert.equal((cb.match(/wxBil\(/g) || []).length, 3, 'cumulonimbus: three scales of billows');
  assert.ok(/pow\(x, 5\.0\)/.test(cb), 'cumulonimbus: a rounded dome top');
  // the anvil: a flat top, spread downwind, an overhang upwind
  const an = body(dens, '// ── the anvil', '// ── mid');
  assert.ok(/topf/.test(an) && /under/.test(an));
  assert.ok(/w\.wh\.x \* 0\.5/.test(body(WX_LIB, 'float wxAnvil', '// which levels')), 'an overhang upwind');
  // altocumulus: puffs from cells, in rows; cirrocumulus: grains in rows; cirrus: ridged fibers with a warp (hooks)
  assert.ok(/wxWor\(pc, 71\)/.test(dens) && /rows/.test(body(dens, '// altocumulus', '// altostratus')));
  assert.ok(/wxWor\(pc, 91\)/.test(dens) && /rip/.test(body(dens, '// cirrocumulus', '// cirrostratus')));
  const ci = body(dens, '// cirrus:', '// cirrocumulus');
  assert.ok(/abs\(2\.0 \* wxN\(/.test(ci) && /curl/.test(ci) && /hookZone/.test(ci), 'cirrus: ridged strands with hooks');
  // altostratus: thick and thin patches (the sun a blur through the thin ones); the march's glow stands for it
  assert.ok(/\(0\.04 \+ 1\.1 \* th \* th\)/.test(body(dens, '// altostratus', '// ── high')));
  assert.ok(/glowA/.test(SEA_FS_CLOUDL) && /thin \* \(exp\(-wxSq\(ang \/ 0\.05\)\)/.test(SEA_FS_CLOUDL), 'ground-glass sun');
});

test('the genera\'s own noise is a hash on the lattice (the table noise correlated its slices into rays), and the old deck keeps the table', () => {
  assert.ok(/float wxN\(vec3 p\)/.test(WX_LIB) && /float wxH\(ivec3 c\)/.test(WX_LIB) && /vec4 wxWor\(vec3 p, int s\)/.test(WX_LIB));
  // (the genera's thin layers do not read c3n3 any more, but the old deck's library still has it)
  const thin = body(WX_LIB, '// ── mid', 'float wxTauAbove');
  assert.ok(!/c3n3\(/.test(thin), 'mid and high genera: no table noise');
  assert.ok(/float c3n3\(vec3 p\)/.test(CLOUD3D_LIB));
});

test('the lightning: a flash every 5 to 14 s a cell, two strokes, a few percent of the time; the card reads the same timing', () => {
  assert.ok(/float wxFlash\(/.test(WX_LIB) && /5\.0 \+ 9\.0 \* fract\(q\.cbid \* 7\.31\)/.test(WX_LIB) && /exp\(-max\(u, 0\.0\) \* 11\.0\)/.test(WX_LIB));
  assert.ok(/wxFlash\(sQ, w, sH - w\.zt, uS\[SH_CCOL\]\.w\)/.test(SEA_FS_CLOUDL), 'the march adds it, the clock from the block'); // (changed by the D3D work, docs/engine/d3d-shaders.md: the sample's values kept while its light taps run)
  let on = 0, n = 0, peak = 0;
  for (const id of [0.1, 0.37, 0.62, 0.9]) for (let t = 0; t < 600; t += 0.05) { const f = flashOf(id, t); n++; if (f > 0.25) on++; peak = Math.max(peak, f); }
  assert.ok(on / n > 0.01 && on / n < 0.12, `flash duty ${on / n}`);
  assert.ok(peak > 0.9 && peak < 1.3);
  assert.equal(flashOf(0.4, 3.3), flashOf(0.4, 3.3), 'deterministic');
  // the second stroke is later than the first
  const id = 0.5, P = 5 + 9 * ((id * 7.31) % 1), t0 = (P - P * ((id * 13.7) % 1)) % P; // (the time u = 0 comes at)
  assert.ok(flashOf(id, t0 + 0.2) > flashOf(id, t0 + 0.12), 'a second stroke near 0.2 s');
});

test('the ground\'s shade is the card\'s: one function for the sea and the land, drawn each frame into a small texture, no readback', () => {
  // the sea's nodes and the ground's shade call the same function
  assert.ok(/float c3SunLitL\(vec3 q, vec3 L, float footM\) \{ return c3SunLitG\(q, L, footM, 0\.0\); \}/.test(WX_LIB));
  assert.ok(/c3SunLitG\(vec3\(pos\.x, pos\.y, 0\.0\), L,/.test(SEA_FS_SHADOW), 'the ground reads it at its ground point, with its height');
  // seven heights: the low three over the ground, the mid deck, and the three high genera by the tropopause's scale: every genus's window holds a tap
  const g = body(WX_LIB, 'float c3SunLitG', 'float c3SunLitL');
  const zs = [...g.matchAll(/k == 3 \? ([\d.]+) \* hz : k == 4 \? ([\d.]+) \* hz : k == 5 \? ([\d.]+) \* hz : ([\d.]+) \* hz/g)][0].slice(1).map(Number);
  const dz = [...g.matchAll(/k == 3 \? ([\d.]+) \* hz : k == 4 \? ([\d.]+) \* hz : k == 5 \? ([\d.]+) \* hz : ([\d.]+) \* hz/g)][1].slice(1).map(Number);
  const win = { altostratus: [WX.as_.base, WX.as_.base + WX.as_.th], altocumulus: [WX.ac.base, WX.ac.base + WX.ac.th], cirrocumulus: [WX.cc.base, WX.cc.base + WX.cc.th], cirrostratus: [WX.cs_.base, WX.cs_.base + WX.cs_.th], cirrus: [WX.ci_.base, WX.ci_.base + WX.ci_.th] };
  for (const [name, [a, b]] of Object.entries(win)) assert.ok(zs.some((z, i) => z >= a && z <= b), `${name} (${a}..${b}) has a tap among ${zs}`);
  assert.ok(dz.every((d) => d > 0));
  assert.ok(/k >= 4 \? 0\.25 : 1\.0/.test(g), 'thin ice shades by less (its crystals scatter forward)');
  // the nodes' geometry is the JS field's: the same grid over the picture, the ground's `uCloud` samples it unchanged
  assert.ok(/floor\(gl_FragCoord\.xy\) \/ nd \* uS\[SH_VIEW\]\.xy/.test(SEA_FS_SHADOW) && CLOUD_NODES === 48 && CLOUD_NODES_H === 27);
  const draw = read('src/flight/gpu-sea-draw.js'), sf = body(draw, '  shadowField(', '  /** The last frame\'s ground shade read back');
  assert.ok(/R8/.test(sf) && /CLOUD_NODES \+ 1, CLOUD_NODES_H \+ 1/.test(sf));
  assert.ok(!/readPixels|getBufferSubData|fenceSync/.test(sf), 'zero readbacks');
  // the ground takes the texture as it is
  const gd = read('src/flight/gpu-ground-draw.js');
  assert.ok(/fx\.cloudTex/.test(gd) && /cloudTex = fx && fx\.cloudTex/.test(gd));
  const rp = read('src/flight/render-post.js');
  assert.ok(/shadowOnCard\(c, R, o\)/.test(rp) && /fx = \{ cloud: cloud \? this\.cloudBuf : null, cloudTex,/.test(rp));
});

test('?cloudshadow=0 gives the old coarse field back; the default is the card\'s', () => {
  assert.equal(gpuCloudShadow(''), true);
  assert.equal(gpuCloudShadow('?cloudshadow=1'), true);
  assert.equal(gpuCloudShadow('?a=1&cloudshadow=0'), false);
  assert.ok(/!gpuCloudShadow\(\)/.test(read('src/flight/render-post.js')));
});

test('inside a cloud the cockpit is veiled: after the models, near pixels only, toward the cloud behind them, once a frame', () => {
  // (the pass now also fades everything drawn after the clouds; the cockpit's own rule is still its pixels within 8 m, by the half-opaque distance, now in the march's alpha)
  assert.ok(/bool cockpit = dist < 8\.0/.test(SEA_FS_VEIL), 'the cockpit: the pixels within 8 m');
  assert.ok(/smoothstep\(80\.0, 520\.0, m\.a\)/.test(SEA_FS_VEIL), 'by the half-opaque distance');
  const draw = read('src/flight/gpu-sea-draw.js'), rp = read('src/flight/render-post.js');
  assert.ok(/this\.hfFresh = true/.test(draw) && /this\.hfFresh = false/.test(draw), 'only where the march drew this frame');
  assert.ok(/S\.cockpitVeil\(R\)/.test(rp) && rp.indexOf('S.cockpitVeil(R)') > rp.indexOf('this.cockpitDone = true'), 'after the models\' pass drew the cockpit');
});

test('the speed knobs: one tap toward the sun at LOW and two at HIGH, the tap reuses the map\'s cover, a thin high layer takes one tap and no tap up, a dense step is short, the broad fields live longer', () => {
  assert.ok(/taps = clv2\.z > 0\.5 \? 2 : 1/.test(SEA_FS_CLOUDL));
  assert.ok(/if \(lv >= 4\) taps = 1/.test(SEA_FS_CLOUDL) && /if \(lv < 4\)/.test(SEA_FS_CLOUDL));
  assert.ok(/wxFine\(tm2, f2, foot \* 2\.0, 2, w, mpK\)/.test(SEA_FS_CLOUDL), 'a light tap does not walk the map\'s octaves again');
  assert.ok(/ds = min\(ds, \(taps > 1 \? 3\.0 : 5\.0\) \/ d\.x\)/.test(SEA_FS_CLOUDL));
  assert.ok(/dot\(dp, dp\) > \(emptyLast \? 1\.6e8 : 4\.5e7\)/.test(SEA_FS_CLOUDL) && /90000\.0/.test(SEA_FS_CLOUDL));
});
