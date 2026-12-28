// The near-coast sea's floor through shallow water (docs/coast-blur/README.md): crisp at every angle and height, with no switch between paths. Guards:
//   - the floor's patches (gpu-ocean-glsl.js bedOct / bedRockFar) are a function of the pixel's size that never steps: crisp edges a pixel wide while a cell spans pixels, faded smoothly to the
//     mean share as it shrinks under them, and the mean 0.35 the far sea and the ball always had once every octave is under a pixel (orbit unchanged);
//   - the near mesh and the far sea read the same patches at the same point (no step where one hands over to the other), and the 9 m blot of before is gone;
//   - shallow water by either floor (the fine map's shelf or the 384 map's depth) is shaded per pixel, never the nodes' four-cell blend (the smear the far sea had over the map's shallows).
import test from 'node:test';
import assert from 'node:assert/strict';
import { OCEAN_LIB } from '../src/flight/gpu-ocean-glsl.js';
import { SEA_FS_MESH, SEA_FS_FAR, SEA_FS_NODES } from '../src/flight/gpu-sea-glsl.js';

/** A GLSL function of floats out of the library, as JavaScript (the few built-ins it uses given). */
function glslFn(src, name) {
  const at = src.indexOf(`float ${name}(`);
  assert.ok(at >= 0, `${name} is in the library`);
  let i = src.indexOf('{', at), depth = 0, end = i;
  for (; end < src.length; end++) { if (src[end] === '{') depth++; else if (src[end] === '}' && --depth === 0) break; }
  const head = src.slice(at, i), body = src.slice(i + 1, end);
  const params = head.slice(head.indexOf('(') + 1, head.lastIndexOf(')')).split(',').map((s) => s.trim().split(/\s+/).pop());
  const js = body.replace(/\bfloat\s+/g, 'let ');
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  // eslint-disable-next-line no-new-func
  return new Function('clamp', 'smoothstep', `return function(${params.join(',')}) {${js}}`)(clamp, smoothstep);
}

test('a patch octave never steps as the pixel grows: crisp, then its mean, smoothly', () => {
  const bedOct = glslFn(OCEAN_LIB, 'bedOct');
  for (const n of [0.2, 0.38, 0.42, 0.5, 0.61, 0.9]) {
    let prev = null, worst = 0;
    for (let f = 0.01; f < 50; f *= 1.01) { const v = bedOct(n, 1, f, -0.08); if (prev != null) worst = Math.max(worst, Math.abs(v - prev)); prev = v; }
    assert.ok(worst < 0.03, `n ${n}: the largest change between footprints 1% apart is ${worst.toFixed(4)}`);
  }
  // under three pixels a cell is its mean share (0.5 + 2.6 bias), whatever the noise
  for (const n of [0, 0.3, 0.7, 1]) assert.ok(Math.abs(bedOct(n, 1, 0.34, -0.08) - (0.5 - 0.08 * 2.6)) < 1e-9);
  // where a cell spans many pixels its edge is a narrow band of the noise (a pixel or so wide), not a soft blot
  const lo = bedOct(0.58 - 0.01, 1, 0.01, -0.08), hi = bedOct(0.58 + 0.01, 1, 0.01, -0.08);
  assert.ok(lo < 0.05 && hi > 0.95, `edge from ${lo.toFixed(3)} to ${hi.toFixed(3)} over 0.02 of the noise`);
});

test('the floor far off is the 0.35 share the far sea and the ball always had', () => {
  const m = /float Rm = uO\[8\]\.x \* 1000\.0, r = ([\d.]+);/.exec(OCEAN_LIB);
  assert.ok(m, 'bedRockFar starts from its constant');
  const mean = 0.5 - 0.08 * 2.6, w = 0.42 + 0.24 + 0.18;
  assert.ok(Math.abs(+m[1] + w * mean - 0.35) < 1e-3, `every octave under a pixel: ${(+m[1] + w * mean).toFixed(4)}`);
  assert.match(OCEAN_LIB, /waterBody\(dm, cv, cs, dm < 60\.0 \? bedRockFar\(t, footM\) : 0\.35\)/, 'seaFar takes the floor\'s patches in shallow water');
});

test('the near mesh reads the far sea\'s own patches, the 9 m blot gone', () => {
  assert.match(SEA_FS_MESH, /rockB = bedRockFar\(toMap\(u\), foot0\)/);
  assert.doesNotMatch(SEA_FS_MESH, /detailN\(xy\.x \* 0\.11 \+ 31\.0, xy\.y \* 0\.11\)/);
  assert.match(SEA_FS_MESH, /waterBody\(depthM, cvw, csw, rockB\)/);
});

test('shallow water is worked out per pixel, never the nodes\' blend', () => {
  for (const [name, fs] of [['mesh', SEA_FS_MESH], ['far', SEA_FS_FAR]]) assert.match(fs, /\|\| depthAt\(fuv2\.x, fuv2\.y\) < SHELF_M\) fc = seaFar/, `${name}: the map's shallows`);
  assert.match(SEA_FS_NODES, /\|\| depthAt\(f2\.x, f2\.y\) < SHELF_M \? 2\.0 : 1\.0/, 'the nodes flag the map\'s shallows');
});

test('breakers only on a beach shelf, their mean where the lines are under a few pixels', () => {
  assert.match(SEA_FS_MESH, /if \(int\(uS\[SH_COAST\]\.x \+ 0\.5\) == 2\) \{/, 'gated on BED.BEACH');
  assert.match(SEA_FS_MESH, /float kAA = clamp\(Sb \/ \(foot \* 4\.0\) - 1\.0, 0\.0, 1\.0\);/, 'faded by the pixel against the wavelength');
  assert.match(SEA_FS_MESH, /mix\(0\.2, line, kAA\)/, 'toward their mean coverage, never a switch');
});
