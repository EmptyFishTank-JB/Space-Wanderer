// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// The ship's dashboard along the foot of the flight view: the radar's contacts on their stems, the target's inside
// < > in its color, and the speed round the radar (the fill what the ship is making, not what the throttle's set to).
import test from 'node:test';
import assert from 'node:assert/strict';
import { dashboard } from '../src/flight/hud.js';

// a context that keeps every filled rectangle with the color it was filled in
function recorder() {
  const rects = [];
  let fill = '';
  const ctx = {
    set fillStyle(v) { fill = v; }, get fillStyle() { return fill; },
    strokeStyle: '', lineWidth: 1, globalCompositeOperation: 'source-over',
    fillRect(x, y, w, h) { rects.push({ x, y, w, h, c: fill }); },
    createLinearGradient: () => ({ addColorStop() {} }),
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, ellipse() {}, arc() {}, fill() {}, stroke() {}, drawImage() {},
  };
  return { ctx, rects };
}
const rgb = (c) => `rgb(${c.join(',')})`;
// a ship at the origin, nose along +x, right along +y, up +z
function ship(over = {}) {
  return { kind: 'ship', mode: 'normal', f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1], v: [0, 0, 0], spec: { vmax: 0.2 }, throttle: 0, pips: [4, 4, 4], shield: 1, hull: 1, fuel: 1, heat: 0, ...over };
}
const cam = { p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] };
const RED = rgb([255, 110, 90]), AMBER = rgb([240, 200, 120]);

function draw(target, blips, c = ship()) {
  const { ctx, rects } = recorder();
  dashboard(ctx, { cam, blips, radarK: 1 }, c, target, [0, 0, 0], 0);
  return rects;
}
// where a contact 2 km ahead, 1 km left and 1 km up sits on the radar (the same sums as the dashboard)
const at = { qx: Math.round(160 - (1 / 8) * 36), top: Math.round(Math.round(160 - (2 / 8) * 12) - (1 / 8) * 12) };
const near = (rects, col) => rects.filter((r) => r.c === col && r.w === 1 && r.h === 1 && Math.abs(r.y - at.top) <= 2 && Math.abs(r.x - at.qx) <= 6);

test('the target is inside < > on the radar: red when hostile, amber when not', () => {
  const p = [2, -1, 1];
  const hostile = near(draw({ name: 'Raider', kind: 'ship', p, hostile: true, shield: 0.5, hull: 0.5 }, [{ p, c: [255, 90, 70] }]), RED);
  assert.ok(hostile.filter((r) => r.x < at.qx).length >= 3 && hostile.filter((r) => r.x > at.qx).length >= 3, 'a red chevron either side');
  const calm = near(draw({ name: 'Trader', kind: 'ship', p, hostile: false, shield: 1, hull: 1 }, [{ p, c: [240, 220, 120] }]), AMBER);
  assert.ok(calm.filter((r) => r.x < at.qx).length >= 3 && calm.filter((r) => r.x > at.qx).length >= 3, 'an amber chevron either side');
  // a contact that isn't the target has no chevrons
  const other = near(draw({ name: 'Elsewhere', kind: 'ship', p: [5, 5, 0], hostile: true, shield: 1, hull: 1 }, [{ p, c: [255, 90, 70] }]), RED);
  assert.equal(other.length, 0);
});

test('a contact off the radar plane stands on a stem down to it', () => {
  const col = [10, 20, 30];
  const up = draw(null, [{ p: [2, -1, 4], c: col }]).filter((r) => r.c === 'rgba(255,160,60,0.55)' && r.w === 1);
  assert.ok(up.some((r) => r.h > 3), 'a stem several pixels tall');
  const flat = draw(null, [{ p: [2, -1, 0], c: col }]).filter((r) => r.c === 'rgba(255,160,60,0.55)' && r.w === 1);
  assert.ok(flat.every((r) => r.h <= 1), 'none for one on the plane');
});

