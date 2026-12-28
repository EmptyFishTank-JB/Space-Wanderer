// A giant's air, from its review: what flashes in it (a ship blowing up, a hit, a jump) is seen through as much of the
// air as lies between, as the star's glare is (render.js compose); and what's a single pixel in it (an Aero-glint, a
// ship too far to be a shape) is fogged by its own distance, not by all the air behind it (model, airOver).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { weatherOf, cloudBands } from '../src/flight/atmosphere.js';

const s0 = fresh('clouds-a'), seed = s0.space.galaxySeed, at = mavisAt(seed, data.space);
const scene = systemScene(seed, at.systemId, data.space, 0), b = scene.byId[at.bodyId], B = cloudBands(weatherOf(b), b.g || 24);
// (the camera's place, 0.2 up from the star's side in the old galaxy's Mavis 1102; 0.2 down in the Milky Way's: there the deck is as thick as the tests were written for)
const sun = v3.norm(v3.mul(b.c, -1)), up0 = v3.norm(v3.add(sun, [0, 0, -0.2])), east0 = v3.norm(v3.cross(up0, [0, 0, 1]));
function camAt(alt, look = 0) { const f = v3.norm(v3.add(east0, v3.mul(up0, look))), r = v3.norm(v3.cross(f, up0)), u = v3.cross(r, f); return { p: v3.add(b.c, v3.mul(up0, b.R + alt)), f, r, u }; }
const rgb = (p) => [p & 255, (p >>> 8) & 255, (p >>> 16) & 255];

/** A 2D context that keeps every fill: where, how (its compositing), and the alpha it was drawn at. */
function recorder() {
  const ops = [];
  let fs = null;
  return {
    ops, canvas: { width: 320 }, globalCompositeOperation: 'source-over', globalAlpha: 1,
    save() {}, restore() {}, setTransform() {}, drawImage() {}, putImageData() {},
    createRadialGradient() { return { addColorStop() {} }; },
    set fillStyle(v) { fs = v; }, get fillStyle() { return fs; },
    fillRect(x, y, w, h) { ops.push({ x: x + w / 2, y: y + h / 2, w, op: this.globalCompositeOperation, alpha: this.globalAlpha }); },
  };
}
/** The frame drawn with a ship blowing up and a hit `km` ahead: the fills drawn round it, and how much air is between. */
function flashAt(cam, km) {
  const p = v3.add(cam.p, v3.mul(cam.f, km)), Rn = new SpaceRenderer(), key = Object.keys(Rn.bufs)[0];
  Rn.bufs[key].img = {}; Rn.bufs[key].layer = { getContext: () => ({ putImageData() {} }) }; // (a canvas to compose onto)
  const ctx = recorder();
  Rn.render(ctx, { cam, scene, t: 3, booms: [{ p, age: 0.05, size: 40, seed: 3 }], impacts: [{ p, k: 1, shield: false }], orbits: false }, 1);
  const q = SpaceRenderer.project(cam, p), near = ctx.ops.filter((o) => o.w < 200 && Math.abs(o.x - q.x) < 40 && Math.abs(o.y - q.y) < 40); // (not the frame's own backdrop)
  return { near, T: Rn.airFrame.A.through(q.x, q.y, km) };
}

test('a ship blowing up 5 km into a deck is hidden by it; over the decks it shows, as dim as the air between makes it', () => {
  for (const alt of [B.deck.mid, B.low.mid]) {
    const r = flashAt(camAt(alt, 0), 5);
    assert.ok(r.T < 1e-3, `${alt.toFixed(1)} km: the deck hides it (${r.T})`);
    // (drawn after the air with nothing in front: a hundred fills at full strength through cloud that hid the ship)
    assert.equal(r.near.filter((o) => o.alpha > 0.01).length, 0, `${alt.toFixed(1)} km: nothing of it drawn through the deck`);
  }
  const clear = flashAt(camAt(10, 0), 5);
  assert.ok(clear.T > 0.9, `clear air: ${clear.T}`);
  assert.ok(clear.near.length > 20, `over the decks the fireball drawn: ${clear.near.length} fills`);
  for (const o of clear.near) assert.ok(o.alpha > 0.9 && o.alpha <= 1, `as dim as the air before it: ${o.alpha}`);
});

test('an Aero-glint and a far ship\'s light are fogged by the air before them, not by all of it', () => {
  const t4 = [0, 0, 0, 0];
  for (const [alt, look, km, m] of [[-18, 0, 1, { mesh: 'speck', glint: 0 }], [-18, 0, 1, { mesh: 'speck', glint: 1 }], [18, -0.3, 0.4, { mesh: 'speck', glint: 0 }], [25, -0.05, 50, { mesh: 'courser' }], [-33, 0, 45, { mesh: 'courser' }]]) { // (-20 to -18 and -33: deck layout 2 (docs/giant-scale/) made -20 km the clear gap between the decks, where a ship 45 km off is seen; -33 km is in the lower deck)
    const cam = camAt(alt, look), p = v3.add(cam.p, v3.mul(cam.f, km));
    const shot = (models) => { const Rn = new SpaceRenderer(); Rn.render(null, { scene, cam, t: 3, models, orbits: false }, 1); return Rn; };
    const A = shot([{ ...m, p, f: cam.f, r: cam.r, u: cam.u }]), Z = shot([]);
    const q = SpaceRenderer.project(cam, p), x = Math.floor(q.x), y = Math.floor(q.y), k = y * A.R.w + x;
    const was = rgb(Z.R.color[k]), got = rgb(A.R.color[k]), F = A.airFrame.A;
    const dx = (x + 0.5 - A.R.w / 2) / F.focal, dy = -(y + 0.5 - A.R.h / 2) / F.focal, fog = F.fog(x, y, (q.z) * Math.sqrt(1 + dx * dx + dy * dy), t4);
    if (m.mesh === 'speck') {
      // laid over what's seen past it by its own share: the air up to it, it, through that air
      const a = Math.min(1, (0.25 + 0.75 * m.glint) * (0.35 + 0.65 * Math.max(0, 1 - km / 1.6))), c = m.glint > 0.2 ? [255, 250, 225] : [170, 180, 190];
      const want = was.map((v, i) => v + (fog[i] + fog[3] * c[i] - v) * a);
      for (let i = 0; i < 3; i++) assert.ok(Math.abs(got[i] - want[i]) <= 2, `a speck ${km} km off at ${alt} km: ${got} against ${want.map(Math.round)} (past it ${was})`);
      assert.ok(got.some((v, i) => v - was[i] >= 4), `a speck ${km} km off at ${alt} km shows: ${got} over ${was}`);
    } else if (fog[3] > 0.5) assert.ok(got[0] + got[1] + got[2] > was[0] + was[1] + was[2] + 150, `a ship's light ${km} km off in clear air, at ${alt} km: ${got} over ${was}`);
    else assert.ok(got.every((v, i) => Math.abs(v - was[i]) <= 8), `a ship's light ${km} km off past the decks, at ${alt} km: all but gone, ${got} over ${was}`);
  }
});
