// Stage W4 of docs/worlds/kelvaris-nyxar-plan.md: Nyxar's methane lakes and Kelvaris's leads and sea ice (src/flight/lakes.js, gpu-lakes.js): the waves' height, floating by the liquid's density, the
// Beetle at the shore, thin ice refused, and no other world changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED as SEED } from '../src/space/world.js';
import { solScene } from '../tools/render-hash.mjs';
import { systemScene, v3, wetAt, relief } from '../src/flight/world3d.js';
import { SPEC, makeCraft, flyStep, waterDepthM, thinUnder } from '../src/flight/craft.js';
import { floatStep, newFloat, floats } from '../src/flight/float.js';
import { SHIP_TYPES } from '../src/flight/shiptypes.js';
import { isLakeWorld, regionsOf, regionAt, dirOf, edgeM, cracksAt, wiggle, lakeWet, iceMarginM, lakeSample, lakeDepthM, THIN_M } from '../src/flight/lakes.js';
import { LIQUIDS, liquidOf, roughFresnel } from '../src/flight/liquid.js';
import { planLakes, LAKES_FLOATS, LH } from '../src/flight/gpu-lakes.js';

const scene = () => ({ ...systemScene(SEED, 'mw1:-1.0.0.11', data.space, 1000), mt: 1000, bases: [], stations: [] });
const sc = scene(), nyxar = sc.byId.pnm, kelvaris = sc.byId.p4k;
const IDLE = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0, brake: false };
const ground = (body, n) => v3.mul(n, body.R + relief(body, n));
/** A lake's shore along a heading from its middle: { x, y, ox, oy }. */
function shoreOf(G, h) {
  const ox = Math.cos(h), oy = Math.sin(h);
  let lo = 0, hi = 0;
  while (edgeM(G, ox * hi, oy * hi) < 0) { lo = hi; hi += 100; }
  for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; (edgeM(G, ox * m, oy * m) < 0 ? (lo = m) : (hi = m)); }
  return { x: ox * lo, y: oy * lo, ox, oy };
}
/** A place along the first field's lead k where its water is open: { x, y, ax, ay (across it) }. */
function openSpot(G, k = 0) {
  const L = G.leads[k];
  for (let i = 0; i < 4000; i++) {
    const s = (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 25, w = wiggle(L, s), x = L.px + L.ux * s - L.uy * w, y = L.py + L.uy * s + L.ux * w;
    if (Math.abs(s) < L.half * 0.6 && cracksAt(G, x, y).open < -8) return { x, y, ax: -L.uy, ay: L.ux };
  }
  throw new Error('no open water on the lead');
}

test('the liquids: Nyxar is methane (450 kg/m3, index 1.27, its own reflectance, near black), Kelvaris water', () => {
  const m = liquidOf(nyxar);
  assert.equal(m, LIQUIDS.methane); assert.equal(m.rho, 450); assert.equal(m.n, 1.27);
  assert.ok(Math.abs(m.F0 - ((m.n - 1) / (m.n + 1)) ** 2) < 2e-4);
  assert.ok(roughFresnel(m, 1) === m.F0 && Math.abs(roughFresnel(m, 0) - m.rough.F90) < 1e-12 && m.rough.F90 < 1);
  assert.ok(Math.max(...m.deep) < 20, 'dark depth');
  assert.equal(liquidOf(kelvaris), LIQUIDS.water);
  assert.ok(isLakeWorld(nyxar) && isLakeWorld(kelvaris));
});

test('Nyxar: lakes and a small sea round the north pole, their waves 0.2 to 0.4 m significant; some mirror calm', () => {
  const R = regionsOf(nyxar), D = Math.PI / 180;
  assert.equal(R.length, 9); assert.ok(R[0].r >= 100_000, 'the small sea');
  for (const G of R) assert.ok(Math.asin(v3.dot(G.c, nyxar.basis[2])) > 55 * D, 'north');
  assert.ok(R.some((G) => G.trains.length === 0), 'a calm lake');
  let waved = 0;
  for (const G of R.filter((g) => g.trains.length)) {
    // the height as the flight samples it: four times the standard deviation over places and times, at the lake's middle
    let s = 0, s2 = 0, n = 0;
    for (let i = 0; i < 40; i++) for (let k = 0; k < 60; k++) {
      const h = lakeSample(nyxar, dirOf(nyxar, G, i * 3.7 - 70, (i % 7) * 5.3), 1000 + k * 0.91).h;
      s += h; s2 += h * h; n++;
    }
    const Hs = 4 * Math.sqrt(s2 / n - (s / n) ** 2);
    assert.ok(Hs > 0.2 && Hs < 0.4, `Hs ${Hs}`);
    assert.ok(G.wind.Hs >= 0.2 && G.wind.Hs <= 0.4);
    // slow: the longest train's crest goes under 3 m/s
    assert.ok(Math.max(...G.trains.map((t) => t.omega / t.k)) < 5);
    waved++;
  }
  assert.ok(waved >= 5);
});

test('the coast is the ground\'s too: flat liquid, a low shore with no wall, depth growing from the edge', () => {
  const G = regionsOf(nyxar)[0], S = shoreOf(G, 0.7), at = (d) => dirOf(nyxar, G, S.x + S.ox * d, S.y + S.oy * d);
  assert.ok(wetAt(nyxar, at(-5)) && !wetAt(nyxar, at(5)));
  assert.equal(relief(nyxar, at(-500)), 0);
  for (const d of [5, 50, 300, 1000]) assert.ok(relief(nyxar, at(d)) >= 0 && relief(nyxar, at(d)) * 1000 <= 0.05 * d + 0.1, `${d} m: ${relief(nyxar, at(d)) * 1000}`);
  assert.equal(waterDepthM(nyxar, at(5)), 0);
  assert.ok(waterDepthM(nyxar, at(-20)) < waterDepthM(nyxar, at(-200)));
  assert.ok(lakeDepthM(nyxar, dirOf(nyxar, G, 0, 0)) <= LIQUIDS.methane.maxDepth);
});

test('floating by the liquid\'s density: a ship floats in a Kelvaris opening and sinks in Nyxar\'s methane; one number in the record flips it', () => {
  const run = (body, n) => {
    const e = v3.norm(v3.cross(body.basis[2], n)), c = makeCraft('ship', v3.mul(n, body.R + 0.001), e, n, { kind: 'spin', id: body.id });
    c.spec = SHIP_TYPES.courser.spec; c.hull = 1; c.float = newFloat();
    let out;
    for (let t = 0; t < 900; t += 0.05) out = floatStep(body, c, 0.05, 1000 + t, { bed: () => -lakeDepthM(body, n) || null });
    return { out, c, h: (v3.len(c.p) - body.R) * 1000 };
  };
  const K = regionsOf(kelvaris)[0], H = K.holes[0], nk = dirOf(kelvaris, K, H.x, H.y), N = regionsOf(nyxar)[0], nn = dirOf(nyxar, N, 0, 0);
  assert.equal(floats({ spec: SHIP_TYPES.courser.spec }, kelvaris), true);
  assert.equal(floats({ spec: SHIP_TYPES.courser.spec }, nyxar), false);
  for (const T of Object.values(SHIP_TYPES)) assert.equal(floats({ spec: T.spec }, nyxar), false);
  const k = run(kelvaris, nk);
  assert.equal(k.out.sinking, false); assert.ok(k.h > -25, `afloat: ${k.h}`);
  const m = run(nyxar, nn);
  assert.equal(m.out.sinking, true); assert.ok(m.out.depth > 5, `under: ${m.out.depth}`);
  const was = LIQUIDS.methane.floatRho;
  try {
    LIQUIDS.methane.floatRho = 1025;
    assert.equal(floats({ spec: SHIP_TYPES.courser.spec }, nyxar), true);
    assert.equal(run(nyxar, nn).out.sinking, false);
  } finally { LIQUIDS.methane.floatRho = was; }
});

/** The Beetle set on the ground at `start`, heading `fwd`, driven for `secs`. */
function drive(body, start, fwd, secs, watch) {
  const s = scene(), b = s.byId[body.id], c = makeCraft('rover', ground(b, start), fwd, start, { kind: 'spin', id: b.id }), msgs = new Set();
  c.throttle = 1;
  for (let t = 0; t < secs; t += 1 / 30) { flyStep(s, c, IDLE, 1 / 30); watch(v3.norm(c.p)); if (c.msg) msgs.add(c.msg.split(':')[0]); }
  return { c, msgs };
}
test('the Beetle stops at the shore: it wades to its limit in the methane and no farther', () => {
  const G = regionsOf(nyxar)[0], S = shoreOf(G, 0.7);
  const start = dirOf(nyxar, G, S.x + S.ox * 30, S.y + S.oy * 30);
  const fwd = v3.norm(v3.add(v3.mul(G.e, -S.ox), v3.mul(G.n, -S.oy)));
  let deepest = 0;
  const { msgs } = drive(nyxar, start, fwd, 180, (n) => { deepest = Math.max(deepest, waterDepthM(nyxar, n)); });
  assert.ok(deepest > 0.3, `it went in: ${deepest}`);
  assert.ok(deepest <= SPEC.rover.water.wade + 0.25, `no deeper than it wades: ${deepest}`);
  assert.ok(msgs.has('Too deep'), [...msgs].join(', '));
});

test('Kelvaris: fields of sea ice with leads; thin ice round every crack, frozen over or not', () => {
  const R = regionsOf(kelvaris);
  assert.equal(R.length, 10);
  const G = R[0], P = openSpot(G), n = (d) => dirOf(kelvaris, G, P.x + P.ax * d, P.y + P.ay * d);
  assert.ok(lakeWet(kelvaris, n(0)) && wetAt(kelvaris, n(0)));
  assert.ok(iceMarginM(kelvaris, n(0)) < -THIN_M + 1);
  let d = 0;
  while (lakeWet(kelvaris, n(d))) d++;
  assert.ok(iceMarginM(kelvaris, n(d + 1)) < 0, 'thin beside the water');
  assert.ok(Math.abs(relief(kelvaris, n(d + 1)) * 1000 - 1.2) < 1e-6, 'the sheet');
  assert.equal(iceMarginM(nyxar, regionsOf(nyxar)[0].c), Infinity);
});

test('the Beetle won\'t drive onto thin ice, and warns', () => {
  const G = regionsOf(kelvaris)[0], P = openSpot(G);
  const start = dirOf(kelvaris, G, P.x + P.ax * 90, P.y + P.ay * 90);
  assert.ok(iceMarginM(kelvaris, start) > 10, 'a safe start');
  const fwd = v3.norm(v3.add(v3.mul(G.e, -P.ax), v3.mul(G.n, -P.ay)));
  let least = Infinity, wet = false;
  const { msgs, c } = drive(kelvaris, start, fwd, 60, (n) => { least = Math.min(least, iceMarginM(kelvaris, n)); wet ||= lakeWet(kelvaris, n); });
  assert.ok(!wet);
  assert.ok(least > -1, `stopped at the margin: ${least}`);
  assert.ok(msgs.has('Thin ice ahead'), [...msgs].join(', '));
  assert.ok(iceMarginM(kelvaris, v3.norm(c.p)) < 15, 'it did get there');
});

test('a ship set down on thin ice is warned and held over it; on the sheet well away it lands', () => {
  const G = regionsOf(kelvaris)[0], P = openSpot(G);
  const down = (dist) => {
    const s = scene(), b = s.byId.p4k;
    // the nearest place this far or farther across the lead where the ice under every foot is as asked
    let d = Math.abs(dist), c;
    const make = () => {
      const n = dirOf(b, G, P.x + P.ax * d, P.y + P.ay * d);
      const e = v3.norm(v3.cross(b.basis[2], n)), k = makeCraft('ship', v3.mul(n, b.R + 0.0012 + 0.006), e, n, { kind: 'spin', id: 'p4k' });
      k.spec = SHIP_TYPES.linnet.spec; k.p = v3.mul(n, b.R + 0.0012 + 0.003 + k.spec.clear); k.gear = true; k.waterLanding = true;
      return k;
    };
    c = make();
    if (dist > 0) while (thinUnder(b, { ...c, p: v3.mul(v3.norm(c.p), b.R + 0.0012 + c.spec.clear) }, v3.norm(c.p)) && d < 2000) { d += 20; c = make(); }
    const msgs = new Set();
    for (let t = 0; t < 40; t += 1 / 30) { flyStep(s, c, { ...IDLE, up: -0.4 }, 1 / 30); if (c.msg) msgs.add(c.msg.split(':')[0]); if (c.mode === 'landed') break; }
    return { c, msgs, b };
  };
  let edge = 0; // (just past the water's edge: on thin ice beside the lead)
  while (lakeWet(kelvaris, dirOf(kelvaris, G, P.x + P.ax * edge, P.y + P.ay * edge))) edge++;
  const thin = down(-(edge + 8));
  assert.notEqual(thin.c.mode, 'landed');
  assert.ok(thin.msgs.has('Thin ice'), [...thin.msgs].join(', '));
  assert.ok((v3.len(thin.c.p) - thin.b.R - thin.c.spec.clear) * 1000 > 1.2, 'held over the ice');
  const sound = down(150);
  assert.equal(sound.c.mode, 'landed', [...sound.msgs].join(', '));
  assert.ok(!sound.msgs.has('Thin ice'));
});

test('no other world is touched: no lake, no thin ice, water\'s own record', () => {
  const { scene: sol } = solScene();
  for (const b of [...sol.bodies, ...sc.bodies.filter((x) => x.id !== 'pnm' && x.id !== 'p4k')]) {
    assert.equal(isLakeWorld(b), false, b.name);
    assert.equal(liquidOf(b), LIQUIDS.water, b.name);
    assert.equal(iceMarginM(b, [1, 0, 0]), Infinity);
    assert.equal(planLakes({ body: b }, { W: 320, H: 180, focal: 200 }), null);
  }
  assert.equal(sc.byId.pnm.seas, false); assert.equal(sc.byId.p4k.seas, false); // (not the sea machinery: weather and the other passes see no seas)
});

test('the card\'s plan: the nearest regions round an eye over a lake, none far from any', () => {
  const G = regionsOf(nyxar)[0], out = new Float32Array(LAKES_FLOATS);
  const c = { body: nyxar, eyeB: v3.mul(G.c, nyxar.R + 0.02), fB: G.e, rB: G.n, uB: G.c, Lb: G.c, mt: 1000, sky: [200, 120, 60], hazeC: [150, 100, 60], hor: 10, atmo: 1 };
  const P = planLakes(c, { W: 320, H: 180, focal: 200 }, out);
  assert.ok(P && P.regions >= 1);
  assert.ok(Math.abs(out[LH.EYE * 4] - 20) < 0.01, 'the eye\'s height');
  assert.equal(planLakes({ ...c, eyeB: v3.mul(G.c, -(nyxar.R + 0.02)) }, { W: 320, H: 180, focal: 200 }), null);
});
