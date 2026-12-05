// Mavis 1102's clouds near it, drawn as layers to fly among (render.js giantClouds): from above, the deck in the
// painting's reds; under the decks, cloud overhead hiding the stars; its rings still drawn from in its air.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { SpaceRenderer, CLOUD_KM } from '../src/flight/render.js';

function shot(alt, look) {
  const s = fresh('clouds-a'), seed = s.space.galaxySeed, at = mavisAt(seed, data.space);
  const scene = systemScene(seed, at.systemId, data.space, 0), b = scene.byId[at.bodyId];
  const sun = v3.norm(v3.mul(b.c, -1)), n = v3.norm(v3.add(sun, [0, 0, 0.2]));
  const east = v3.norm(v3.cross(n, [0, 0, 1])), f = v3.norm(v3.add(east, v3.mul(n, look))), r = v3.norm(v3.cross(f, n)), u = v3.cross(r, f);
  const cam = { p: v3.add(b.c, v3.mul(n, b.R + alt)), f, r, u };
  const Rn = new SpaceRenderer(), R = Rn.R;
  R.color.fill(0xff000000); R.depth.fill(0);
  Rn.giantClouds(b, { cam, scene, t: 0 });
  const px = (y) => { const p = R.color[y * R.w + (R.w >> 1)]; return [p & 255, (p >>> 8) & 255, (p >>> 16) & 255]; };
  return { R, px, Rn, b, cam, scene };
}

test('from above the clouds: the deck below in its reds, the space above left dark', () => {
  assert.ok(CLOUD_KM >= 300);
  const { px, R } = shot(200, -0.4);
  const below = px(R.h - 10), above = px(4);
  assert.ok(below[0] > 40 && below[0] > below[2], `the deck, red: ${below}`);
  assert.ok(above[0] + above[1] + above[2] < 60, `space above: ${above}`);
  assert.ok(R.depth[(R.h - 10) * R.w + (R.w >> 1)] > 0, 'the deck hides what is behind it');
});

test('under the decks: cloud overhead hides the sky, and the rings are still drawn from in the air', () => {
  const { px, R } = shot(-100, 0.9);
  const up = px(R.h >> 1);
  assert.ok(up[0] + up[1] + up[2] > 20, `a ceiling of cloud, not the black of space: ${up}`);
  assert.ok(R.depth[(R.h >> 1) * R.w + (R.w >> 1)] > 0);
  // the rings over the deck from just above it (the world's sphere not drawn: its clouds are)
  const t = shot(30, 0.05);
  assert.doesNotThrow(() => t.Rn.sphere(t.b, { cam: t.cam, scene: t.scene, t: 0 }, false, null, true)); // (inside the 1-bar radius too)
});

test('Mavis 1102 as painted: its dark bands in the south with pale streaks beneath, a glowing band near its south pole', async () => {
  const { bodyTexture, TEX_W, TEX_H } = await import('../src/render/celestial.js');
  const t = bodyTexture({ id: 'mavis-test', look: 'mavis', type: 'gas_giant', atmosphere: 'giant' }, 1);
  const row = (deg) => Math.round((deg / 180 + 0.5) * (TEX_H - 1));
  const lum = (deg) => { const j = row(deg); let s = 0; for (let i = 0; i < TEX_W; i++) { const o = (j * TEX_W + i) * 3; s += t.data[o] + t.data[o + 1] + t.data[o + 2]; } return s / TEX_W / 3; };
  assert.ok(lum(-13) < lum(-20.5) && lum(-35.5) < lum(-42.5), 'pale streaks south of each dark band');
  assert.ok(lum(-13) < lum(0) && lum(-35.5) < lum(-28), 'the bands darker than the red round them');
  const glowAt = (deg) => { const j = row(deg); let s = 0; for (let i = 0; i < TEX_W; i++) s += t.glow[j * TEX_W + i]; return s / TEX_W; };
  assert.ok(glowAt(-66) > 60 && glowAt(0) === 0 && glowAt(-40) === 0, 'only the band near the south pole glows');
  assert.deepEqual(t.glowC, [189, 99, 102]);
});

test('a giant\'s clouds move: its bands carried along by its jets and their edges rippling, the same at the same time', async () => {
  const { bodyTexture } = await import('../src/render/celestial.js');
  const { giantAt, flowOf } = await import('../src/flight/render.js');
  const b = { id: 'mavis-flow', R: 144628, seed: 3, b: { authored: 'mavis' }, type: 'gas_giant' };
  const tex = bodyTexture({ id: 'mavis-flow', look: 'mavis', type: 'gas_giant', atmosphere: 'giant' }, 1), flow = flowOf(b);
  const row = Math.round(((-0.23 / Math.PI) + 0.5) * 191);
  assert.ok(flow[row] > 0 && flow[Math.round(((-0.63 / Math.PI) + 0.5) * 191)] < 0, 'east along the upper dark band, west along the lower');
  let moved = 0;
  for (let i = 0; i < 64; i++) {
    const a = giantAt(tex, flow, i * 6, 40 + (i % 100), 0, [0, 0, 0, 0]), c = giantAt(tex, flow, i * 6, 40 + (i % 100), 60, [0, 0, 0, 0]);
    moved += Math.abs(a[0] - c[0]) + Math.abs(a[1] - c[1]) + Math.abs(a[2] - c[2]);
    assert.deepEqual(a, giantAt(tex, flow, i * 6, 40 + (i % 100), 0, [0, 0, 0, 0]));
  }
  assert.ok(moved / 64 > 1, `a minute on, the clouds have moved: ${moved / 64}`);
});
