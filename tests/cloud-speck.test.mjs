// The cloud-speck fix (gpu-cloud-layers-glsl.js, gpu-sea-draw.js drawCloudL, gpu-cloud3d.js cloudSmoothOn; docs/worlds/cloud-specks/README.md): the thin edges of broken cumulus drew gray blocky specks,
// one half-size sample's hit or miss of a thin lump (a white-noise jitter) upsampled 2 x 2. The fix: the jitter spread evenly over every 3 x 3 of pixels and a soft, edge-aware filter in the upsample. On by
// default; ?cloudsmooth=0 the old look. Here: the switch, the shaders' structure (the old path kept bit for bit, the filter's parts, no readback in the draw), and the fix's model on the processor (the same
// jitters and the same filter) cutting the speckle of a thin edge while keeping its mean.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SEA_FS_CLOUDL, SEA_FS_CLOUDL_UP } from '../src/flight/gpu-cloud-layers-glsl.js';
import { cloudSmoothOn } from '../src/flight/gpu-cloud3d.js';
import { jitHash, jitIgn, upNear, upSoft, speck, edgeMask, luma320 } from '../tools/speck-metric.mjs';

test('the switch: on by default, ?cloudsmooth=0 (or off) the old look, window.__cloudSmooth wins where set', () => {
  assert.equal(cloudSmoothOn(''), true);
  assert.equal(cloudSmoothOn('?skipmenu=1&cloud3d=high'), true);
  assert.equal(cloudSmoothOn('?cloudsmooth=0'), false);
  assert.equal(cloudSmoothOn('?a=1&cloudsmooth=off'), false);
  assert.equal(cloudSmoothOn('?cloudsmooth=1'), true);
  globalThis.window = { __cloudSmooth: 0 };
  try { assert.equal(cloudSmoothOn(''), false); window.__cloudSmooth = 1; assert.equal(cloudSmoothOn('?cloudsmooth=0'), true); } finally { delete globalThis.window; }
});

test('the march: the old hash kept as it was for ?cloudsmooth=0, the new jitter interleaved gradient noise with a share of the hash', () => {
  assert.ok(/uniform int uSmooth;/.test(SEA_FS_CLOUDL));
  assert.ok(/hsh = fract\(sin\(dot\(gl_FragCoord\.xy, vec2\(12\.9898, 78\.233\)\)\) \* 43758\.5453\)/.test(SEA_FS_CLOUDL), 'the old hash, unchanged');
  assert.ok(/52\.9829189 \* fract\(dot\(floor\(gl_FragCoord\.xy\), vec2\(0\.06711056, 0\.00583715\)\)\)/.test(SEA_FS_CLOUDL), 'interleaved gradient noise');
  assert.ok(/float jit = uSmooth != 0 \? fract\(ign \+ 0\.4 \* hsh\) : hsh;/.test(SEA_FS_CLOUDL));
});

test('the upsample: the soft filter over 6 x 6 samples, edge-aware by the surface and the cloud\'s start, narrow where opaque and wide where thin; the old four kept', () => {
  const up = SEA_FS_CLOUDL_UP;
  assert.ok(/uniform sampler2D uZ;/.test(up) && /uniform int uSmooth;/.test(up));
  assert.ok(/vec4 c3Soft\(/.test(up) && /k < 36/.test(up) && /ivec2\(k % 6, k \/ 6\) - 2/.test(up));
  assert.ok(/exp\(-min\(rd, 1\.0\) \* 28\.0\)/.test(up), 'the same depth weight as the four samples\'');
  assert.ok(/log\(cz\.b \/ dR\)/.test(up), 'the cloud\'s start compared');
  assert.ok(/exp\(-r2 \* 0\.78\)/.test(up) && /exp\(-r2 \* 0\.255\)/.test(up), 'sigma 0.8 and 1.4 half-size samples');
  assert.ok(/if \(uSmooth != 0\) near = c3Soft\(/.test(up));
  assert.ok(/for \(int k = 0; k < 4; k\+\+\)/.test(up) && /if \(wk > best\) \{ best = wk; bestIz = c\.r; \}/.test(up), 'the four nearest and the depth\'s pick as before');
});

test('the draw: the switch to both programs, the march\'s second target bound for the filter, no readback in the layers\' draw', () => {
  const src = readFileSync(new URL('../src/flight/gpu-sea-draw.js', import.meta.url), 'utf8');
  const a = src.indexOf('  drawCloudL() {'), b = src.indexOf('\n  }\n', a), body = src.slice(a, b);
  assert.ok(a > 0 && b > a);
  assert.ok(/const sm = cloudSmoothOn\(\) \? 1 : 0;/.test(body) && /gl\.uniform1i\(this\.clSm, sm\)/.test(body) && /gl\.uniform1i\(this\.clUpSm, sm\)/.test(body));
  assert.ok(/TEXTURE0 \+ HALF_UNIT - 1\); gl\.bindTexture\(gl\.TEXTURE_2D, hf\.z\)/.test(body));
  assert.ok(!/readPixels|getBufferSubData|clientWaitSync/.test(body), 'zero readbacks');
  assert.ok(/'uZ'\), HALF_UNIT - 1\)/.test(src));
});

