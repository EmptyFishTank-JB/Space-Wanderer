// The card's lightning as one ribbon (lightning3d.js packFlashes, ribbon-rows.js, gpu-lightning-glsl.js; docs/lightning/README.md "The channel as a ribbon"): the owner saw a
// bright dot (and its glare cross) at every kink, the pieces' round ends overlapping under added light. Here: the pieces laid chain by chain and linked at their joints; the
// light and width the same on both sides of a joint; a branch fading in from its fork; no long straight piece at any distance, the kinks fixed on the channel; the same from
// the same flash; the afterglow's warmth; the sprites' and elves' pieces linked too; and, in a copy of the shader's sums, a kink no brighter than the channel beside it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newFlash, flashStep, packFlashes, eachLit, RIBBON, BOLT, SEG } from '../src/flight/lightning3d.js';
import { packTles } from '../src/flight/tle3d.js';
import { extOf, capOf, linkRows, setRowExt } from '../src/flight/ribbon-rows.js';
import { cloudBands } from '../src/flight/atmosphere.js';

assert.equal(BOLT.real, true, 'the research\'s look by default (the owner: "whatever makes it more real"; ?bolt=classic for the earlier)'); // (edited 2027-01-02: the default is now the realistic look)
BOLT.real = true; // (the research's look for the tests below but the classic's own)
const B = cloudBands({ id: 'test', referenceTempK: 165 / 0.8459677419354839 }, 24.8, 2);
const R = 69000, OB = [R + 3, 0, 0], up = [1, 0, 0], ahead = [0, 1, 0], right = [0, 0, -1];
function struck(o, t0 = 10) {
  const F = newFlash({ OB, R, B, ...o });
  for (let t = t0; F.strikeAt == null && t < t0 + 5; t += 1 / 240) flashStep(F, t);
  return F;
}
const view = (o = {}) => ({ OB, f: ahead, r: right, u: up, focal: 280, ...o });
const row = (P, r) => { const d = P.data, o = r * 8, E = extOf(d), c = capOf(d), e = r * 4; return { a: [d[o], d[o + 1], d[o + 2]], hwA: d[o + 3], b: [d[o + 4], d[o + 5], d[o + 6]], Lb: d[o + 7], prev: [E[e], E[e + 1], E[e + 2]], La: E[e + 3], next: [E[c * 4 + e], E[c * 4 + e + 1], E[c * 4 + e + 2]], warm: E[c * 4 + e + 3], hwB: E[c * 8 + e] }; };
const same = (p, q) => p[0] === q[0] && p[1] === q[1] && p[2] === q[2];

test('the tree laid as chains: every stretch once, each chain end to end, the struck path first, the branches fading in from their forks', () => {
  const F = struck({ seed: 5, kind: 'down', dist: 8, toward: ahead }), ch = F.chain, S = F.segs, n = S.length / SEG;
  assert.equal(ch.order.length, n);
  assert.equal(new Set(ch.order).size, n, 'each stretch once');
  let joints = 0;
  for (let j = 1; j < n; j++) {
    if (ch.start[j]) continue;
    const a = ch.order[j - 1] * SEG, b = ch.order[j] * SEG;
    assert.ok(S[a + 3] === S[b] && S[a + 4] === S[b + 1] && S[a + 5] === S[b + 2], 'a chain runs end to end, to the bit');
    assert.ok(Math.abs(ch.arc[j] - ch.arc[j - 1] - Math.hypot(S[a + 3] - S[a], S[a + 4] - S[a + 1], S[a + 5] - S[a + 2])) < 1e-3, 'the arc carried along it');
    joints++;
  }
  assert.ok(joints > n * 0.6, `${joints} joints of ${n}`);
  assert.equal(ch.start[0], 1, 'the first chain starts where the channel began');
  assert.ok(S[ch.order[0] * SEG + 8] > 0.5, 'the struck path first');
  assert.ok([...ch.start].filter((x) => x === 2).length > 5, 'branches, each its own chain');
});

