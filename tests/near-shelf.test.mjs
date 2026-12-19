// The near sea's shelf: the ball's shallows (from the fine map's heights) and the near sea read the same fine map through the same GLSL, and the near ground, the ball and the sea share one texture of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fineMap, fineMapCount, fineMapStats, FINE_KEEP } from '../src/flight/gpu-fine-map.js';
import { OCEAN_LIB, OCEAN_FS } from '../src/flight/gpu-ocean-glsl.js';
import { SEA_FS_MESH, SEA_FS_FAR, SEA_FS_NODES, SHELF_M } from '../src/flight/gpu-sea-glsl.js';
import { SEA_SAMPLERS } from '../src/flight/gpu-sea-draw.js';
import { SAMPLERS as OCEAN_SAMPLERS } from '../src/flight/gpu-ocean-draw.js';
import { GROUND_SAMPLERS } from '../src/flight/gpu-ground-draw.js';
import { SFLAG } from '../src/flight/gpu-sea.js';
import { gpuShelfWanted, gpuAerialWanted } from '../src/render/gpu/context.js';

/** A card that only counts what is sent to it. */
function fakeDev(gen = 1) {
  const calls = { create: 0, del: 0, upload: 0, storage: 0 };
  let id = 0;
  const gl = {
    TEXTURE0: 33984, TEXTURE_2D: 3553, RGBA8: 1, RGBA: 2, UNSIGNED_BYTE: 3, LINEAR_MIPMAP_LINEAR: 4, LINEAR: 5, REPEAT: 6, CLAMP_TO_EDGE: 7,
    TEXTURE_MIN_FILTER: 8, TEXTURE_MAG_FILTER: 9, TEXTURE_WRAP_S: 10, TEXTURE_WRAP_T: 11,
    bound: {}, unit: 0,
    createTexture() { calls.create++; return { id: ++id }; }, deleteTexture() { calls.del++; },
    activeTexture(u) { this.unit = u - this.TEXTURE0; }, bindTexture(t, tex) { this.bound[this.unit] = tex; },
    texStorage2D() { calls.storage++; }, texSubImage2D() { calls.upload++; }, generateMipmap() {}, texParameteri() {},
  };
  return { gl, generation: gen, calls };
}
const hiOf = () => ({ w: 1024, h: 512, rgba: new Uint8Array(16) });

