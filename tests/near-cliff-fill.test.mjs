// Faces the star does not reach (the black cliff faces): the crisp near ground gives a tilted face the sky's fill and the bare rock its strata (gpu-ground-glsl.js crispTint, flags 32 and 64 of the view's
// word), and level ground is untouched. As far as Node can see it: the shader's terms, the flag bits the drawer sets, the gate; the pictures and numbers are tools/seabed-shots.mjs's (docs/worlds/near/seabed).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { groundFS, GROUND_FS } from '../src/flight/gpu-ground-glsl.js';

const src = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('a face turned from the star is lit by the sky: the fill is the deficit against level ground (so level ground is exactly as it was), by the air, the star\'s height and the sky the face sees', () => {
  for (const fx of [false, true]) {
    const fs_ = groundFS(fx);
    assert.ok(/\(fl & 32\) != 0/.test(fs_), 'behind the fill\'s bit');
    assert.ok(/float deficit = max\(0\.0, litFlat - \(flr \+ sunT\)\)/.test(fs_), 'only what a tilted face lacks of what level ground has');
    assert.ok(/litV \+= tintS \*/.test(fs_) && /tilt/.test(fs_));
    assert.ok(/vec3 tint = c \* litV;/.test(fs_), 'the albedo takes the lit vector, not the old scalar');
  }
  // (a level pixel: nP is dd0, tilt 0, and the face's own lit is the flat lit, so the deficit is 0: the fill adds nothing; the same two terms in JS)
  const sunSoft = (lam) => { const x = lam * 1.05 + 0.04, T = 0.3; if (x <= 0) return 0; if (x >= 1) return 1; if (x < T) { const s = x / T; return T * s * s * (2 - s); } if (x > 1 - T) { const s = (1 - x) / T; return 1 - T * s * s * (2 - s); } return x; };
  const flr = 0.03, fill = (lamFlat, lamFace, up) => { const deficit = Math.max(0, flr + sunSoft(lamFlat) - (flr + sunSoft(lamFace))), tilt = Math.min(1, Math.max(0, (1 - up - 0.02) / 0.28)); return 0.8 * deficit * (0.55 + 0.45 * up) + 0.4 * tilt; };
  assert.equal(fill(0.5, 0.5, 1), 0, 'level ground: no fill');
  assert.ok(fill(0.5, -0.2, 0.7) > 0.25, 'a face the star never reaches gets a quarter of the light level ground has or more');
  assert.ok(fill(0.5, 0.9, 0.95) >= 0, 'a face toward the star is not darkened by it');
});

test('the bare rock has strata: beds of a few meters, tens and about a hundred by the real height, each its own lightness and warmth, and steep ground shows rock from about 13 degrees up', () => {
  const s = groundFS(false);
  assert.ok(/float hs = hm \+/.test(s) && /floor\(hs \/ 2\.7\)/.test(s) && /floor\(hs \/ 14\.0\)/.test(s) && /floor\(hs \/ 83\.0\)/.test(s));
  assert.ok(/smoothstep\(fa, fb, 83\.0\)/.test(s), 'a bed too fine for a pixel is not worked');
  assert.ok(/rks = clamp\(\(0\.975 - slope\)/.test(s));
});

test('the drawer sets the bits and the view\'s word carries them only on the crisp look', () => {
  const d = src('src/flight/gpu-ground-draw.js');
  assert.ok(/if \(run\.fill\) flags \|= 32; if \(run\.seabed\) flags \|= 64;/.test(d));
  assert.ok(/flags \|= 4; maps = this\.mapsFor/.test(d), 'inside the crisp look\'s branch');
  const r = src('src/flight/render-post.js');
  assert.ok(/seabed: !!\(o\.post\.crisp && o\.post\.seabed\), fill: !!\(o\.post\.crisp && o\.post\.fill\)/.test(r));
  assert.ok(GROUND_FS.length > 1000);
});
