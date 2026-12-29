// Lightning placed in the storm (lightning3d.js, docs/lightning/): the same flash from the same seed and place, at any frame rate; its leader, stroke and re-strikes timed
// as the physics has them; laid in the decks where its kind belongs, fixed in the giant's turning frame, so it moves on the picture as the view does; its thunder from its
// channel's true distances.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newFlash, flashStep, eachLit, packFlashes, thunderOf3d, lightsOf, flashPlan, kindOf, KINDS, KIND_NAMES, SEG, HEAR_KM, STROKE_TAU, toBody } from '../src/flight/lightning3d.js';
import { SOUND_KMS } from '../src/flight/lightning.js';
import { cloudBands, LAYOUTS } from '../src/flight/atmosphere.js';

const B = cloudBands({ id: 'test', referenceTempK: 165 / 0.8459677419354839 }, 24.8, 2); // (a giant whose decks are Mavis 1102's own heights: scale k = 1)
const R = 69000, OB = [R + 3, 0, 0];
/** A flash run to its end at fps, from t0. Returns { F, strikeAt, frames: [{ t, ph }] }. */
function run(o, fps = 60, t0 = 10, until = 3) {
  const F = newFlash({ OB, R, B, ...o }), frames = [];
  for (let t = t0; t < t0 + until; t += 1 / fps) { const ph = flashStep(F, t); frames.push({ t, ph: ph && { ...ph } }); if (!ph && F.strikeAt != null) break; }
  return { F, strikeAt: F.strikeAt, frames };
}

test('the decks are layout 2\'s (the research mapped the kinds onto them)', () => {
  assert.equal(B.layout, 2);
  assert.deepEqual(LAYOUTS[2].deck.slice(0, 1), [-5]); assert.deepEqual(LAYOUTS[2].low.slice(0, 1), [-33]); assert.deepEqual(LAYOUTS[2].water.slice(0, 1), [-64]);
});

test('the same channel from the same seed and place; another seed, another channel', () => {
  for (const kind of KIND_NAMES) {
    const a = run({ seed: 77, kind }).F, b = run({ seed: 77, kind }).F, c = run({ seed: 78, kind }).F;
    assert.ok(a.segs && a.segs.length > 20 * SEG, `${kind}: a channel laid out`);
    assert.deepEqual([...a.segs], [...b.segs], `${kind}: the same`);
    assert.notDeepEqual([...a.segs].slice(0, 60), [...c.segs].slice(0, 60), `${kind}: another`);
  }
});

test('the same at any frame rate: the strike lands at the same moment and shows the same', () => {
  for (const kind of ['down', 'crawl']) {
    const a = run({ seed: 5, kind }, 30), b = run({ seed: 5, kind }, 144);
    assert.ok(Math.abs(a.strikeAt - b.strikeAt) < 1e-9, `${kind}: ${a.strikeAt} vs ${b.strikeAt}`);
    const t = a.strikeAt + 0.05;
    const pa = flashStep(a.F, t), pb = flashStep(b.F, t);
    assert.ok(Math.abs(pa.k - pb.k) < 1e-9);
  }
});