test('one texture of a fine map: sent on the first ask, the same handle for every drawer after, each on its own unit', () => {
  const dev = fakeDev(), hi = hiOf(), b0 = fineMapStats.uploads;
  const a = fineMap(dev, hi, OCEAN_SAMPLERS.uHi), b = fineMap(dev, hi, GROUND_SAMPLERS.uHi), c = fineMap(dev, hi, SEA_SAMPLERS.uHi);
  assert.equal(a, b); assert.equal(b, c);
  assert.equal(dev.calls.create, 1); assert.equal(dev.calls.upload, 1); assert.equal(fineMapStats.uploads - b0, 1);
  for (const u of [OCEAN_SAMPLERS.uHi, GROUND_SAMPLERS.uHi, SEA_SAMPLERS.uHi]) assert.equal(dev.gl.bound[u], a, `bound on unit ${u}`);
});
test('the fine maps kept are few: the least recently asked goes, a fresh card (generation) starts over', () => {
  const dev = fakeDev(), his = Array.from({ length: FINE_KEEP + 1 }, hiOf);
  for (const h of his) fineMap(dev, h, 8);
  assert.equal(fineMapCount(dev), FINE_KEEP); assert.equal(dev.calls.del, 1);
  const before = dev.calls.create;
  fineMap(dev, his[FINE_KEEP], 8); // still there
  assert.equal(dev.calls.create, before);
  fineMap(dev, his[0], 8); // the first was the one let go of: sent again
  assert.equal(dev.calls.create, before + 1);
  dev.generation = 2; // (a card that came back after a loss: nothing of the old textures is there)
  assert.equal(fineMapCount(dev), 0);
  fineMap(dev, his[0], 8);
  assert.equal(fineMapCount(dev), 1);
});
test('no drawer sends or keeps a copy of the fine map: the upload is in gpu-fine-map.js alone', () => {
  const dir = new URL('../src/flight/', import.meta.url);
  const holders = fs.readdirSync(dir).filter((f) => f.endsWith('.js') && /\bhi\.rgba\b/.test(fs.readFileSync(new URL(f, dir), 'utf8')));
  assert.deepEqual(holders, ['gpu-fine-map.js']);
  for (const f of ['gpu-ground-draw.js', 'gpu-ocean-draw.js', 'gpu-worlds-draw.js', 'gpu-sea-draw.js']) assert.ok(/fineMap\(/.test(fs.readFileSync(new URL(f, dir), 'utf8')), `${f} asks for the shared texture`);
  assert.ok(!/hiSrc/.test(fs.readFileSync(new URL('gpu-ground-draw.js', dir), 'utf8') + fs.readFileSync(new URL('gpu-ocean-draw.js', dir), 'utf8')), 'the old copies are gone');
});
test('the shelf is one piece of GLSL: the ball and all three near-sea programs have it, and the sea reads it at the pixel', () => {
  assert.equal(OCEAN_LIB.split('float hiShelf(').length, 2); assert.equal(OCEAN_LIB.split('float shelfDepth(').length, 2);
  assert.ok(OCEAN_FS.includes(OCEAN_LIB) && /hiWorld\(bp, t, a, F, c\)/.test(OCEAN_FS));
  assert.ok(/float hiWorld\([^)]*\) \{ return hiShelf\(/.test(OCEAN_LIB), 'the ball goes through the same function');
  for (const [name, src] of [['mesh', SEA_FS_MESH], ['far', SEA_FS_FAR], ['nodes', SEA_FS_NODES]]) { assert.ok(src.includes(OCEAN_LIB.slice(0, 2000)), name); assert.ok(src.includes('float hiShelf('), name); }
  assert.ok(/hdn = shelfDepth\(toMap\(u\), dist \/ \(uS\[SH_VIEW\]\.z \* Rm\)\)/.test(SEA_FS_MESH) && /float depthM = depC \+ h/.test(SEA_FS_MESH), 'the near water\'s color takes the shelf, at the pixel\'s own size');
  assert.ok(/float hd = shelfDepth\(tm, dist \//.test(SEA_FS_FAR), 'and the far sea');
  assert.ok(/shelfDepth\(tm, \(t \* vl\)/.test(SEA_FS_NODES), 'the nodes know whether they are over the shelf');
  assert.ok(/f\.w > 1\.5/.test(SEA_FS_FAR) && /fsh/.test(SEA_FS_FAR), 'pixels near a shelf node are worked out, not blended');
  assert.ok(SHELF_M >= 60 && SHELF_M <= 200, 'a floor shows through the water to a few dozen meters');
});
test('the sea\'s fine-map unit collides with no other of its samplers (the ocean\'s own 8 is the wind grids\' here)', () => {
  const units = Object.entries({ ...OCEAN_SAMPLERS, ...SEA_SAMPLERS }).map(([, u]) => u);
  assert.equal(SEA_SAMPLERS.uHi, 14); assert.equal(units.filter((u) => u === 14).length, 1);
  assert.equal(new Set(Object.values(SEA_SAMPLERS)).size, Object.keys(SEA_SAMPLERS).length);
});
test('the gates: ?nearshelf=0 gives the 384 map\'s depth and the sea\'s own haze back, ?nearair=0 stays what it was', () => {
  assert.equal(gpuShelfWanted(''), true); assert.equal(gpuShelfWanted('?nearshelf=0'), false); assert.equal(gpuShelfWanted('?x=1&nearshelf=0&y=2'), false); assert.equal(gpuShelfWanted('?nearshelf=1'), true);
  assert.equal(gpuAerialWanted('?nearair=0'), false); assert.equal(gpuAerialWanted('?nearshelf=0'), true);
  const draw = fs.readFileSync(new URL('../src/flight/gpu-sea-draw.js', import.meta.url), 'utf8');
  assert.ok(/gpuShelfWanted\(\)/.test(draw) && /gpuAerialWanted\(\) && gpuShelfWanted\(\)/.test(draw));
});
test('the near sea\'s haze from high up is the ball\'s (aerial-glsl.js hazeOver), by the share of the air the eye is over, behind its own flag bit', () => {
  const bits = Object.values(SFLAG); assert.equal(new Set(bits).size, bits.length);
  assert.ok(SFLAG.BALLAIR && (SFLAG.BALLAIR & (SFLAG.BALLAIR - 1)) === 0, 'a bit of its own');
  assert.ok(/#define SF_BALLAIR 64/.test(SEA_FS_FAR));
  const air = SEA_FS_FAR.slice(SEA_FS_FAR.indexOf('vec3 seaAir('));
  assert.ok(/SF_BALLAIR\) != 0 && wOrb > 0\.0/.test(air) && /hazeOver\(s2\.z, mu, u, v, L/.test(air) && /\* wOrb;/.test(air));
});
