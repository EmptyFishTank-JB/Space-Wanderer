// The ground check (src/flight/landing-scan.js): advice in the last kilometer of a geared approach. It reads the ground the way touchdown does, so what it calls
// steep is what the ship slides off; water, slope and rock under the gear each warn; a drift looks ahead; it never says all-clear. The ground is injected (hAt, wet).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { systemScene, atLatLon, v3 } from '../src/flight/world3d.js';
import { makeCraft, placeOnGround, settleOn, bellyRoom, maxSlopeOf } from '../src/flight/craft.js';
import { scanAt, judge, landingScan, scanState, LandingScanner, SLOPE_CAUTION, CLEAR_HOLD_S, SCAN_DT, SCAN_KM } from '../src/flight/landing-scan.js';

const D = Math.PI / 180, sol = getSystem(MW1_SEED, 'real:sol', data.space);
const sc = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt); sc.t = 0;
const luna = sc.byId.luna, n0 = atLatLon(luna, 10 * D, 20 * D);
/** A craft over Luna, gear down, `m` meters over the ground (km units inside), heading north. */
function flying(kind = 'ship', m = 300, v = [0, 0, 0]) {
  const c = makeCraft(kind, [0, 0, 0]); placeOnGround(sc, c, 'luna', n0, [0, 0, 1]);
  c.mode = 'normal'; c.gear = true; c.p = v3.mul(v3.norm(c.p), v3.len(c.p) + m / 1000); c.v = v;
  return c;
}
/** Ground rising along a direction at an angle, from the craft's place. */
const east = v3.norm(v3.cross([0, 0, 1], n0));
const plane = (a, dir = east, at = n0) => (q) => v3.dot(v3.sub(q, at), dir) * luna.R * Math.tan(a * D);
const dry = () => false;

test('flat ground: no hazard seen, and the words never say all-clear', () => {
  const c = flying(), s = scanAt(luna, c, n0, { hAt: () => 0, wet: dry }), j = judge(s);
  assert.equal(j.state, 'none'); assert.equal(j.rank, 0); assert.equal(j.word, 'NO HAZARD SEEN');
  assert.ok(!/CLEAR|SAFE|OK/.test(j.word));
});

test('a slope the gear will not take: STEEP with the degrees; the skiff\'s skids take more', () => {
  const c = flying('ship'), k = flying('skiff');
  const j = judge(scanAt(luna, c, n0, { hAt: plane(18), wet: dry }));
  assert.equal(j.state, 'steep'); assert.equal(j.rank, 2); assert.equal(j.cls, 'alert'); assert.equal(j.word, 'STEEP 18° MAX 14°');
  assert.equal(judge(scanAt(luna, k, n0, { hAt: plane(18), wet: dry })).state, 'slope', 'the skiff takes 20: 18 is a caution');
  assert.equal(judge(scanAt(luna, k, n0, { hAt: plane(10), wet: dry })).state, 'none');
  assert.equal(judge(scanAt(luna, c, n0, { hAt: plane(8), wet: dry })).state, 'none');
  const j2 = judge(scanAt(luna, c, n0, { hAt: plane(12), wet: dry }));
  assert.equal(j2.state, 'slope'); assert.equal(j2.cls, 'warn'); assert.match(j2.word, /^SLOPE 12° MAX 14°/);
  assert.ok(SLOPE_CAUTION > 0.5 && SLOPE_CAUTION < 1);
});

test('a rock under the belly, higher than the belly clears: ROCK with its height', () => {
  const c = flying(), room = bellyRoom(c);
  const bump = (h) => (q) => (v3.len(v3.sub(q, n0)) * luna.R * 1000 < 3 ? h / 1000 : 0); // (a 3 m wide boulder under the middle)
  const hi = scanAt(luna, c, n0, { hAt: bump(room + 0.5), wet: dry }), j = judge(hi);
  assert.equal(j.state, 'rock'); assert.equal(j.cls, 'alert'); assert.match(j.word, /^ROCK \d\.\d M UNDER GEAR/);
  assert.equal(judge(scanAt(luna, c, n0, { hAt: bump(room * 0.5), wet: dry })).state, 'none', 'a stone it clears is not a warning');
});

test('a rock a little off the middle, in the footprint\'s ring, is seen too (the ring is sized to the hull)', () => {
  const c = flying(), room = bellyRoom(c), [L, W] = c.spec.box;
  const R = Math.hypot(0.55 * L, 0.62 * W) * 1.1, at = v3.norm(v3.add(c.p, v3.mul(c.f, R * 0.001))); // (one ring point, ahead)
  const hAt = (q) => (v3.len(v3.sub(q, at)) * luna.R * 1000 < 2 ? (room + 2) / 1000 : 0);
  assert.equal(judge(scanAt(luna, c, n0, { hAt, wet: dry })).state, 'rock');
});

test('water under or near the gear: a warning, and it comes before slope and rock', () => {
  const c = flying();
  assert.equal(judge(scanAt(luna, c, n0, { hAt: () => 0, wet: () => true })).state, 'water');
  assert.equal(judge(scanAt(luna, c, n0, { hAt: () => 0, wet: () => true })).word, 'WATER UNDER THE GEAR');
  let k = 0; const some = () => k++ === 3; // (one sample wet)
  const j = judge(scanAt(luna, c, n0, { hAt: plane(20), wet: some }));
  assert.equal(j.state, 'shore'); assert.equal(j.word, 'WATER NEAR THE GEAR');
});

