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
