// The holograms keep the ship's handedness: your own hull's turns the way you turn (yaw right: the nose swings to the hologram's right; roll right: it banks
// right, the starboard wing down; pitch up: the nose up), its starboard is on the hologram's right, and a hit on your starboard side ripples on the right of its
// shield. The target's hologram does the same for a ship seen from you. The cause it guards: the hull's own frame (x along its nose, y to starboard, z up) is the
// mirror of the flight's (right = f x u), so a view built there with a plain cross product had its right the wrong way (hud.js OWN_VIEW, hullBasis).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ownTilt, holoPoint, OWN_VIEW, ownShipHolo, targetHoloDraw } from '../src/flight/hud.js';
import { holoRaster } from '../src/flight/holo.js';
import { v3 } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';

const RATES = [1, 1, 1];
const at = (rot, q) => holoPoint(q, ownTilt(rot, RATES), OWN_VIEW); // [right, up] on the hologram
const NOSE = [1, 0, 0], STBD = [0, 1, 0], PORT = [0, -1, 0];

test('your hologram: its starboard is on the right, and yawing, rolling and pitching move it the way the ship turns', () => {
  assert.ok(at([0, 0, 0], STBD)[0] > at([0, 0, 0], PORT)[0] + 1, 'level: the starboard wingtip is to the right of the port one');
  assert.ok(at([0, 0, 0], [0, 0, 1])[1] > 0.5, 'up is up');
  const lvl = at([0, 0, 0], NOSE)[0];
  assert.ok(at([0, 1, 0], NOSE)[0] > lvl + 0.3, 'yawing right: the nose swings to the right');
  assert.ok(at([0, -1, 0], NOSE)[0] < lvl - 0.3, 'yawing left: to the left');
  assert.ok(at([0, 0, 1], STBD)[1] < at([0, 0, 1], PORT)[1] - 0.5, 'rolling right: the starboard wing goes down, the port one up');
  assert.ok(at([0, 0, 1], STBD)[0] > 0.3 && at([0, 0, 1], PORT)[0] < -0.3, 'rolling right: still starboard right');
  assert.ok(at([0, 0, -1], STBD)[1] > at([0, 0, -1], PORT)[1] + 0.5, 'rolling left: the starboard wing goes up');
  assert.ok(at([1, 0, 0], NOSE)[1] > at([0, 0, 0], NOSE)[1] + 0.2, 'pitching up: the nose goes up');
  assert.ok(at([-1, 0, 0], NOSE)[1] < at([0, 0, 0], NOSE)[1] - 0.2, 'pitching down: down');
});

test('the hull\'s own y is the flight\'s right (r = f x u), and the hologram shows it on its right', async () => {
  const { makeCraft } = await import('../src/flight/craft.js');
  const c = makeCraft('ship', [0, 0, 0], [1, 0, 0], [0, 0, 1]);
  assert.ok(v3.dot(c.r, v3.cross(c.f, c.u)) > 0.99, 'the craft\'s r is the flight\'s right (f x u)');
  assert.ok(at([0, 0, 0], STBD)[0] > 0, 'so its +y shows on the right');
});

/** A flat box of a hull, wide on both sides, both windings (a face shows from the side it is turned to). */
const HULL = (() => { const q = (y0, y1) => [[-2, y0, 0], [2, y0, 0], [2, y1, 0], [-2, y1, 0]]; const P = [q(0.3, 3), q(-3, -0.3), [[-2, 0, 1], [2, 0, 1], [0, 0, -1]]]; return [...P, ...P.map((p) => [...p].reverse())]; })();
const lit = (data, w, h) => { let sx = 0, n = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const a = data[(y * w + x) * 4 + 3]; if (a > 40) { sx += x * a; n += a; } } return n ? sx / n : null; };

test('the picture drawn: a hull with its starboard half only is lit on the right of the hologram, a port half on the left', () => {
  const w = 40, h = 30;
  const stbd = HULL.filter((p) => p.every((q) => q[1] >= -0.01)), port = HULL.filter((p) => p.every((q) => q[1] <= 0.01));
  const tilt = ownTilt([0, 0, 0], RATES);
  const sx = lit(holoRaster(stbd, tilt, OWN_VIEW, w, h, [120, 200, 255], { sc: 4 }).data, w, h), px = lit(holoRaster(port, tilt, OWN_VIEW, w, h, [120, 200, 255], { sc: 4 }).data, w, h);
  assert.ok(sx !== null && px !== null, 'both halves draw');
  assert.ok(sx > w / 2 + 1, `starboard half right of the middle: ${sx}`);
  assert.ok(px < w / 2 - 1, `port half left of the middle: ${px}`);
});

