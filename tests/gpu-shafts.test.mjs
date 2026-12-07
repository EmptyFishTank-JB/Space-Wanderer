// The light shafts with RENDERER on GPU: the star's depth the shafts go by (the glare's iz) is the one the processor
// leaves, so a star off the middle of the screen, whose rim is nearer than its middle pixel, streams the same light
// either way. A stand-in card that draws its run exactly as the processor does, then the game's own post().
import test from 'node:test';
import assert from 'node:assert/strict';
import { solScene } from '../tools/render-hash.mjs';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { setGpuWorldsForTest } from '../src/flight/gpu-worlds-draw.js';
import { v3 } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';

const { scene, sky } = solScene();
const B = scene.byId;
// out from the star toward a world, looking back at it, turned off the middle by yaw and pitch (degrees)
function nearStar(km, toward, yaw, pitch = 0) {
  const dir = v3.norm(B[toward].c), p = v3.mul(dir, km), fr = ortho(v3.mul(dir, -1), [0, 0, 1]);
  const a = (yaw * Math.PI) / 180, e = (pitch * Math.PI) / 180;
  const f = v3.norm(v3.add(v3.add(v3.mul(fr.f, Math.cos(a)), v3.mul(fr.r, Math.sin(a))), v3.mul(fr.u, Math.tan(e))));
  return { p, ...ortho(f, [0, 0, 1]) };
}
const POST = { shadows: true, detail: true, fog: false, shafts: true, dof: 0 };

test('light shafts round an off-center star: GPU (a card drawing as the processor does) the same as SOFTWARE', () => {
  let sent = 0;
  for (const [km, yaw, pitch] of [[3e6, 0, 0], [3e6, 20, 0], [5e6, 22, 8]]) for (const s of [1, 2]) {
    const o = { scene, sky, cam: nearStar(km, 'mercury', yaw, pitch), t: 12.5, orbits: false };
    const sw = new GraphicsRenderer();
    sw.render(null, { ...o, post: { ...POST, gpu: false } }, s);
    sw.post({ ...o, post: { ...POST, gpu: false } }, sw.airNow);
    const g = new GraphicsRenderer();
    setGpuWorldsForTest({ drawRun(R, run, oo) { sent++; g.drawSteps(run.steps, run.i0, run.i1, oo, null, null); return true; } });
    try { g.render(null, { ...o, post: { ...POST, gpu: true } }, s); } finally { setGpuWorldsForTest(undefined); }
    const name = `${km / 1e6}M km, ${yaw}/${pitch} degrees off, ${s}x`;
    assert.ok(sw.starAt && sw.starAt.k >= 0, `${name}: the star on the screen`);
    assert.deepEqual(g.starAt, sw.starAt, `${name}: the glare's place and depth`);
    g.post({ ...o, post: { ...POST, gpu: true } }, g.airNow);
    let differ = 0;
    for (let i = 0; i < g.R.bytes.length; i++) if (g.R.bytes[i] !== sw.R.bytes[i]) differ++;
    assert.equal(differ, 0, `${name}: bytes differing after the shafts`);
  }
  assert.ok(sent >= 4, `runs drawn on the stand-in card: ${sent}`);
});
