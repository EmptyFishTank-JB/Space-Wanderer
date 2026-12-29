// Stage 0's fixes after its review: the storm goes on when nothing outside is drawn (render.js stormTick: walking
// where no window shows, a kept picture behind the galaxy map), so its thunder still comes; a picture kept behind one
// screen isn't put behind another (hold.js's scene); a star's cross whole at a finer grain (celestial.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { weatherOf, sampleAir } from '../src/flight/atmosphere.js';
import { hash, setGrain } from '../src/render/gfx.js';
import { drawStar } from '../src/render/celestial.js';
import { PictureHold, HOLD_FRAMES, drawBehind } from '../src/render/hold.js';

/** Mavis 1102 at 20 km over its clouds, where its storm is worst on a coarse sweep of the globe. */
function stormy() {
  const s = fresh('storm-tick'), seed = s.space.galaxySeed, at = mavisAt(seed, data.space);
  const scene = systemScene(seed, at.systemId, data.space, 0), b = scene.byId[at.bodyId], Wx = weatherOf(b);
  let best = null;
  for (let la = -80; la <= 80; la += 4) for (let lo = -180; lo < 180; lo += 6) {
    const here = sampleAir(Wx, b.g || 24, (la * Math.PI) / 180, (lo * Math.PI) / 180, 20, 0), st = Math.max(here.storm, here.clouds * 0.35);
    if (!best || st > best.st) best = { st, la, lo };
  }
  // that spot, body-fixed, put in the scene's frame as the world's turned (as giantClouds reads it back)
  const [e1, e2, ax] = b.basis, rot = (v, k, a) => v3.add(v3.add(v3.mul(v, Math.cos(a)), v3.mul(v3.cross(k, v), Math.sin(a))), v3.mul(k, v3.dot(k, v) * (1 - Math.cos(a))));
  const T0 = rot(e1, ax, b.spin), T1 = rot(e2, ax, b.spin), la = (best.la * Math.PI) / 180, lo = (best.lo * Math.PI) / 180;
  const n = v3.norm(v3.add(v3.add(v3.mul(T0, Math.cos(la) * Math.cos(lo)), v3.mul(T1, Math.cos(la) * Math.sin(lo))), v3.mul(ax, Math.sin(la))));
  const east = v3.norm(v3.cross(n, [0, 0, 1])), f = east, r = v3.norm(v3.cross(f, n)), u = v3.cross(r, f);
  return { scene, b, best, cam: { p: v3.add(b.c, v3.mul(n, b.R + 4)), f, r, u } }; // (4 km, not 20: the flashes are now placed in the decks (lightning3d.js), and from 20 km over the clouds most are past hearing (HEAR_KM))
}

test('the storm goes on undrawn: stormTick strikes and grows the bolts as drawing the clouds does, the same thunder', () => {
  const { scene, b, best, cam } = stormy();
  assert.ok(best.st > 0.3, `a stormy spot: ${JSON.stringify(best)}`);
  // the first strike's tick, and frames each eighth of a second from a little before it to well after
  let k = 0;
  while (k < 4000 && !(hash(k, 17, b.seed % 1000) < 0.05 * best.st * 0.8)) k++;
  assert.ok(k < 4000);
  const drawn = new SpaceRenderer(), quiet = new SpaceRenderer();
  for (let i = -2; i < 26; i++) {
    const o = { scene, cam, t: (k + i) / 8 + 0.01 };
    drawn.giantClouds(b, o);
    quiet.stormTick(o);
  }
  assert.ok((quiet.thunder || []).length > 0, 'thunder with nothing drawn');
  assert.equal(quiet.boltTick, drawn.boltTick);
  assert.equal(quiet.thunder.length, drawn.thunder.length);
  assert.deepEqual(quiet.thunder.map((q) => q && q.bins && [...q.bins].slice(0, 32)), drawn.thunder.map((q) => q && q.bins && [...q.bins].slice(0, 32)));
});

test('stormTick out of any giant\'s air: nothing happens', () => {
  const { scene, b } = stormy();
  const far = { p: v3.add(b.c, [b.R * 40, 0, 0]), f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] };
  const Rn = new SpaceRenderer();
  for (let i = 0; i < 400; i++) Rn.stormTick({ scene, cam: far, t: i / 8 });
  assert.ok(!(Rn.thunder || []).length && !(Rn.bolts || []).length);
});

test('a picture kept behind the galaxy map is not put behind the pause opened from it, nor the other way', () => {
  const hold = new PictureHold();
  let drawn = 0;
  const frame = (scene) => { const h = hold.begin(() => 'scale 1'); if (drawBehind(h, scene)) drawn++; return hold.end(h); };
  for (let i = 0; i < 20; i++) frame('galaxy:ship:chase');
  assert.equal(drawn, HOLD_FRAMES);
  assert.equal(frame('pause:ship'), 'keep', 'the pause: its own view drawn, not the map\'s kept one');
  for (let i = 0; i < 20; i++) frame('pause:ship');
  assert.equal(drawn, 2 * HOLD_FRAMES);
  assert.equal(frame('pause:ship'), 'use');
  assert.equal(frame('galaxy:ship:chase'), 'keep', 'back to the map: drawn afresh');
});

/** A canvas that only notes the little squares filled (x, y, w, h), whatever else is asked of it. */
function noting() {
  const rects = [], grad = { addColorStop() {} };
  const ctx = new Proxy({}, { get: (o, k) => (k === 'fillRect' ? (x, y, w, h) => rects.push([x, y, w, h]) : k in o ? o[k] : k.startsWith('create') ? () => grad : () => {}), set: (o, k, v) => ((o[k] = v), true) });
  return { ctx, rects };
}

test('a small star\'s cross whole at a finer grain: its arms touch it, at 1x, 2x and 3x', () => {
  for (const g of [1, 2, 3]) {
    const was = setGrain(g);
    try {
      const { ctx, rects } = noting();
      drawStar(ctx, 100, 60, 1e-6, { color: '#ffeecc', lum: 1 }, 0);
      const five = rects.slice(-5), [c] = five, q = 1 / g;
      assert.ok(five.every((r) => Math.abs(r[2] - q) < 1e-9), `grain ${g}: cells ${q} across`);
      for (const a of five.slice(1)) {
        const dx = Math.abs(a[0] - c[0]), dy = Math.abs(a[1] - c[1]);
        assert.ok((Math.abs(dx - q) < 1e-9 && dy < 1e-9) || (Math.abs(dy - q) < 1e-9 && dx < 1e-9), `grain ${g}: an arm at ${a} touching ${c}`);
      }
    } finally { setGrain(was); }
  }
});
