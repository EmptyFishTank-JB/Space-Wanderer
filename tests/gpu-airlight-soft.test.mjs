// The air's light on a hull deep in a giant's cloud: the soft cap the user asked for (more variation than the processor's hard 0.6 cap and 0.6 ambient share).
import test from 'node:test';
import assert from 'node:assert/strict';
import { AIRLIGHT } from '../src/flight/gpu-air.js';
import * as G from '../src/flight/gpu-air-glsl.js';

// the same knee as the shader's alSoft, in JS
const soft = (x) => { x = Math.max(x, 0); const r = AIRLIGHT.difCap - AIRLIGHT.difKnee; return x <= AIRLIGHT.difKnee ? x : AIRLIGHT.difKnee + r * (1 - Math.exp(-(x - AIRLIGHT.difKnee) / r)); };

test('the soft cap: as before up to the knee, past it rising smoothly toward the cap, never a hard stop', () => {
  assert.ok(AIRLIGHT.difKnee < 0.6 && AIRLIGHT.difCap > 0.6, 'the knee under the old cap, the ceiling over it');
  for (const x of [0, 0.1, 0.25, AIRLIGHT.difKnee]) assert.equal(soft(x), x);
  let prev = soft(AIRLIGHT.difKnee);
  for (let x = AIRLIGHT.difKnee + 0.05; x < 5; x += 0.05) { const y = soft(x); assert.ok(y > prev && y < AIRLIGHT.difCap); prev = y; }
  assert.ok(soft(1.5) > 0.6, 'bright cloud goes past the old hard 0.6');
});

test('the ambient floor takes a smaller share, so the sun side, the top light and a flash still show', () => {
  assert.ok(AIRLIGHT.ambShare < 0.6);
  assert.ok(AIRLIGHT.ambShare * AIRLIGHT.difCap < 0.6, 'the floor at the brightest stays under the old one');
});

test('the shader takes the constants from AIRLIGHT and uses the soft cap where the hard one was', () => {
  const src = Object.values(G).filter((v) => typeof v === 'string').join('\n');
  assert.match(src, /#define AL_DIFKNEE/); assert.match(src, /#define AL_DIFCAP/); assert.match(src, /#define AL_AMBSHARE/);
  assert.match(src, /float alSoft\(float x\)/);
  assert.ok(!/min\(0\.6, dif \+ lumF\)/.test(src), 'no hard cap on the glow left');
  assert.match(src, /AL_AMBSHARE \* dif/);
});
