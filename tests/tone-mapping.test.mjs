// The lighting track's step 1: the filmic tone curve of the GPU path (src/render/tone.js, the card's FS.tone in src/render/gpu/compose-gl.js, the TONE MAPPING row of the graphics settings).
// What Node can check without a card: the curve's shape (the shadows and middle left as drawn, the top rolled off, monotone, never above white), the shader built from the same numbers,
// the setting (off / filmic, filmic by default, in every preset and on the screen), and the pass's place in the frame (after the picture's effects, before the palette and dither,
// no readback). The card's own picture against this arithmetic is tools/lighting-track-shots.mjs (docs/lighting/).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TONE, TONE_MODES, shoulder, shoulderS, toneRgb, toneUniform } from '../src/render/tone.js';
import { FS } from '../src/render/gpu/compose-gl.js';
import { GFX, PRESETS, setGfx, gfx } from '../src/render/graphics.js';
import { GRAPHICS_ROWS } from '../src/flight/panels.js';

test('the curve leaves the shadows and the middle as drawn, and rolls the top off without clipping', () => {
  for (let v = 0; v <= 255; v++) {
    const [r, g, b] = toneRgb(v, v, v);
    assert.ok(r === g && g === b, 'a gray stays gray');
    if (Math.pow(v / 255, TONE.gamma) <= TONE.knee) assert.equal(r, v, `${v} is under the knee: untouched`);
    assert.ok(r <= v, 'never brighter than it was');
  }
  const [w] = toneRgb(255, 255, 255);
  assert.ok(w < 255 && w >= 240, `white comes to ${w}: soft, not dull`);
  let last = -1;
  for (let v = 0; v <= 255; v++) { const [r] = toneRgb(v, v, v); assert.ok(r >= last, 'monotone'); last = r; }
  assert.ok(toneRgb(250, 250, 250)[0] - toneRgb(230, 230, 230)[0] < 20, 'the last steps are squeezed together: the roll-off');
});

test('the shoulder: slope 1 at the knee (no kink), the white point at the top, light over 1 still goes through', () => {
  const h = 1e-5, s = shoulderS();
  assert.ok(s > 0);
  const slope = (shoulder(TONE.knee + h) - shoulder(TONE.knee)) / h;
  assert.ok(Math.abs(slope - 1) < 1e-3, `slope at the knee ${slope}`);
  assert.ok(Math.abs(shoulder(1) - TONE.white) < 1e-9);
  assert.ok(shoulder(2) > shoulder(1) && shoulder(0.2) === 0.2);
});

test('a bright saturated light goes toward white in its middle; a dim one keeps its color', () => {
  const dim = toneRgb(120, 60, 24), lamp = toneRgb(255, 140, 50);
  assert.deepEqual(dim, [120, 60, 24]);
  assert.ok(lamp[2] / lamp[0] > 50 / 255 + 0.05, `the blue of a bright orange comes up: ${lamp}`);
  assert.ok(lamp[0] > lamp[1] && lamp[1] > lamp[2], 'it is still orange');
});

test('the shader is made from the same numbers as the curve, and writes the depth it read', () => {
  const t = FS.tone;
  assert.ok(t.includes(`KNEE = ${TONE.knee.toFixed(4)}`) && t.includes(`WHITE = ${TONE.white.toFixed(4)}`) && t.includes(`SH = ${shoulderS().toFixed(6)}`));
  assert.ok(t.includes(`vec3(${TONE.gamma.toFixed(2)})`) && t.includes('base.a') && t.includes('oDepth = zEncode(bz)'));
  assert.ok(t.includes('uniform vec4 uT;'));
  // no texelFetch beyond the frame's own pixel: no readback and no neighbors, one pass
  assert.equal((t.match(/texelFetch/g) || []).length, 2, 'the prelude\'s two fetches (color and depth) and nothing else');
});

test('the setting: off or filmic, filmic by default and in every preset, one row on the graphics screen, before the palette', () => {
  const row = GFX.find((r) => r.id === 'tone');
  assert.deepEqual(row.values, TONE_MODES);
  assert.equal(gfx('tone'), 'filmic', 'the default');
  for (const [name, p] of Object.entries(PRESETS)) assert.equal(p.tone, 'filmic', name);
  assert.equal(setGfx('tone', 'off'), 'off'); assert.equal(setGfx('tone', 'sepia'), 'off', 'a value the row does not take is refused'); setGfx('tone', 'filmic');
  assert.equal(GRAPHICS_ROWS.filter((id) => id === 'tone').length, 1);
  assert.ok(GRAPHICS_ROWS.indexOf('tone') < GRAPHICS_ROWS.indexOf('palette'));
  assert.equal(toneUniform('off'), null);
  assert.deepEqual(toneUniform('filmic', 1.5), [1.5, TONE.desat, 0, 0]);
});

test('the frame runs it after the effects and before the palette and dither (one pass, the same frame)', () => {
  const src = fs.readFileSync(new URL('../src/flight/render-post.js', import.meta.url), 'utf8');
  const iFx = src.indexOf('X.motionBlurOff()'), iTone = src.indexOf('C.tone(G2, tu)'), iQuant = src.indexOf('C.quant(G2, quant)');
  assert.ok(iFx > 0 && iTone > iFx && iQuant > iTone, 'bloom, FXAA, sharpening, motion blur, then the curve, then the palette');
  const ui = ['pilot.js', 'pilot/view.js'].map((f) => fs.readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8')).join('\n'); // (the pilot.js split: the code this reads is in src/ui/pilot/view.js too)
  assert.ok(ui.includes("tone: gfx('tone')"), 'the settings reach the frame by its options');
});
