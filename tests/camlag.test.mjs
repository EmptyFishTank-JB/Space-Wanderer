// The camera's lag (src/flight/camlag.js): frame-rate independent, capped, snapping on a switch, identical when OFF,
// and always a right-handed, orthonormal frame (r = f × u, as the rest of the flight's).
import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const { newLag, stepLag, LAG, LAG_SCALE } = await import('../src/flight/camlag.js');
const { v3, rotate } = await import('../src/flight/world3d.js');
const { ortho, hand } = await import('../src/flight/craft.js');
const G = await import('../src/render/graphics.js');

const D2R = Math.PI / 180;
const base = () => ortho([1, 0, 0], [0, 0, 1]);
/** The ship's frame after yawing a radians about its up from the base frame. */
const yawed = (a) => { const b = base(); return ortho(rotate(b.f, b.u, a), b.u); };
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, v3.dot(a.f, b.f))));
/** Run the lag over `secs` at `fps`, the ship yawing at `rate` rad/s for `turnSecs` and then still; the lagged frame and the ship's, at the end. */
function run(fps, secs, rate, turnSecs, view = 'chase', level = 1) {
  const lag = newLag(), dt = 1 / fps, n = Math.round(secs * fps);
  let ship = yawed(0), cam = stepLag(lag, ship, dt, view, level, 'k');
  const trace = [];
  for (let i = 1; i <= n; i++) {
    const t = i * dt;
    ship = yawed(rate * Math.min(t, turnSecs));
    cam = stepLag(lag, ship, dt, view, level, 'k');
    trace.push({ t, lag: angle(cam, ship) });
  }
  return { cam, ship, trace };
}

test('the same turn lags the same at 30 and at 144 frames a second', () => {
  for (const view of ['chase', 'cockpit']) {
    const slow = run(30, 1, 40 * D2R, 0.3, view), fast = run(144, 1, 40 * D2R, 0.3, view);
    assert.ok(v3.len(v3.sub(slow.cam.f, fast.cam.f)) < 0.002, `${view}: ${v3.len(v3.sub(slow.cam.f, fast.cam.f))}`);
    // and mid-turn, where the lag is largest
    const a = run(30, 0.3, 40 * D2R, 0.3, view), b = run(144, 0.3, 40 * D2R, 0.3, view);
    assert.ok(Math.abs(angle(a.cam, a.ship) - angle(b.cam, b.ship)) < 0.002 * 4, view);
  }
});

test('a steady turn lags by its rate times the time constant, and the camera catches up in a few tenths of a second', () => {
  const rate = 30 * D2R, r = run(60, 1, rate, 1); // (turning all the way)
  assert.ok(Math.abs(r.trace[r.trace.length - 1].lag - rate * LAG.chase.tau) < 0.0005);
  const s = run(60, 1.0, 80 * D2R, 0.25);
  const at = (t) => s.trace.find((x) => x.t >= t - 1e-9).lag;
  assert.ok(at(0.25) > 2 * D2R, 'a hard turn swings the ship visibly off center');
  assert.ok(at(0.25 + 0.4) < at(0.25) * 0.05, 'and the camera is back within 0.4 s of it stopping');
});

test('the lag is capped: a fast spin never loses the ship', () => {
  for (const [view, level] of [['chase', 1], ['chase', 2], ['cockpit', 1], ['cockpit', 2]]) {
    const cap = LAG[view].cap * LAG_SCALE[level], r = run(60, 1, 720 * D2R, 1, view, level);
    assert.ok(Math.max(...r.trace.map((x) => x.lag)) <= cap + 1e-9, `${view} ${level}`);
    assert.ok(Math.abs(r.trace[r.trace.length - 1].lag - cap) < 1e-6, 'and it sits at the cap in a spin');
  }
  assert.ok(Math.abs(LAG.chase.cap / D2R - 7) < 1e-9 && Math.abs(LAG.cockpit.cap / D2R - 1.75) < 1e-9);
});

test('the camera lags behind the turn, on the right side, and the cockpit lags far less than the chase view', () => {
  const lag = newLag();
  stepLag(lag, yawed(0), 1 / 60, 'chase', 1, 'k');
  const cam = stepLag(lag, yawed(0.05), 1 / 60, 'chase', 1, 'k');
  const turned = angle(cam, yawed(0)), full = 0.05;
  assert.ok(turned > 0 && turned < full, 'part of the way round');
  assert.ok(angle(cam, base()) < angle(yawed(0.05), base()), 'short of where the ship points, on the side it came from');
  const c = Math.max(...run(60, 1, 80 * D2R, 0.25, 'cockpit').trace.map((x) => x.lag)), k = Math.max(...run(60, 1, 80 * D2R, 0.25, 'chase').trace.map((x) => x.lag));
  assert.ok(c < k / 2 && c <= 1.75 * D2R + 1e-9);
});

