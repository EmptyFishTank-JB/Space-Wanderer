// The pure helpers of tools/mountain-shots.mjs (tools/mountain-shots-lib.mjs): peak finding on a made-up world, the local frame, the four views' poses, the sun time, the options.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fibDirs, angleBetween, localFrame, bearingDir, bearingOf, offsetDir, findRanges, ridgeBearing, clearance, posOf, len, dot, sub, norm, pickSunTime, viewPoses, findValley, slopeStats, parseViewport, selectShots, VIEWS } from '../tools/mountain-shots-lib.mjs';

const R = 3000;
// a world with one tall cone at +x (peak 5 km, 150 km wide), a lower broad plateau at -x (3 km, 250 km wide, gentle edges), a sea-level plain elsewhere
const CONE = [1, 0, 0], PLAT = [-1, 0, 0];
const h = (n) => {
  const a = angleBetween(n, CONE) * R, b = angleBetween(n, PLAT) * R;
  return Math.max(0, 5 * (1 - a / 150), Math.min(3, 3 - ((b - 250) / 200) * 3 + 0.0001), 0.02 * Math.sin(n[1] * 90));
};
const dry = () => false;
const ridgeWorld = (n) => { // a ridge running north from a peak at +x: heights fall off slowly along north-south, fast across
  const a = angleBetween(n, CONE) * R, e = Math.abs(n[2]) * R;
  return Math.max(0, 4 * (1 - a / 150) + 1.5 * (1 - e / 6) * (n[1] > 0 ? 1 : 0) * (a < 150 ? 1 : 0));
};

test('fibDirs: unit vectors, evenly spread', () => {
  const d = fibDirs(2000);
  assert.equal(d.length, 2000);
  for (const n of d) assert.ok(Math.abs(len(n) - 1) < 1e-12);
  const mean = d.reduce((s, n) => [s[0] + n[0], s[1] + n[1], s[2] + n[2]], [0, 0, 0]).map((x) => x / 2000);
  assert.ok(len(mean) < 0.01);
});

test('local frame: east, north, up are square, north is toward the pole, bearings read back', () => {
  const n = norm([1, 0.4, 0.3]), fr = localFrame(n, [0, 1, 0]);
  assert.ok(Math.abs(dot(fr.east, fr.north)) < 1e-12 && Math.abs(dot(fr.east, n)) < 1e-12 && Math.abs(dot(fr.north, n)) < 1e-12);
  assert.ok(dot(fr.north, [0, 1, 0]) > 0, 'north points up the pole');
  for (const b of [0, 33, 90, 180, 271]) assert.ok(Math.abs(((bearingOf(fr, bearingDir(fr, b)) - b + 540) % 360) - 180) < 1e-6);
  const q = localFrame([0, 1, 0], [0, 1, 0]); assert.ok(Number.isFinite(q.east[0]) && len(q.east) > 0.99, 'at the pole it still has a frame');
});

test('offsetDir: the ground distance is the arc, on any bearing', () => {
  const n = norm([0.2, 0.7, 0.5]), fr = localFrame(n);
  for (const b of [0, 77, 200]) assert.ok(Math.abs(angleBetween(n, offsetDir(n, fr, b, 30, R)) * R - 30) < 1e-9);
});

test('findRanges: the tall cone is found first, on its summit, and the plateau is a second range', () => {
  const found = findRanges(h, dry, R, { samples: 12000, count: 3, minSepKm: 100, ringKm: 14 });
  assert.ok(found.length >= 2);
  assert.ok(angleBetween(found[0].n, CONE) * R < 5, `summit within 5 km of the cone's axis (${angleBetween(found[0].n, CONE) * R})`);
  assert.ok(found[0].h > 4.9, `height ${found[0].h}`);
  assert.ok(found[0].drop > 0.2 && found[0].score > found[1].score);
  assert.ok(angleBetween(found[1].n, PLAT) * R < 300, 'the next range is the plateau');
  for (let i = 0; i < found.length; i++) for (let j = i + 1; j < found.length; j++) assert.ok(angleBetween(found[i].n, found[j].n) * R >= 100, 'ranges are apart');
});

test('findRanges: wet ground is not a range, the poles are left out', () => {
  const wet = (n) => angleBetween(n, CONE) * R < 80; // the sea over the cone
  const found = findRanges(h, wet, R, { samples: 12000, count: 2, minSepKm: 100 });
  assert.ok(found.every((f) => angleBetween(f.n, CONE) * R >= 80));
  const polar = findRanges((n) => (Math.abs(n[1]) > 0.99 ? 9 : 1), dry, R, { samples: 8000, count: 1, pole: [0, 1, 0], maxLat: 1.2 });
  assert.ok(polar.every((f) => Math.abs(f.n[1]) < Math.sin(1.2) + 1e-9));
});

test('clearance: a line over the ground is positive, through the cone negative', () => {
  const top = posOf(R, CONE, 5), a = posOf(R, offsetDir(CONE, localFrame(CONE), 90, 40, R), 8);
  assert.ok(clearance(h, R, a, top) > 0.15, 'looking down onto the peak from 8 km up');
  const lowA = posOf(R, offsetDir(CONE, localFrame(CONE), 90, 40, R), 0.5), far = posOf(R, offsetDir(CONE, localFrame(CONE), 270, 40, R), 0.5);
  assert.ok(clearance(h, R, lowA, far) < 0, 'through the mountain');
});