test('the speed arc fills with the speed made, and the throttle is its own marker', () => {
  const lit = (rects) => rects.filter((r) => r.c === rgb([255, 190, 110]) && r.w === 2 && r.h === 2).length;
  const marker = (rects) => rects.filter((r) => r.c === 'rgba(255,255,255,0.9)' && r.w === 4 && r.h === 4).length;
  // throttle set, the ship still sitting: the marker, no fill
  const still = draw(null, [], ship({ throttle: 0.8, v: [0, 0, 0] }));
  assert.equal(lit(still), 0);
  assert.equal(marker(still), 1);
  // making the speed: the fill grows with it
  const half = lit(draw(null, [], ship({ throttle: 0.8, v: [0.1, 0, 0] }))), most = lit(draw(null, [], ship({ throttle: 0.8, v: [0.16, 0, 0] })));
  assert.ok(half > 10 && most > half, `fill ${half} then ${most}`);
});

test('the heat wraps the radar\'s left side, filling with the heat, up to about eleven o\'clock', () => {
  const lit = (rects) => rects.filter((r) => r.c === rgb([255, 190, 110]) && r.w === 2 && r.h === 2 && r.x < 160 - 30);
  const cool = lit(draw(null, [], ship({ heat: 0 }))), warm = lit(draw(null, [], ship({ heat: 0.5 })));
  assert.equal(cool.length, 0);
  assert.ok(warm.length > 10, `half the arc lit (${warm.length})`);
  // full (in red), it still stops short of twelve o'clock
  const hot = draw(null, [], ship({ heat: 1 })).filter((r) => r.w === 2 && r.h === 2 && r.x < 160 && (r.c === rgb([255, 110, 90]) || r.c.startsWith('rgba(255,110,90')));
  assert.ok(hot.length > 20);
  assert.ok(Math.max(...hot.map((r) => r.x)) < 160 - 12, 'its top end is well left of the middle');
});

test('the safe speed range slides down the speed arc as the target nears', async () => {
  const { speedZone } = await import('../src/flight/hud.js');
  const sc = (d) => speedZone({ mode: 'gravity', sc: 50, scLim: 400 }, { p: [d, 0, 0] }, [0, 0, 0]);
  const far = sc(1e6), mid = sc(1500), near = sc(400);
  assert.deepEqual(far, [1, 1].map((v, i) => (i === 0 ? 0.95 : v)), 'far off: the top of the arc (full speed is safe)');
  assert.ok(mid[1] < far[1] && near[1] < mid[1], `it slides down: ${mid} then ${near}`);
  assert.ok(near[0] < near[1]);
  assert.deepEqual(speedZone({ mode: 'normal', spec: {} }, null, [0, 0, 0]), [0.5, 0.75]);
  assert.equal(speedZone({ mode: 'docked' }, null, [0, 0, 0]), null);
  // drawn as a blue band outside the arc
  const { ctx, rects } = recorder();
  dashboard(ctx, { cam, blips: [], radarK: 1 }, ship({ mode: 'gravity', sc: 50, scLim: 400, f: [1, 0, 0] }), { name: 'X', kind: 'planet', p: [3000, 0, 0] }, [0, 0, 0], 0);
  assert.ok(rects.filter((r) => r.c === 'rgba(140,190,255,0.85)' && r.w === 2 && r.h === 1).length > 3);
});