test('it follows touchdown\'s own rule: whenever it says steep or rock, settleOn refuses; when it says nothing worse than a caution, settleOn takes it (1,000 seeded grounds)', () => {
  let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  let cautions = 0, warns = 0, clear = 0;
  for (let i = 0; i < 1000; i++) {
    const kind = rnd() < 0.5 ? 'ship' : 'skiff', c = flying(kind);
    const a = rnd() * 26, dir = v3.norm(v3.add(v3.mul(east, Math.cos(rnd() * 6.28)), v3.mul(v3.cross(n0, east), Math.sin(rnd() * 6.28)))), h = plane(a, dir);
    const bx = rnd() * 4, bump = rnd() < 0.4 ? rnd() * 3 : 0, at = v3.norm(v3.add(n0, v3.mul(east, (bx - 2) / luna.R / 1000)));
    const hAt = (q) => h(q) + (v3.len(v3.sub(q, at)) * luna.R * 1000 < 3 ? bump / 1000 : 0);
    const s = scanAt(luna, c, n0, { hAt, wet: dry }), j = judge(s), level = { ...c, f: c.f, r: c.r };
    const st = settleOn(luna, { ...c, p: v3.mul(n0, luna.R + hAt(n0) + c.spec.clear), f: c.f, r: c.r, u: n0 }, hAt);
    if (j.state === 'steep') { assert.ok(!st.ok, `steep but settleOn takes it (${a.toFixed(1)}°)`); warns++; }
    else if (j.rank < 2) { assert.ok(st.ok, `no warning but settleOn refuses: ${j.state} ${a.toFixed(1)}° bump ${bump.toFixed(1)}`); j.rank ? cautions++ : clear++; }
    else warns++;
    assert.ok(Math.abs(s.slope - st.slope) < 0.02, 'the same slope as touchdown\'s, give or take the ship\'s own heading');
    void level;
  }
  assert.ok(warns > 100 && cautions > 20 && clear > 100, `${warns} ${cautions} ${clear}`);
});

test('drift look-ahead: a straight line to the touchdown, at most 10 s; the worse place is the one shown', () => {
  const east2 = east, c = flying('ship', 100, v3.mul(east2, 0.03)); // 30 m/s along east, 100 m up: it touches down in 100 / sink s
  c.v = v3.add(c.v, v3.mul(n0, -0.01)); // (10 m/s down: 10 s to the ground)
  const hAt = (q) => (v3.dot(v3.sub(q, n0), east2) * luna.R * 1000 > 150 ? 0.0 : 0) + (v3.dot(v3.sub(q, n0), east2) * luna.R > 0.08 ? v3.dot(v3.sub(q, n0), east2) * luna.R * Math.tan(20 * D) : 0);
  const r = landingScan(sc, c, { hAt, wet: dry });
  assert.ok(r, 'applies'); assert.equal(r.ahead, true, 'the place the drift leads to is the worse');
  assert.equal(r.state, 'steep');
  const still = flying('ship', 100); // (no drift: only here)
  assert.equal(landingScan(sc, still, { hAt, wet: dry }).ahead, false);
  assert.equal(landingScan(sc, still, { hAt, wet: dry }).state, 'none');
});

test('where it applies: gear down, normal flight, over solid ground, within a kilometer; not otherwise', () => {
  assert.ok(scanState(sc, flying('ship', 300)));
  assert.equal(scanState(sc, flying('ship', 1500)), null, 'too high');
  assert.ok(SCAN_KM === 1);
  const up = flying('ship', 300); up.gear = false; assert.equal(scanState(sc, up), null, 'gear up');
  const landed = flying('ship', 0); landed.mode = 'landed'; assert.equal(scanState(sc, landed), null);
  const rover = flying('rover', 100); assert.equal(scanState(sc, rover), null);
  const far = makeCraft('ship', [0, 0, 0]); far.gear = true; far.mode = 'normal'; assert.equal(scanState(sc, far), null, 'not over a world');
});

test('the scanner looks every 0.1 s; a change to a warning is shown at once, a change to no hazard after 0.3 s', () => {
  const c = flying(); let g = plane(18); const L = new LandingScanner({ hAt: (q) => g(q), wet: dry });
  let r = L.step(0, sc, c); assert.equal(r.state, 'steep');
  g = () => 0;
  assert.equal(L.step(SCAN_DT * 0.5, sc, c).state, 'steep', 'between looks it keeps what it had');
  assert.equal(L.step(0.1, sc, c).state, 'steep', 'cleared, but held');
  assert.equal(L.step(0.2, sc, c).state, 'steep');
  assert.equal(L.step(0.1 + CLEAR_HOLD_S + 0.001, sc, c).state, 'none', '0.3 s later it clears');
  g = plane(18);
  assert.equal(L.step(0.6, sc, c).state, 'steep', 'back to a warning at once');
  const gone = flying(); gone.gear = false;
  assert.equal(L.step(0.8, sc, gone), null, 'gear up: nothing shown');
});

test('it reads the real ground too: the live relief and boulders give a result over Luna (no injected ground)', () => {
  const c = flying('ship', 200), r = landingScan(sc, c);
  assert.ok(r && typeof r.slope === 'number' && r.feet.length === 4 && ['none', 'slope', 'steep', 'rock', 'water', 'shore'].includes(r.state), JSON.stringify(r && r.state));
  assert.ok(maxSlopeOf(c) > 0);
});
