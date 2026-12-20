// The racer-level Courser (tools/blender/models/courser.py): the triangle budget of the hover racers' bar (a LOD 0 of 15k-25k, a LOD 1 of about 3k, a silhouette LOD 2 of a few
// hundred), the racers' player slots on its materials (paint, light), the parts that move with their pivots, smooth vertex normals and mipped textures in what the card is given.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadHdModel, hdPolys } from '../src/models/index.js';
import { costOf } from '../src/models/hdm.js';

const model = await loadHdModel('courser');

test('triangle budget: racer-level LOD 0, about 3k LOD 1, a few hundred LOD 2', () => {
  const c = costOf(model);
  assert.ok(c[0].tris >= 15000 && c[0].tris <= 25000, `LOD 0 ${c[0].tris}`);
  assert.ok(c[1].tris >= 2000 && c[1].tris <= 5000, `LOD 1 ${c[1].tris}`);
  assert.ok(c[2].tris >= 200 && c[2].tris <= 700, `LOD 2 ${c[2].tris}`);
  assert.equal(model.lods[0].atlas.w, 1024); assert.equal(model.lods[2].atlas.w, 128);
});

test('materials follow the racers\' convention: the livery accent is paint, the lamps are light', () => {
  const by = Object.fromEntries(model.materials.map((m) => [m.name, m]));
  assert.equal(by.orange.player, 'paint');
  for (const n of ['nav_red', 'nav_green', 'thrust', 'beacon', 'lamp_white']) assert.equal(by[n].player, 'light', n);
  assert.ok(model.materials.filter((m) => m.player).every((m) => ['paint', 'light'].includes(m.player)));
  // the accent is on real faces (geometry the player can repaint), not only in the texture
  assert.ok(hdPolys('courser', 0).filter((f) => f.kind === 'ext').length > 10000);
});

test('moving parts have pivots: gear, canopy, boarding ramp, the two utility turrets', () => {
  const part = (n) => model.parts.find((p) => p.name === n);
  assert.equal(part('gear').gear, true);
  for (const n of ['canopy', 'ramp', 'turret_p', 'turret_s']) { const p = part(n); assert.ok(p, n); assert.equal(p.pivot.length, 3, n); assert.equal(p.axis.length, 3, n); assert.equal(p.range.length, 2, n); }
  assert.ok(part('ramp').pivot[1] < 0, 'the ramp is on the port flank');
  const P = hdPolys('courser', 0);
  assert.ok(P.filter((f) => f.gear).length > 1500, 'the legs are modeled with struts, pistons, knees and feet');
});

test('the card is given smooth normals where a face is round, and the mip chain with the atlas', () => {
  const P = hdPolys('courser', 0), smooth = P.filter((f) => f.vn);
  assert.ok(smooth.length > 1500 && smooth.length < P.length, `${smooth.length} smooth faces of ${P.length}`);
  for (const f of smooth.slice(0, 200)) for (const v of f.vn) assert.ok(Math.abs(Math.hypot(...v) - 1) < 0.02);
  const tex = P.find((f) => f.tex).tex;
  assert.ok(tex.mips.length >= 6 && tex.mips[0] === tex && tex.mips[1].w === 512, 'the atlas and halves of it down to 8 texels');
  assert.equal(tex.mips[tex.mips.length - 1].w, 8);
});

test('lamps and glass are not smooth-shaded or textured: they keep their own paths', () => {
  const P = hdPolys('courser', 0);
  assert.ok(P.filter((f) => f.kind !== 'ext').every((f) => !f.vn && !f.tex));
  assert.ok(P.filter((f) => f.tag === 'thrust').length >= 18);
});
