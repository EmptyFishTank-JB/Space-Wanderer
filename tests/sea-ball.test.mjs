// O0, the storm's readback (claude_review oceans code review P0-2): under about a kilometer over a water world, the card's ocean pass declines the world's ball (it sits 23 m under the sea), so the
// processor drew it and the card's frame was brought back every frame. Where the card's sea takes the frame the ball's step is dropped: the far sea draws the water to the horizon. Node has no card, so
// stand-ins stand for it: what matters is that the processor draws no ball and no sea, and nothing asks for the frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { coastShots } from '../dev/gpu-coast-shots.js';
import { setGpuSeaForTest } from '../src/flight/gpu-sea-draw.js';
import { setGpuGroundForTest } from '../src/flight/gpu-ground-draw.js';
import { setGpuOceanForTest } from '../src/flight/gpu-ocean-draw.js';
import { seaTakesFrame } from '../src/flight/gpu-sea.js';
import { rotate, v3 } from '../src/flight/world3d.js';

const SHOTS = (await coastShots(data)).filter((s) => s.kind === 'storm');
const POST = { gpu: true, shadows: true, detail: true, fog: false, shafts: false, dof: 0, ground: true, sea: true };

function draw(shot, post = POST) {
  const seas = [], calls = { ball: 0, syncs: [] };
  setGpuGroundForTest({ drawGround: () => true, last: { tris: 0 } });
  setGpuSeaForTest({ drawSea: (R, run) => { seas.push(run); return true; } });
  setGpuOceanForTest({ cost: { fixed: 0, perPx: 0, perWork: 0, margin: Infinity }, drawOcean: () => true });
  try {
    const r = new GraphicsRenderer(), o = shot.opts(true), body = () => r.seaPass.F.body;
    const fill = r.sphereFill.bind(r);
    r.sphereFill = (S, oo) => { if (S.meshed && S.b.seas) calls.ball++; return fill(S, oo); };
    r.cpuSync = (why) => calls.syncs.push(why);
    r.render(null, { ...o, post }, 1);
    return { r, seas, calls, body };
  } finally { setGpuGroundForTest(undefined); setGpuSeaForTest(undefined); setGpuOceanForTest(undefined); }
}

test('near a water world\'s sea (the storm shots: 6 m to 900 m up) the processor draws no ball and no sea, and the card\'s frame is never asked for', () => {
  assert.ok(SHOTS.length >= 3);
  for (const s of SHOTS) {
    const { r, seas, calls, body } = draw(s);
    assert.equal(body().type, 'water_world', s.name);
    assert.equal(seas.length, 1, `${s.name}: the card's sea drew the frame`);
    assert.equal(r.stats.gpuSea.ok, true, s.name);
    assert.equal(calls.ball, 0, `${s.name}: no ball of the processor's`);
    assert.equal(r.stats.seaPass, undefined, `${s.name}: no processor sea`);
    assert.deepEqual(calls.syncs.filter((w) => w.includes(body().id) || w === 'sea'), [], `${s.name}: no trip for the sea world's ball or the sea (${calls.syncs})`); // (other worlds in the sky are the worlds' run's, which this test stands no card in for)
  }
});

test('where the card\'s sea is not asked for, the ball is drawn as ever', () => {
  const s = SHOTS.find((x) => x.name === 'stormSea');
  const { calls } = draw(s, { ...POST, sea: false });
  assert.ok(calls.ball > 0 || calls.syncs.some((w) => /worlds/.test(w)), 'the processor\'s ball, as before');
});

test('the precheck is canDrawSea\'s own answer on the frame\'s numbers', () => {
  for (const s of SHOTS) {
    const R = new SpaceRenderer(), o = s.opts(false);
    R.render(null, { ...o, post: undefined }, 1);
    const b = R.seaPass.F.body, eyeB = rotate(v3.sub(o.cam.p, b.c), b.axis, -b.spin);
    assert.equal(seaTakesFrame(b, eyeB, { W: R.R.w, H: R.R.h, FOCAL: R.R.focal, scale: 1 }), true, s.name);
  }
  assert.equal(seaTakesFrame({ seas: false }, [1, 0, 0], {}), false);
});
