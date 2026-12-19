// The clouds at the switch: the ball's sheet and the near mesh are one layer (gpu-sea-glsl.js SEA_FS_TOP over the land and the sea below the handoff, the ball's land under the clouds' shadow),
// the gate ?nearcloud=0 gives the old split back, and the sheet's place from a high eye is the ball's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gpuNearCloudWanted } from '../src/render/gpu/context.js';
import { SEA_FS_TOP, SEA_FS_FAR, SEA_FS_MESH, SEA_FS_SKY } from '../src/flight/gpu-sea-glsl.js';
import { OCEAN_FS } from '../src/flight/gpu-ocean-glsl.js';
import { SFLAG } from '../src/flight/gpu-sea.js';
import { OFLAG } from '../src/flight/gpu-ocean.js';
import { GpuSea } from '../src/flight/gpu-sea-draw.js';
import { CLOUD_H } from '../src/flight/sea-draw.js';

test('?nearcloud=0 is the gate, and only that', () => {
  assert.equal(gpuNearCloudWanted(''), true);
  assert.equal(gpuNearCloudWanted('?gpusea=1'), true);
  assert.equal(gpuNearCloudWanted('?nearcloud=1'), true);
  assert.equal(gpuNearCloudWanted('?nearcloud=0'), false);
  assert.equal(gpuNearCloudWanted('?skipmenu=1&nearcloud=0&gpusea=1'), false);
  assert.equal(gpuNearCloudWanted('?xnearcloud=0'), true);
});

test('the flags are their own bits (the sea block\'s NCLOUD, the ball\'s LSHADE)', () => {
  const bits = Object.values(SFLAG);
  assert.equal(new Set(bits).size, bits.length);
  assert.ok(SFLAG.NCLOUD > 0 && (SFLAG.NCLOUD & (SFLAG.NCLOUD - 1)) === 0);
  const ob = Object.values(OFLAG);
  assert.equal(new Set(ob).size, ob.length);
  assert.ok(OFLAG.LSHADE > 0 && (OFLAG.LSHADE & (OFLAG.LSHADE - 1)) === 0);
  assert.ok(OCEAN_FS.includes(`const int LSHADE = ${OFLAG.LSHADE};`), 'the ball\'s GLSL has the same bit');
});

test('the sheet from above: one pass, the library\'s cloudAt, the sea\'s own air, a depth written on every path', () => {
  assert.match(SEA_FS_TOP, /uniform int uMode;/);
  assert.match(SEA_FS_TOP, /cloudAt\(fuv\.x, fuv\.y, tm, dist \/ FOC, 5\)/);
  assert.match(SEA_FS_TOP, /seaAir\(uS\[SH_CCOL\]\.xyz \* sh, dist, v, up, CLOUD_H, mu, lamG\)/);
  assert.match(SEA_FS_TOP, /fsSilver/);
  // gl_FragDepth is written before the first return of either mode (a path that leaves it unwritten leaves it undefined: the first picture of this pass showed nothing)
  assert.ok(SEA_FS_TOP.indexOf('gl_FragDepth =') > 0 && SEA_FS_TOP.indexOf('gl_FragDepth =') < SEA_FS_TOP.indexOf('if (uMode == 1)'));
  // and the depth pass keeps what is past half opaque
  assert.match(SEA_FS_TOP, /if \(a <= 0\.5\) discard;/);
});

test('with the top pass the sea leaves the sheet from above to it, and the underside over the sky stays the sea\'s', () => {
  for (const fs of [SEA_FS_MESH, SEA_FS_FAR]) assert.ok(fs.includes('(fl & SF_NCLOUD) == 0'), 'the sea\'s own sheet is gated by the flag');
  assert.ok(!SEA_FS_SKY.includes('(fl & SF_NCLOUD)'), 'the underside is not gated: the top pass is for the eye over the deck');
});

test('the ball\'s land takes the clouds\' shadow by the sea\'s rule (700 m footprint at least, two octaves, 0.72), the cloud itself unshadowed', () => {
  assert.match(OCEAN_FS, /\(FLAGS & LSHADE\) != 0 && lam > 0\.02/);
  assert.match(OCEAN_FS, /shG = 0\.03 \+ lsSunSoft\(lam\) \* \(1\.0 - 0\.72 \* cloudAt\(/);
  assert.match(OCEAN_FS, /footM > SHADE_FOOT \? footM : SHADE_FOOT, 2\)/);
  assert.match(OCEAN_FS, /c = c \* \(1\.0 - ca\) \* shG \+ CC \* \(sh \* ca\);/);
});

test('which frames the top pass draws: clouds in the world, the eye over the deck, not asked off', () => {
  const nc = (F) => GpuSea.prototype.nearCloud.call(null, F);
  assert.equal(nc({ clouds: true, above: true }), true);
  assert.equal(nc({ clouds: true, above: false }), false, 'under the deck the sky pass draws the underside');
  assert.equal(nc({ clouds: false, above: true }), false, 'a world without clouds (or without air) draws none');
  assert.equal(nc(null), false);
});

test('the sheet\'s place from high up: the ray\'s exact hit on the sphere 2 km up is the ball\'s flat parallax to a few meters', () => {
  const R = 7302, CH = CLOUD_H / 1000, Rs = R + CH;
  const norm = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  for (const alt of [295, 100, 20]) for (const pitch of [0.35, 0.62, 1.0, 1.4]) {
    // the eye alt km over the sea on the z axis, the ray `pitch` below the horizontal toward +x
    const o = [0, 0, R + alt], d = norm([Math.cos(pitch), 0, -Math.sin(pitch)]);
    const hit = (Rr) => { const b = dot(o, d), c = dot(o, o) - Rr * Rr, disc = b * b - c; return -b - Math.sqrt(disc); };
    const tg = hit(R), ts = hit(Rs), g = o.map((x, i) => x + d[i] * tg), s = o.map((x, i) => x + d[i] * ts);
    // the ball: the ground point less the ray's way back by 2 km over the cosine to the ground's up (cloudSheet: s = CLOUD_H / 1000 / mu, the point t - v s)
    const mu = -dot(d, norm(g)), back = CH / mu, ball = g.map((x, i) => x - d[i] * back);
    const off = Math.hypot(s[0] - ball[0], s[1] - ball[1], s[2] - ball[2]) * 1000; // meters
    assert.ok(off < 0.02 * back * 1000, `alt ${alt} pitch ${pitch}: ${off.toFixed(0)} m apart over a ${(back * 1000).toFixed(0)} m offset`);
  }
});