test('ridgeBearing: along the ridge', () => {
  const b = ridgeBearing(ridgeWorld, R, CONE, 8, [0, 1, 0]);
  assert.ok(b < 20 || b > 340, `north-ish: ${b}`);
});

test('pickSunTime: the time the sun is nearest the wanted height, over one turn', () => {
  const sunAt = (t) => [Math.cos((t / 1000) * 2 * Math.PI), 0, Math.sin((t / 1000) * 2 * Math.PI)];
  const n = [1, 0, 0], s = pickSunTime(n, sunAt, 5000, 1000, { steps: 100, want: 0.45 });
  assert.ok(s.err < 0.03 && Math.abs(s.sin - 0.45) < 0.03);
  assert.ok(s.t >= 5000 && s.t < 6000);
  const stuck = pickSunTime(n, () => [0, 1, 0], 0, 100, {}); assert.ok(stuck.err > 0.4, 'a sun that does not move cannot help; the error says so');
});

test('viewPoses: four views, at the distances and heights asked, looking at the peak, the camera not in the ground', () => {
  const peak = { n: CONE, h: h(CONE) }, poses = viewPoses(h, R, peak, 200, { axis: [0, 1, 0] });
  assert.deepEqual(Object.keys(poses).sort(), VIEWS.slice().sort().filter((v) => poses[v]), 'only views that exist');
  for (const v of ['far', 'flank', 'ridge']) assert.ok(poses[v], v);
  const summit = posOf(R, peak.n, peak.h);
  const horiz = (p) => angleBetween(norm(p), CONE) * R, agl = (p) => len(p) - R - h(norm(p));
  assert.ok(Math.abs(horiz(poses.far.p) - 30) < 0.5 && Math.abs(len(poses.far.p) - R - poses.far.datumKm - 8) < 0.05, `far: 30 km out, 8 km over the plain (${poses.far.datumKm}) it stands on`);
  assert.ok(agl(poses.far.p) >= 1.5 - 1e-9, 'far: well clear of the ground under it');
  assert.ok(Math.abs(horiz(poses.flank.p) - 3) < 0.1 && Math.abs(agl(poses.flank.p) - 1.5) < 0.05, 'flank: 3 km out, 1.5 km up');
  assert.ok(agl(poses.ridge.p) >= 0.5 - 1e-9 && agl(poses.ridge.p) <= 1.0 + 1e-9, 'ridge: about 500 m');
  for (const [v, q] of Object.entries(poses)) {
    assert.ok(Math.abs(len(q.f) - 1) < 1e-9 && Math.abs(len(q.u) - 1) < 1e-9 && Math.abs(dot(q.f, q.u)) < 1e-9, `${v}: a square frame`);
    assert.ok(dot(q.f, norm(sub(summit, q.p))) > 0.8, `${v}: looks toward the summit`);
    assert.ok(agl(q.p) > 0, `${v}: above the ground`);
    assert.ok(dot(q.u, norm(q.p)) > 0.5, `${v}: roughly upright`);
  }
  if (poses.valley) assert.ok(agl(poses.valley.p) < 0.01, 'valley: on the ground');
});

test('viewPoses: the camera sits on the sun side of the view: the sun is behind the camera\'s shoulder', () => {
  const peak = { n: CONE, h: h(CONE) }, fr = localFrame(CONE), sunB = 40, q = viewPoses(h, R, peak, sunB, { axis: [0, 1, 0] }).far;
  const lookBearing = bearingOf(fr, sub(posOf(R, CONE, 0), q.p)), diff = Math.abs((((lookBearing - sunB) % 360) + 540) % 360 - 180);
  assert.ok(diff > 70 && diff < 150, `the look is ${diff} degrees from the sun's bearing (the camera has the light over its shoulder)`);
});

test('findValley: a level dry spot with the summit in sight, or none', () => {
  const peak = { n: CONE, h: h(CONE) }, v = findValley(h, R, peak, 0, null, [0, 1, 0]);
  assert.ok(v && v.elevDeg >= 1.5 && v.h < 5);
  assert.equal(findValley(h, R, peak, 0, () => true, [0, 1, 0]), null, 'all wet: none');
});

test('options: viewport and the --only filter', () => {
  assert.deepEqual(parseViewport('1280x720'), [1280, 720]); assert.deepEqual(parseViewport('nope'), [640, 360]); assert.deepEqual(parseViewport(undefined), [640, 360]);
  const W = ['tamsin', 'mars'];
  assert.equal(selectShots(W, VIEWS, '').length, 8);
  assert.deepEqual(selectShots(W, VIEWS, 'mars'), VIEWS.map((v) => ['mars', v]));
  assert.deepEqual(selectShots(W, VIEWS, 'tamsin,far'), [['tamsin', 'far']]);
  assert.deepEqual(selectShots(W, VIEWS, 'valley,ridge').map((x) => x.join('/')), ['tamsin/valley', 'tamsin/ridge', 'mars/valley', 'mars/ridge']);
});

test('slopeStats: a flat plain is flat, the cone\'s flank has its own slope', () => {
  const flat = slopeStats(() => 0.3, R, [0, 0, 1], 5, [0, 1, 0]); assert.ok(flat.max < 1e-6);
  // the cone falls 5 km over 150 km: atan(5/150) = 1.9 degrees
  const fr = localFrame(CONE), flank = slopeStats(h, R, offsetDir(CONE, fr, 90, 60, R), 5, [0, 1, 0]);
  assert.ok(Math.abs(flank.mean - 1.9) < 0.3, `mean ${flank.mean}`);
});