test('packed: linked at every joint, the light and width the same on both sides; a fork starts from nothing; a lone end stays its own', () => {
  const F = struck({ seed: 5, kind: 'down', dist: 8, toward: ahead });
  flashStep(F, F.strikeAt + 0.002);
  const P = packFlashes([F], view());
  assert.ok(P.nC > 200 && P.n > P.nC, `${P.nC} cores, ${P.n - P.nC} glows`);
  let linked = 0, zeroStarts = 0, ends = 0;
  for (let r = 0; r < P.nC; r++) {
    const x = row(P, r);
    if (r + 1 < P.nC && same(x.b, row(P, r + 1).a)) {
      const y = row(P, r + 1);
      assert.ok(same(x.next, y.b) && same(y.prev, x.a), 'each knows the other');
      assert.ok(Math.abs(y.La - x.Lb) < 1e-5 * (1 + x.Lb), 'the light continuous through the joint (to float32 rounding)');
      assert.equal(y.hwA, x.hwB, 'and the width');
      linked++;
    } else { assert.ok(same(x.next, x.b), 'an end: its own point'); ends++; }
    if (same(x.prev, x.a) && x.La === 0) zeroStarts++;
  }
  assert.ok(linked > 0.85 * P.nC, `${linked} of ${P.nC} pieces linked to the next (${ends} ends)`);
  assert.ok(zeroStarts > 5, `${zeroStarts} branches fading in from their forks`);
  // the glows the same way, on their own rows
  let gl = 0;
  for (let r = P.nC; r + 1 < P.n; r++) if (same(row(P, r).b, row(P, r + 1).a)) { gl++; assert.ok(Math.abs(row(P, r + 1).La - row(P, r).Lb) < 1e-5 * (1 + row(P, r).Lb)); }
  assert.ok(gl > 0.6 * (P.n - P.nC));
});

test('no long straight piece at any distance: each stretch halved until its pieces are ~RIBBON.px on the picture (or RIBBON.m long); the kinks fixed on the channel', () => {
  for (const dist of [8, 16, 40]) {
    const F = struck({ seed: 11, kind: 'down', dist, toward: ahead });
    flashStep(F, F.strikeAt + 0.002);
    const P = packFlashes([F], view({ f: [-Math.SQRT1_2, Math.SQRT1_2, 0], u: [Math.SQRT1_2, Math.SQRT1_2, 0] })), px = []; // (looking 45 degrees down: the bolt hangs below the eye)
    for (let r = 0; r < P.nC; r++) {
      const x = row(P, r);
      if (x.a[2] < 100 || x.b[2] < 100) continue;
      if (![x.a, x.b].every((q) => Math.abs(q[0] / q[2]) < 1 && Math.abs(q[1] / q[2]) < 1)) continue; // (within 45 degrees of ahead: on the picture of a wide lens)
      px.push(280 * Math.hypot(x.a[0] / x.a[2] - x.b[0] / x.b[2], x.a[1] / x.a[2] - x.b[1] / x.b[2]));
    }
    px.sort((p, q) => p - q);
    const p95 = px[Math.floor(px.length * 0.95)];
    assert.ok(p95 < RIBBON.px * 2.2, `${dist} km: 95 % of pieces under ${p95.toFixed(1)} px (${P.nC} cores)`);
  }
  // nearer, more kinks; the coarse points are the same points from either eye (only finer ones added)
  const F = struck({ seed: 11, kind: 'down', dist: 12, toward: ahead });
  flashStep(F, F.strikeAt + 0.002);
  const budget = RIBBON.budget;
  RIBBON.budget = 1e6; // (no budget here: nearer, it would halve every stretch once less)
  const far = packFlashes([F], view(), new Float32Array(20000 * 8), 20000), near = packFlashes([F], view({ OB: [OB[0], OB[1] + 6, OB[2]] }), new Float32Array(20000 * 8), 20000); // (room for them all)
  RIBBON.budget = budget;
  assert.ok(near.nC > far.nC, `${far.nC} -> ${near.nC} pieces`);
  let found = 0, tot = 0;
  for (let r = 0; r < far.nC; r += 7) {
    const p = row(far, r).a;
    if (p[2] < 6500) continue; // (behind the nearer eye: rightly left out there)
    tot++;
    for (let q = 0; q < near.nC; q++) { const x = row(near, q).a; if (Math.hypot(p[0] - x[0], p[1] - x[1], p[2] - x[2] - 6000) < 0.5) { found++; break; } }
  }
  assert.ok(found > 0.9 * tot, `${found} of ${tot} far points among the near ones`);
});

