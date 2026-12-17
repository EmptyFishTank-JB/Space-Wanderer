// The cab art's cabPinned option (src/flight/gpu-last.js CABOPT): off by default, so the cab stays in the view's angles as it was; its shaders have the pinned scale behind uRef.w.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CABOPT } from '../src/flight/gpu-last.js';
import { CAB_VS, CABIMG_VS } from '../src/flight/gpu-last-glsl.js';

test('cabPinned is off by default, and both cab shaders scale by the screen when it is on and by the focal length when it is off', () => {
  assert.equal(CABOPT.cabPinned, false);
  for (const vs of [CAB_VS, CABIMG_VS]) assert.match(vs, /uRef\.w > 0\.5 \? uView\.y \/ \(2\.0 \* uRef\.z\) : uView\.z \/ uRef\.x/);
});