test('in gravitational cruise the radar shows the worlds, the star and the station, on a log scale', () => {
  const bodies = [{ p: [3e5, 0, 0], R: 6000, kind: 'planet' }, { p: [-4e6, 2e6, 5e5], R: 7e5, kind: 'star' }, { p: [3.1e5, 0, 0], R: 1, kind: 'station' }, { p: [1e9, 0, 0], R: 1, kind: 'planet' }];
  const { ctx, rects } = recorder();
  dashboard(ctx, { cam, blips: [], bodies, scBlips: [], radarK: 1 }, ship({ mode: 'gravity', sc: 100, scLim: 400 }), null, [0, 0, 0], 0);
  // (the balls are discs of whole texels now, not canvas arcs: docs/hud/pixel-grid/)
  const balls = ['rgba(255,232,170,0.95)', 'rgba(240,175,95,0.95)'].filter((c) => rects.some((r) => r.c === c && Math.abs(r.x - 160) < 40 && Math.abs(r.y - 160) < 26));
  assert.ok(balls.length >= 2, `balls on the radar: ${balls}`);
  // the station as a solid square, in the contacts' orange
  assert.ok(rects.some((r) => r.c === 'rgb(255,160,60)' && r.w === 4 && r.h === 4));
});

test('radar blips: ships triangles, things squares; hostile red, the rest orange, gray past the lock', () => {
  const { ctx, rects } = recorder();
  const blips = [{ p: [2, -1, 0], kind: 'ship', f: [1, 0, 0], hostile: true }, { p: [3, 1, 0], kind: 'ship', f: [0, 1, 0] }, { p: [1, 2, 0], kind: 'object' }, { p: [6, -6, 0], kind: 'object' }];
  dashboard(ctx, { cam, blips, radarK: 2, lockKm: 8 }, ship(), null, [0, 0, 0], 0);
  const fills = rects.map((r) => r.c); // (the triangles are filled in whole texels now, not canvas paths)
  assert.ok(fills.includes('rgb(255,110,90)'), 'the hostile ship, a red triangle');
  assert.ok(fills.includes('rgb(255,160,60)'), 'the other, an orange one');
  assert.ok(rects.some((r) => r.c === 'rgb(255,160,60)' && r.w === 3 && r.h === 3), 'the canister in range: an orange square');
  assert.ok(rects.some((r) => r.c === 'rgb(130,130,130)' && r.w === 3 && r.h === 3), 'the one 8.5 km off: gray, past the lock');
});

test('the rocks about you show on the radar, as big as they are to its scale', () => {
  const sizes = (k) => { const { ctx, rects } = recorder(); dashboard(ctx, { cam, blips: [], rocks: [{ p: [1, 0.5, 0], r: 0.3 }], radarK: k }, ship(), null, [0, 0, 0], 0); return rects.filter((r) => r.c === 'rgba(150,138,124,0.7)').map((r) => r.w / 2); }; // (the rock is an oval of whole texels now)
  const wide = sizes(1), close = sizes(0.25);
  const rock = (rs) => Math.max(0, ...rs);
  assert.ok(rock(close) > rock(wide) * 3, `bigger zoomed in: ${rock(wide)} then ${rock(close)}`);
});

test('the target\'s hologram is turned as the thing is, seen from you', async () => {
  const { holoPoint } = await import('../src/flight/hud.js');
  // you look along +x, up +z, so right is -y (as ortho has it: r = f × u... here given outright)
  const v = { f: [1, 0, 0], u: [0, 0, 1], r: [0, -1, 0] };
  const nose = [10, 0, 0]; // a ship's nose, 10 m ahead along its own f
  // flying across your view to the right: its nose to the right
  assert.deepEqual(holoPoint(nose, { f: [0, -1, 0], r: [-1, 0, 0], u: [0, 0, 1] }, v).map(Math.round), [10, 0]);
  // climbing: its nose up
  assert.deepEqual(holoPoint(nose, { f: [0, 0, 1], r: [0, -1, 0], u: [-1, 0, 0] }, v).map(Math.round), [0, 10]);
  // coming straight at you: its nose at the middle (end on)
  assert.deepEqual(holoPoint(nose, { f: [-1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] }, v).map((x) => Math.round(Math.abs(x))), [0, 0]);
});