test('within budget; the same from the same flash; rows beyond the picture left out', () => {
  const F = struck({ seed: 5, kind: 'down', dist: 3, toward: ahead });
  flashStep(F, F.strikeAt + 0.002);
  const a = packFlashes([F], view()), b = packFlashes([F], view());
  assert.ok(a.nC <= RIBBON.budget * 1.05, `${a.nC} cores`);
  assert.deepEqual([...a.data.subarray(0, a.n * 8)], [...b.data.subarray(0, b.n * 8)]);
  const c = packFlashes([F], view({ tx: 0.57, ty: 0.32 }));
  assert.ok(c.nC < a.nC, `${a.nC} -> ${c.nC} on a 320 x 180 picture`);
});

test('the afterglow: a fresh stroke white (warmth 0), the channel after its last stroke warming toward orange-red', () => {
  const F = struck({ seed: 5, kind: 'down', dist: 8, toward: ahead }), st = F.plan.strokes, last = st[st.length - 1].t;
  const warm = (dt) => { flashStep(F, F.strikeAt + dt); const P = packFlashes([F], view()); return P.nC ? row(P, 0).warm : null; };
  assert.ok(warm(0.001) < 0.05, 'the first stroke');
  const w1 = warm(last + 0.06), w2 = warm(last + 0.11);
  assert.ok(w1 > 0.4 && w2 >= w1 - 1e-6, `after the last stroke: ${w1.toFixed(2)}, ${w2.toFixed(2)}`);
});

test('the sprites\' and elves\' pieces linked too (an elf\'s ring mitered, not beaded)', () => {
  const F = struck({ seed: 22, kind: 'super', dist: 700, tle: 'elf', Ld: [-1, 0, 0], toward: ahead });
  flashStep(F, F.strikeAt + F.tle[0].at + 0.012);
  const out = new Float32Array(4096 * 8), n = packTles([F], view(), out, 50), P = { data: out };
  assert.ok(n >= 64);
  let linked = 0;
  for (let r = 50; r < 50 + n - 1; r++) if (same(row(P, r).next, row(P, r + 1).b)) linked++;
  assert.ok(linked >= 60, `${linked} joints`);
});

// (the shader's sums, copied: a piece's core profile, kept to its side of each joint's bisector (gpu-lightning-glsl.js FLASH_FS), or not (the old capsules))
function splat(rows, mitered, w, h) {
  const img = new Float64Array(w * h);
  rows.forEach((r, i) => {
    const s0 = r.a, s1 = r.b, d = [s1[0] - s0[0], s1[1] - s0[1]], l = Math.hypot(d[0], d[1]), dir = [d[0] / l, d[1] / l];
    const nrm = (p, q) => { const h = [p[0] + q[0], p[1] + q[1]], k = Math.hypot(h[0], h[1]); return [h[0] / k, h[1] / k]; };
    const unit = (p, q) => { const v = [q[0] - p[0], q[1] - p[1]], k = Math.hypot(v[0], v[1]); return [v[0] / k, v[1] / k]; };
    const m0 = mitered && i > 0 ? nrm(unit(rows[i - 1].a, s0), dir) : null, m1 = mitered && i + 1 < rows.length ? nrm(dir, unit(s1, rows[i + 1].b)) : null;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = [x + 0.5, y + 0.5];
      if (m0 && (p[0] - s0[0]) * m0[0] + (p[1] - s0[1]) * m0[1] < 0) continue;
      if (m1 && (p[0] - s1[0]) * m1[0] + (p[1] - s1[1]) * m1[1] >= 0) continue;
      const t = Math.max(0, Math.min(1, ((p[0] - s0[0]) * d[0] + (p[1] - s0[1]) * d[1]) / (l * l))), q = [s0[0] + d[0] * t - p[0], s0[1] + d[1] * t - p[1]];
      img[y * w + x] += Math.exp(-0.5 * (q[0] * q[0] + q[1] * q[1]) / (0.64 * 16));
    }
  });
  return img;
}
test('in the shader\'s sums: a zigzag\'s kinks no brighter than its pieces when mitered; the old round ends doubled them', () => {
  const pts = [];
  for (let i = 0; i <= 12; i++) pts.push([4 * (6 + i * 4), 4 * (20 + (i % 2 ? 2.2 : -2.2) + (i % 3) * 0.7)]); // (on a grid 4 times finer than the pixels)
  const rows = pts.slice(1).map((b, i) => ({ a: pts[i], b }));
  const peak = (img) => Math.max(...img), mid = (img) => { let m = 0; for (const r of rows) { const x = Math.floor((r.a[0] + r.b[0]) / 2), y = Math.floor((r.a[1] + r.b[1]) / 2); for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) m = Math.max(m, img[(y + dy) * 256 + x + dx]); } return m; };
  const mit = splat(rows, true, 256, 160), cap = splat(rows, false, 256, 160);
  assert.ok(peak(mit) / mid(mit) < 1.15, `mitered: kinks ${(peak(mit) / mid(mit)).toFixed(2)} x the pieces`);
  assert.ok(peak(cap) / mid(cap) > 1.3, `capsules: kinks ${(peak(cap) / mid(cap)).toFixed(2)} x the pieces (the owner's dots)`);
});