// a thin edge at the march's half size: a lump that fills a share f of the step (f falling off from the middle) is hit where the pixel's jitter is under f (opacity 0.7), else a trace
function thinEdge(J, aw = 160, ah = 90) {
  const A = new Float32Array(aw * ah), T = new Float32Array(aw * ah);
  for (let y = 0; y < ah; y++) for (let x = 0; x < aw; x++) {
    const r = Math.hypot(x - aw / 2, (y - ah / 2) * 1.3) / 34, f = Math.max(0, Math.min(1, 1.25 - r));
    A[y * aw + x] = J(x, y) < f ? 0.7 : 0.04 * f;
    T[y * aw + x] = 0.7 * f + 0.04 * f * (1 - f);
  }
  return { A, T };
}
test('the model: the fix cuts a thin edge\'s speckle by far more than half and lands nearer the true opacity, keeping the mean', () => {
  const aw = 160, ah = 90, w = 320, h = 180, M = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const r = Math.hypot(x / 2 - aw / 2, (y / 2 - ah / 2) * 1.3) / 34; M[y * w + x] = r > 0.35 && r < 1.2 ? 1 : 0; }
  const run = (J, U) => { const { A, T } = thinEdge(J), o = U(A, aw, ah, w, h), tr = upNear(T, aw, ah, w, h); let e = 0, n = 0; for (let i = 0; i < o.length; i++) if (M[i]) { e += (o[i] - tr[i]) ** 2; n++; } return { s: speck(o.map((a) => a * 200), M, w, h), err: Math.sqrt(e / n) }; };
  const old = run(jitHash, upNear), neu = run((x, y) => { const j = jitIgn(x, y) + 0.4 * jitHash(x, y); return j - Math.floor(j); }, upSoft);
  assert.ok(neu.s.speckE < old.s.speckE * 0.15, `speckle energy ${old.s.speckE} -> ${neu.s.speckE}`);
  assert.ok(neu.s.specks < old.s.specks * 0.2, `specks ${old.s.specks} -> ${neu.s.specks}`);
  assert.ok(neu.err < old.err * 0.6, `error against the true opacity ${old.err.toFixed(3)} -> ${neu.err.toFixed(3)}`);
  assert.ok(Math.abs(neu.s.mean - old.s.mean) < 0.03 * old.s.mean, `mean ${old.s.mean} -> ${neu.s.mean}`);
});

test('interleaved gradient noise spreads every 3 x 3 of pixels over the step (white noise does not)', () => {
  // the worst gap between sorted offsets in a 3 x 3, over the frame: gradient noise's is under a third of the step, the hash's often more than half
  const worst = (J) => { let wg = 0, sum = 0, n = 0; for (let y = 1; y < 89; y += 3) for (let x = 1; x < 159; x += 3) { const v = []; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) v.push(J(x + i, y + j)); v.sort((a, b) => a - b); let g = v[0] + 1 - v[8]; for (let k = 1; k < 9; k++) g = Math.max(g, v[k] - v[k - 1]); wg = Math.max(wg, g); sum += g; n++; } return { wg, mean: sum / n }; };
  const ign = worst(jitIgn), hash = worst(jitHash);
  assert.ok(ign.mean < 0.25 && ign.mean < hash.mean * 0.7, `mean largest gap: gradient noise ${ign.mean.toFixed(3)}, hash ${hash.mean.toFixed(3)}`);
});

test('the metric: a speck raises the speckle energy, an edge alone barely does; the mask takes the thin cloud away from near things', () => {
  const w = 320, h = 180, Y = new Float32Array(w * h).fill(100), M = new Uint8Array(w * h);
  for (let y = 40; y < 60; y++) for (let x = 40; x < 200; x++) M[y * w + x] = 1;
  for (let y = 0; y < h; y++) for (let x = 160; x < w; x++) Y[y * w + x] = 180; // (a clean edge)
  const e0 = speck(Y, M);
  Y[50 * w + 50] = 160; // (one speck)
  const e1 = speck(Y, M);
  assert.ok(e0.speckE < 1e-6 && e0.hf > 1, `an edge: speckE ${e0.speckE}, hf ${e0.hf}`);
  assert.ok(e1.speckE > e0.speckE && e1.specks > 0);
  const A = new Float32Array(160 * 90).fill(0.4), far = new Uint8Array(w * h).fill(1);
  for (let y = 80; y < 100; y++) for (let x = 100; x < 120; x++) far[y * w + x] = 0;
  const Mk = edgeMask(A, 160, 90, w, h, false, 0.03, 0.9, far);
  assert.equal(Mk[10 * w + 10], 1); assert.equal(Mk[90 * w + 110], 0); assert.equal(Mk[90 * w + 98], 0, 'two pixels round a near thing left out too');
  const img = { w: 960, h: 540, data: new Uint8Array(960 * 540 * 4).fill(255) };
  assert.equal(luma320(img).length, w * h);
});