test('the timing: a glow first, the leader at its speed, the stroke, 2-4 re-strikes at 35 ms or more apart, dim between, then gone', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const kind = KIND_NAMES[seed % 4], { F, strikeAt, frames } = run({ seed, kind });
    const P = F.plan, n = P.strokes.length - 1;
    assert.ok(n >= KINDS[kind].strokes[0] && n <= KINDS[kind].strokes[1], `${kind} ${seed}: ${n} re-strikes`);
    for (let i = 1; i < P.strokes.length; i++) assert.ok(P.strokes[i].t - P.strokes[i - 1].t >= 0.035 - 1e-9, 'strokes apart');
    assert.equal(frames[0].ph.phase, 'pre', 'the cloud glows before any channel');
    assert.ok(frames.some((f) => f.ph && f.ph.phase === 'leader'), 'a leader');
    // the leader takes about its length over its speed (the model's own steps make it a little more or less)
    const lead = strikeAt - (F.born + P.pre), est = F.len / KINDS[kind].speed;
    assert.ok(lead > est * 0.25 && lead < est * 4, `${kind} ${seed}: leader ${lead.toFixed(3)} s against ${est.toFixed(3)}`);
    // at the first stroke the struck path is at full light; between strokes it falls back dim
    const k0 = flashStep(F, strikeAt + 0.001).k;
    assert.ok(k0 > 0.9, `stroke ${k0}`);
    if (P.strokes[1].t > 0.1 && !P.strokes[0].cc) assert.ok(flashStep(F, strikeAt + P.strokes[1].t - 0.005).k < 0.15, 'dim between strokes');
    assert.ok(flashStep(F, strikeAt + P.strokes[1].t + 0.001).k > 0.3, 'the re-strike');
    assert.equal(flashStep(F, strikeAt + P.end + 0.01), null, 'over');
    assert.ok(STROKE_TAU < 0.05);
  }
  assert.equal(kindOf(0), 'crawl'); assert.equal(kindOf(0.999), 'deep');
  assert.deepEqual(flashPlan('down', 9), flashPlan('down', 9));
});

test('the leader shows only as far as it has come, the stroke the whole tree; branches dimmer than the struck path', () => {
  const { F, strikeAt } = run({ seed: 21, kind: 'down' });
  const lit = (t) => { flashStep(F, t); const out = []; eachLit(F, (o, L) => out.push({ o, L, main: F.segs[o + 8] > 0.5, t: F.segs[o + 6] })); return out; };
  const early = lit(strikeAt - 0.6 * (F.hitStep / F.rate)), late = lit(strikeAt - 0.05 * (F.hitStep / F.rate)), stroke = lit(strikeAt + 0.002);
  assert.ok(early.length < late.length && late.length <= stroke.length, `${early.length} < ${late.length} <= ${stroke.length}`);
  assert.ok(early.every((s) => s.t <= 0.45), 'the leader no farther than its front');
  const mainL = stroke.filter((s) => s.main).map((s) => s.L), brL = stroke.filter((s) => !s.main).map((s) => s.L), avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  assert.ok(mainL.length > 10 && brL.length > 10 && avg(mainL) > 1.5 * avg(brL), 'the struck path brightest');
});

test('each kind in its deck: crawlers along the main deck\'s base, intra-cloud in it, bolts down to the NH4SH deck or on, deep ones in the water deck', () => {
  const base = B.deck.mid - 0.8 * B.deck.down;
  for (let seed = 1; seed <= 6; seed++) {
    const h = (kind) => { const F = run({ seed, kind }).F, zs = []; for (let o = 0; o < F.segs.length; o += SEG) zs.push(F.segs[o + 2], F.segs[o + 5]); return { lo: Math.min(...zs), hi: Math.max(...zs), F }; };
    const c = h('crawl'), i = h('intra'), d = h('down'), w = h('deep');
    assert.ok(c.lo > base - 3 && c.hi < base + 3, `crawl ${c.lo.toFixed(1)}..${c.hi.toFixed(1)} round the base ${base.toFixed(1)}`);
    assert.ok(i.lo > B.deck.mid - B.deck.down * 1.5 && i.hi < B.deck.mid + B.deck.up, `intra ${i.lo.toFixed(1)}..${i.hi.toFixed(1)}`);
    assert.ok(d.hi > base && d.hi < B.deck.mid + 2 && d.lo < B.low.mid + B.low.up + 2, `down ${d.lo.toFixed(1)}..${d.hi.toFixed(1)}`);
    assert.ok(w.hi < B.low.mid - B.low.down && w.lo > B.water.mid - B.water.down * 2, `deep ${w.lo.toFixed(1)}..${w.hi.toFixed(1)}`);
    // (level: the crawler runs far, the bolt reaches down)
    assert.ok(c.F.len > 15 && d.hi - d.lo > 15);
  }
});