test('the side rows: linkRows links only what meets to the bit; setRowExt writes its own plane slots', () => {
  const d = new Float32Array(8 * 8);
  const put = (r, a, b) => { d.set([...a, 1], r * 8); d.set([...b, 1], r * 8 + 4); setRowExt(d, r, 0.5, 0.25, 2); };
  put(0, [0, 0, 10], [1, 0, 10]); put(1, [1, 0, 10], [2, 1, 10]); put(2, [5, 5, 10], [6, 5, 10]);
  assert.equal(linkRows(d, 0, 3), 1);
  const E = extOf(d), c = capOf(d);
  assert.deepEqual([...E.subarray(4, 7)], [0, 0, 10], 'row 1 knows row 0');
  assert.deepEqual([...E.subarray(c * 4, c * 4 + 3)], [2, 1, 10], 'row 0 knows row 1');
  assert.deepEqual([...E.subarray(8, 11)], [5, 5, 10], 'row 2 alone');
  assert.equal(E[c * 4 + 3], 0.25); assert.equal(E[c * 8], 2);
});

test('the classic look (the default): one piece a stretch, each its own brightness blended through its joints, no warmth, no glow rows; joined and faded in the same', () => {
  BOLT.real = false;
  try {
    const F = struck({ seed: 5, kind: 'down', dist: 8, toward: ahead }), st = F.plan.strokes;
    flashStep(F, F.strikeAt + 0.002);
    const P = packFlashes([F], view());
    let lit = 0, Lsum = 0;
    eachLit(F, (o, L) => { lit++; Lsum += L; });
    assert.equal(P.n, P.nC, 'no glow rows: the card draws the glow on the cores');
    assert.equal(P.nC, lit, `one piece a stretch (${lit})`);
    let linked = 0, Lrows = 0;
    for (let r = 0; r < P.nC; r++) {
      const x = row(P, r);
      Lrows += 0.5 * (x.La + x.Lb);
      assert.equal(x.warm, 0);
      if (r + 1 < P.nC && same(x.b, row(P, r + 1).a)) { linked++; assert.ok(Math.abs(row(P, r + 1).La - x.Lb) < 1e-5 * (1 + x.Lb)); }
    }
    assert.ok(linked > 0.8 * P.nC, `${linked} of ${P.nC} linked`);
    assert.ok(Math.abs(Lrows / Lsum - 1) < 0.25, `about as bright as before (${(Lrows / Lsum).toFixed(2)} of eachLit's light)`);
    flashStep(F, F.strikeAt + st[st.length - 1].t + 0.07);
    const Q = packFlashes([F], view());
    for (let r = 0; r < Q.nC; r++) assert.equal(row(Q, r).warm, 0, 'no afterglow color in the classic');
  } finally { BOLT.real = true; }
});