test('your hull\'s hologram leans the way you turn and levels as the turn ends; a hit is kept where it struck', async () => {
  const { ownTilt } = await import('../src/flight/hud.js');
  const rates = [1, 1, 1];
  assert.deepEqual(ownTilt([0, 0, 0], rates).f, [1, 0, 0], 'no turn: level');
  assert.ok(ownTilt([-1, 0, 0], rates).f[2] < -0.3, 'pitching down: its nose tipped down');
  assert.ok(ownTilt([1, 0, 0], rates).f[2] > 0.3, 'pitching up: up');
  assert.ok(ownTilt([0, 1, 0], rates).f[1] > 0.3, 'yawing to starboard: its nose that way');
  assert.ok(Math.abs(ownTilt([0, 0, 1], rates).r[2]) > 0.3, 'rolling: banked');
  // a hit, from a ship off to starboard: kept in the hull's own frame, for the shield to ripple from
  const { damage } = await import('../src/flight/combat.js');
  const sc = { t: 10 }, me = { fr: { kind: 'star' }, p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1], shield: 1, hull: 1 }, them = { fr: { kind: 'star' }, p: [0, 2, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] };
  damage(sc, me, 0.1, them);
  assert.equal(me.hits.length, 1);
  assert.ok(me.hits[0].dir[1] > 0.99 && me.hits[0].shield, 'from starboard, on the shield');
});

test('the shield\'s three rings: the outer fades first, gradually, then the middle, then the inner; and back', async () => {
  const { shieldRings } = await import('../src/flight/hud.js');
  assert.deepEqual(shieldRings(1), [1, 1, 1]);
  const r = shieldRings(0.85);
  assert.ok(r[0] === 1 && r[1] === 1 && r[2] > 0.4 && r[2] < 0.7, `the outer part faded: ${r}`);
  assert.deepEqual(shieldRings(2 / 3).map((x) => Math.round(x * 100) / 100), [1, 1, 0]);
  const m = shieldRings(0.5);
  assert.ok(m[0] === 1 && m[1] > 0.4 && m[1] < 0.6 && m[2] === 0, `then the middle: ${m}`);
  assert.deepEqual(shieldRings(0), [0, 0, 0]);
  // recovering is the same rings the other way: the inner fills first
  assert.ok(shieldRings(0.2)[0] > 0.5 && shieldRings(0.2)[1] === 0);
});

test('a ship on the radar is a triangle pointing up, whichever way it faces', () => {
  const tips = (f) => {
    const { ctx, rects } = recorder(); // (the triangle's rows of whole texels, not a canvas path)
    dashboard(ctx, { cam, blips: [{ p: [2, 1, 0], kind: 'ship', f, hostile: true }], radarK: 1, lockKm: 8 }, ship(), null, [0, 0, 0], 0);
    return rects.filter((r) => r.c === 'rgb(255,110,90)').sort((p, q) => p.y - q.y).map((r) => [r.x, r.y, r.w, r.h]);
  };
  const a = tips([1, 0, 0]), b = tips([-1, 0, 0]), c = tips([0, 1, 0]);
  assert.deepEqual(a, b); assert.deepEqual(a, c);
  assert.ok(a.length >= 2 && a[0][2] < a[a.length - 1][2], `the point at the top: ${JSON.stringify(a)}`);
});

test('the rover has the dashboard too: its speed over the ground, no shield', () => {
  const rover = { kind: 'rover', mode: 'ground', f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1], v: [0.02, 0, 0], speedRover: 0.02, spec: { vmax: 0.025 }, throttle: 0, hull: 0.8, fuel: 1, heat: 0 };
  const { ctx, rects } = recorder();
  dashboard(ctx, { cam, blips: [], radarK: 1 }, rover, null, [0, 0, 0], 0);
  const lit = rects.filter((r) => r.c === 'rgb(255,190,110)' && r.w === 2 && r.h === 2).length; // (the speed arc's lit dots)
  assert.ok(lit > 20, `most of the arc lit at 0.8 of its top speed: ${lit}`);
  assert.ok(!rects.some((r) => r.c === rgb([140, 190, 255]) && r.w === 1 && r.h === 1 && r.y > 140), 'no shield rings');
});