test('a change of key (a view switch, a teleport, a jump, an undock) snaps: no swoop', () => {
  const lag = newLag();
  stepLag(lag, yawed(0), 1 / 60, 'chase', 1, 'chase');
  stepLag(lag, yawed(0.2), 1 / 60, 'chase', 1, 'chase');
  assert.ok(lag.lag > 0);
  const ship = yawed(0.25), cam = stepLag(lag, ship, 1 / 60, 'cockpit', 1, 'cockpit');
  assert.strictEqual(cam, ship, 'the ship\'s own frame, exactly');
  assert.equal(lag.lag, 0);
  // a gap in time (a pause, a map) snaps as well
  stepLag(lag, yawed(0.3), 1 / 60, 'cockpit', 1, 'cockpit');
  const s2 = yawed(1.4);
  assert.strictEqual(stepLag(lag, s2, 1, 'cockpit', 1, 'cockpit'), s2);
  // a frame in which no time passed holds the camera
  stepLag(lag, yawed(1.4), 1 / 60, 'cockpit', 1, 'cockpit');
  const a = stepLag(lag, yawed(1.45), 1 / 60, 'cockpit', 1, 'cockpit'), b = stepLag(lag, yawed(1.45), 0, 'cockpit', 1, 'cockpit');
  assert.ok(v3.len(v3.sub(a.f, b.f)) < 1e-12);
});

test('OFF gives the ship\'s own frame, the very object, so the camera is as it was before', () => {
  const lag = newLag(), ship = yawed(0.3);
  for (let i = 0; i < 5; i++) { const s = yawed(0.1 * i); assert.strictEqual(stepLag(lag, s, 1 / 60, 'chase', 0, 'k'), s); }
  assert.strictEqual(stepLag(lag, ship, 1 / 60, 'chase', 0, 'k'), ship);
  assert.strictEqual(stepLag(lag, ship, 1 / 60, 'nowhere', 1, 'k'), ship, 'and a view with no lag');
});

test('the lagged frame is right-handed and orthonormal, through a tumble of turns, in both views and at both levels', () => {
  for (const [view, level] of [['chase', 1], ['chase', 2], ['cockpit', 1], ['cockpit', 2]]) {
    const lag = newLag();
    let f = [1, 0, 0], u = [0, 0, 1], worst = 0;
    for (let i = 0; i < 600; i++) {
      // pitch, yaw and roll all at once, a different rate each
      const r = v3.cross(f, u);
      f = rotate(f, u, 0.05); f = rotate(f, r, 0.03 * Math.sin(i / 40)); u = rotate(u, r, 0.03 * Math.sin(i / 40)); u = rotate(u, f, 0.04);
      const o = ortho(f, u); f = o.f; u = o.u;
      const ship = ortho(f, u), cam = stepLag(lag, ship, 1 / 60, view, level, 'k');
      assert.ok(Math.abs(v3.len(cam.f) - 1) < 1e-9 && Math.abs(v3.len(cam.r) - 1) < 1e-9 && Math.abs(v3.len(cam.u) - 1) < 1e-9);
      assert.ok(Math.abs(v3.dot(cam.f, cam.r)) < 1e-9 && Math.abs(v3.dot(cam.f, cam.u)) < 1e-9 && Math.abs(v3.dot(cam.r, cam.u)) < 1e-9);
      assert.ok(v3.len(v3.sub(cam.r, v3.cross(cam.f, cam.u))) < 1e-9, 'r = f × u');
      assert.equal(hand(cam), -1);
      worst = Math.max(worst, angle(cam, ship));
    }
    assert.ok(worst > 0, 'it did lag');
  }
});

test('the setting: CAMERA LAG is a video row, OFF, LOW or MEDIUM, LOW by default, kept, and no preset sets it', () => {
  const row = G.GFX.find((r) => r.id === 'camLag');
  assert.deepEqual(row.names, ['OFF', 'LOW', 'MEDIUM']);
  assert.equal(G.gfx('camLag'), 1);
  assert.equal(G.setGfx('camLag', 3), 1, 'a value the row doesn\'t take is refused');
  assert.equal(G.setGfx('camLag', 2), 2);
  assert.equal(JSON.parse(store.get('space-wanderer.graphics')).camLag, 2);
  for (const p of Object.values(G.PRESETS)) assert.ok(!('camLag' in p));
  assert.equal(LAG_SCALE[2], 1.6);
});