// a canvas that keeps what is filled and arced, for the shield's ripples
function recorder() {
  const rects = [], arcs = [];
  let fill = '';
  const ctx = {
    set fillStyle(v) { fill = v; }, get fillStyle() { return fill; }, strokeStyle: '', lineWidth: 1, globalCompositeOperation: 'source-over',
    fillRect(x, y, w, h) { rects.push({ x, y, w, h, c: fill }); }, arc(x, y, r) { arcs.push({ x, y, r }); },
    createLinearGradient: () => ({ addColorStop() {} }), beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, ellipse() {}, fill() {}, stroke() {}, drawImage() {},
  };
  return { ctx, rects, arcs };
}
globalThis.OffscreenCanvas ??= class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return { putImageData() {} }; } };
globalThis.ImageData ??= class { constructor(d, w, h) { this.data = d; this.width = w; this.height = h; } };
const meanX = (rects) => rects.reduce((a, r) => a + r.x, 0) / Math.max(1, rects.length);
const shieldPx = (rects) => rects.filter((r) => r.w === 1 && r.h === 1);

test('your shield\'s ripples: a hit on your starboard side shows on the right of the hologram, a port hit on the left', () => {
  const ripple = (dir) => {
    const { ctx, rects } = recorder(), // (arcs: none now)
      hx = 100, hy = 100, hw = 60, hh = 40;
    const o = { holo: { id: 'hand-test', polys: HULL }, shieldHits: [{ age: 0.12, dir, shield: true }] }, c = { shield: 1, rot: [0, 0, 0] };
    ownShipHolo(ctx, o, c, 0, hx, hy, hw, hh);
    const cx = hx + hw / 2, ps = shieldPx(rects);
    const fl = rects.filter((r) => r.c.startsWith('rgba(225,248,255,0.52')); // (the flash is a disc of whole texels now, not a canvas arc: docs/hud/pixel-grid/)
    return { n: ps.length, dx: meanX(ps) - cx, flash: fl.length ? meanX(fl) - cx : null };
  };
  const s = ripple([0, 1, 0]), p = ripple([0, -1, 0]);
  assert.ok(s.n > 20 && p.n > 20, 'the ripples are drawn');
  assert.ok(s.dx > 2, `a starboard hit: its patch right of the middle (${s.dx.toFixed(1)})`);
  assert.ok(p.dx < -2, `a port hit: left of the middle (${p.dx.toFixed(1)})`);
  assert.ok(s.flash > 2 && p.flash < -2, `the flash where it struck: ${s.flash} / ${p.flash}`);
});

test('the target\'s hologram: a ship seen from you, nose to your right, shows its nose right; a hit on its starboard side ripples on the right of its shield', () => {
  const viewer = ortho([1, 0, 0], [0, 0, 1]); // you look along +x, up +z: your right is f x u
  const right = v3.cross(viewer.f, viewer.u);
  assert.ok(holoPoint(NOSE, { f: right, r: v3.cross(right, [0, 0, 1]), u: [0, 0, 1] }, viewer)[0] > 0.99, 'a ship flying off to your right: its nose to the right of the hologram');
  assert.ok(holoPoint(NOSE, { f: v3.mul(right, -1), r: v3.cross(v3.mul(right, -1), [0, 0, 1]), u: [0, 0, 1] }, viewer)[0] < -0.99, 'to your left: to the left');
  // a ship ahead of you, facing the way you do: its starboard is your right
  const b = ortho(viewer.f, viewer.u), hitAt = (dir) => {
    const { ctx, rects } = recorder(), tx = 100, ty = 100;
    targetHoloDraw(ctx, { shield: 1, view: { holo: { id: 'hand-test-t', polys: HULL }, b, v: viewer, hits: [{ age: 0.12, dir, shield: true }] } }, 0, tx, ty, 60, 40, [255, 150, 60]);
    return meanX(shieldPx(rects)) - tx;
  };
  assert.ok(hitAt([0, 1, 0]) > 2, 'its starboard hit, on the right of its hologram');
  assert.ok(hitAt([0, -1, 0]) < -2, 'its port hit, on the left');
});
