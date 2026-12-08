// The Knockbell's own green light (fauna.js glowKm, faunaGlowFade; render.js faunaGlow): seen in the dark of the deep
// from farther than its body, fading in over the last part of that reach; the kinds without a light have none.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SPECIES, faunaGlowFade, faunaFade, faunaMesh } from '../src/flight/fauna.js';

test('a Knockbell glows from farther than its body is seen, fading in smoothly', () => {
  const R = SPECIES.knockbell.glowKm;
  assert.ok(R > SPECIES.knockbell.drawKm, 'its glow reaches past its body');
  assert.equal(faunaGlowFade('knockbell', R + 0.01), 0);
  assert.equal(faunaGlowFade('knockbell', SPECIES.knockbell.drawKm), 1);
  let was = 1;
  for (let d = SPECIES.knockbell.drawKm; d <= R; d += 0.05) { const a = faunaGlowFade('knockbell', d); assert.ok(a <= was + 1e-9 && was - a < 0.06, `${d.toFixed(2)} km: ${a}`); was = a; }
  assert.equal(faunaFade('knockbell', (SPECIES.knockbell.drawKm + R) / 2), 0, 'past its body, only the glow');
});

test('only the kinds with a light of their own glow, and the Knockbell has its green nodes', () => {
  for (const sp of Object.keys(SPECIES)) if (!SPECIES[sp].glowKm) assert.equal(faunaGlowFade(sp, 0.1), 0, sp);
  const glow = faunaMesh('knockbell', 0).filter((p) => p.tag === 'glow');
  assert.ok(glow.length >= 5, `${glow.length} glowing parts`);
  for (const p of glow) assert.ok(p.c[1] > p.c[0] && p.c[1] > p.c[2], 'green');
});
