// The soft terminator on water worlds (lighting.js sunSoft): the sea's branches on the processor (render.js, sea-draw.js,
// haze.js) and on the card (gpu-ocean-glsl.js, the GLSL twin lsSunSoft) take the same eased ramp a plain world does, and
// none keeps the old clamped ramp (lam * 1.05 + 0.04), whose corner on the night side the soft one removes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OCEAN_FS } from '../src/flight/gpu-ocean-glsl.js';
import { GLSL_LIGHT } from '../src/flight/lighting.js';

const src = (f) => readFileSync(new URL(`../src/flight/${f}`, import.meta.url), 'utf8');

test('no sea path keeps the old hard ramp: the terminator is sunSoft on the processor and lsSunSoft on the card', () => {
  const old = /(\* 1\.05 \+ 0\.04)/;
  for (const f of ['sea-draw.js', 'haze.js']) assert.ok(!old.test(src(f).replace(/^\s*\/\/.*$/gm, '')), `${f} still has the old ramp`);
  // (render.js keeps the ramp only inside sunSoft's own comment; its sea branches call sunSoft)
  assert.ok(!/clamp01\(lam \* 1\.05 \+ 0\.04\)/.test(src('render.js')));
  assert.ok(!old.test(OCEAN_FS.replace(GLSL_LIGHT, '').replace(/\/\/.*$/gm, '')), 'the water worlds\' shader still has the old ramp');
  assert.ok(OCEAN_FS.includes(GLSL_LIGHT) && (OCEAN_FS.match(/lsSunSoft\(lam\)/g) || []).length >= 3);
  assert.ok((src('sea-draw.js').match(/sunSoft\(/g) || []).length >= 8 && src('haze.js').includes('sunSoft(mu)'));
});