test('placed in the giant\'s turning frame: in front of the camera it is ahead; the view turned, it moves the other way on the picture; nearer when you fly to it', () => {
  const up = [1, 0, 0], ahead = [0, 1, 0], side = [0, 0, 1];
  const F = run({ seed: 3, kind: 'down', dist: 15, toward: ahead }).F;
  flashStep(F, F.strikeAt + 0.002);
  const view = (OBv, f, r, u) => packFlashes([F], { OB: OBv, f, r, u });
  const mean = (P) => { const m = [0, 0, 0]; for (let i = 0; i < P.n; i++) for (let c = 0; c < 3; c++) m[c] += (P.data[i * 8 + c] + P.data[i * 8 + 4 + c]) / (2 * P.n); return m; };
  // (the camera's axes, body-fixed: looking along +y, right +z (y cross x, so right is ahead x up), up +x)
  const a = mean(view(OB, ahead, [0, 0, -1], up));
  assert.ok(a[2] > 8000 && a[2] < 22000, `ahead, ~15 km (${(a[2] / 1000).toFixed(1)} km)`);
  assert.ok(a[1] < 0, 'below the eye (it hangs from the main deck, the eye at 3 km)');
  // turned a little to the right: the flash moves left on the picture
  const yaw = 0.2, f2 = [0, Math.cos(yaw), -Math.sin(yaw)], r2 = [0, -Math.sin(yaw), -Math.cos(yaw)], b = mean(view(OB, f2, r2, up));
  assert.ok(b[0] / b[2] < a[0] / a[2] - 0.15, `left: ${(a[0] / a[2]).toFixed(3)} -> ${(b[0] / b[2]).toFixed(3)}`);
  // flown 5 km toward it: 5 km nearer
  const c = mean(view([OB[0], OB[1] + 5, OB[2]], ahead, [0, 0, -1], up));
  assert.ok(Math.abs(a[2] - c[2] - 5000) < 50, `${((a[2] - c[2]) / 1000).toFixed(2)} km nearer`);
  // and its lights are where its channel is (body-fixed), the spot on the deck's top over it
  const Ls = lightsOf(F);
  assert.ok(Ls.length >= 4);
  const p = toBody(F, [0, 0, 0]);
  assert.ok(Ls.every((L) => Math.hypot(L.p[0] - p[0], L.p[1] - p[1], L.p[2] - p[2]) < F.len + 10));
  assert.ok(side.length === 3);
});

test('thunder from the channel as it lies: it starts when its nearest stretch is heard; farther, later; past hearing, none', () => {
  const near = run({ seed: 4, kind: 'crawl', dist: 4 }).F, far = run({ seed: 4, kind: 'crawl', dist: 18 }).F, deep = run({ seed: 4, kind: 'deep', dist: 5 }).F;
  const tn = thunderOf3d(near, OB), tf = thunderOf3d(far, OB);
  assert.ok(tn && tf && tf.delay > tn.delay, `${tn.delay.toFixed(1)} s, then ${tf.delay.toFixed(1)} s`);
  // the first of it arrives from the nearest cell of the channel, at the speed of sound
  let dmin = Infinity;
  for (const q of near.cellsP) { const p = toBody(near, q); dmin = Math.min(dmin, Math.hypot(p[0] - OB[0], p[1] - OB[1], p[2] - OB[2])); }
  assert.ok(Math.abs(tn.delay - dmin / SOUND_KMS) < 0.6 / SOUND_KMS, `${tn.delay.toFixed(2)} vs ${(dmin / SOUND_KMS).toFixed(2)}`);
  assert.ok(tn.delay < 30 && tf.delay < 30, 'under 30 s (the play test\'s check)');
  assert.equal(thunderOf3d(deep, OB), null, `a deep flash ${HEAR_KM}+ km down is past hearing`);
});
