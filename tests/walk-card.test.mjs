// The walked picture's end on the card (src/walk/walk-card.js, docs/engine/walk-perf.md): on foot with nothing outside in view, the card draws the interior alone and runs the
// picture's own effects itself, and where the processor drew the picture anyway (a fight, the ductwork) the card still ends it; so the processor's bloom, FXAA and buffers are not
// run on foot with the GPU renderer on. Guarded here: the wiring (render.js's interior alone, app.js's end after the walk's frame, walk.js's cardEnd for a fight's gun, app.js
// keeping the card's canvas for it), the end's passes in the processor's order with its options, refusals (no card frame, a processor canvas, SSAA), and the interior card's
// planes (interior-gl.js planes()): evaluated in single floats as the shader does, they pick tri()'s texel on a wall seen down its length, where the corners are far off the screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Raster, InteriorRecord } from '../src/walk/raster.js';
import { planes, AtlasPlan } from '../src/walk/interior-gl.js';
import { WALK_CARD, walkCardReady, walkCardCan, endWith } from '../src/walk/walk-card.js';
import { frameState } from '../src/render/gpu/context.js';
import { bloomOptions, SHARPEN_OPTIONS } from '../src/render/picture-fx.js';

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the wiring: the interior alone on the card, the app\'s end after the walk\'s frame, the card\'s canvas kept for it, no card end under a fight\'s gun', () => {
  const r = src('src/walk/render.js'), a = src('src/render/app.js'), w = src('src/ui/walk.js');
  assert.match(r, /!outside && m\.cardEnd !== false && walkCardReady\(ctx\) \? this\.interiorAlone\(/, 'render.js: no glass in view, the card draws the interior alone');
  assert.match(r, /return WalkCard\.interior\(ctx, tex, R\.w, R\.h\)/);
  assert.match(a, /this\.walk\.frame\(g, [^\n]*\n[^\n]*\n\s*if \(!frameState\.fxDone && frameState\.fx && [^\n]*walkCardReady\(g\)\) walkCardPicture\(g, fb, fb\.width, fb\.height\);/, 'app.js: the card ends what no flight frame ended');
  assert.match(a, /const walkEnds = cardEnds && walkCardCan\(\)/, 'app.js: the card\'s canvas kept while the walk\'s card end can take the frame');
  assert.match(w, /cardEnd: !hooks\.overlay/, 'walk.js: a fight\'s gun is drawn after the view: the app\'s end, not the view\'s');
  const ig = src('src/walk/interior-gl.js');
  assert.match(ig, /gl_FragDepth = uintBitsToFloat\(floatBitsToUint\(clamp\(iz \/ \$\{IZ_SPAN\}\.0, 0\.0, 1\.0\)\) & \$\{TIE_MASK\}u\)/, 'interior-gl.js: depth is 1/z itself (a float\'s precision relative to it), not 1 - 1/z'); // (walk perf round 2: its lowest mantissa bits dropped so faces in one plane tie, tests/walk-card2.test.mjs)
  assert.match(ig, /gl\.depthFunc\(gl\.GREATER\)/);
  assert.match(ig, /gl\.depthFunc\(gl\.LESS\); gl\.depthMask\(true\)/, 'the depth test put back for the other passes');
});

test('refused without a card frame, on a processor canvas, with SSAA; on by default', () => {
  assert.equal(WALK_CARD.on, true);
  assert.equal(walkCardCan(), true);
  const canvas = { width: 320, height: 180 }, ctx = { canvas, getContextAttributes: () => ({ willReadFrequently: false }) };
  frameState.fx = null;
  assert.equal(walkCardReady(ctx), false); assert.equal(WALK_CARD.why, 'no card frame');
  frameState.fx = { bloom: 1, fxaa: true, ssaa: { w: 640, h: 360 } };
  assert.equal(walkCardReady(ctx), false); assert.equal(WALK_CARD.why, 'ssaa');
  frameState.fx = { bloom: 1, fxaa: true, ssaa: null };
  assert.equal(walkCardReady(ctx), false); assert.equal(WALK_CARD.why, 'no card', 'no card made in Node');
  WALK_CARD.on = false;
  assert.equal(walkCardReady(ctx), false); assert.equal(WALK_CARD.why, 'off');
  WALK_CARD.on = true;
  frameState.fx = null;
});

test('the end\'s passes: bloom, FXAA, sharpening, the trail, the palette, in that order, with the processor\'s options; then one drawImage and the note', () => {
  const calls = [];
  const F = { w: 320, h: 180, read: () => ({ color: 'tex' }), counts: { passes: 0 } };
  const X = { dev: { generation: 1 }, bloom: (G, o) => calls.push(['bloom', o]), fxaa: () => calls.push(['fxaa']), sharpen: (G, o) => calls.push(['sharpen', o]), motionBlur: (G, o) => calls.push(['trail', o]), motionBlurOff: () => calls.push(['trailOff']) };
  const C = { quant: (G, q) => { calls.push(['quant', q]); return true; }, present: () => { calls.push(['present']); return { width: 320, height: 180, picW: 320, picH: 180 }; } };
  const drawn = [];
  const ctx = { canvas: { width: 320, height: 180 }, save() {}, restore() {}, setTransform() {}, drawImage: (...a) => drawn.push(a), globalCompositeOperation: 'source-over', globalAlpha: 1 };
  frameState.quantDone = false;
  const q = { palette: 'c64', dither: 1 };
  const done = endWith(ctx, X, C, F, { bloom: 2, fxaa: true, sharpen: true, motionBlur: 1, dt: 1 / 60, frame: 7, quant: q, scale: 1 });
  assert.deepEqual(calls.map((c) => c[0]), ['bloom', 'fxaa', 'sharpen', 'trail', 'quant', 'present']);
  assert.deepEqual(calls[0][1], bloomOptions(2, 1));
  assert.deepEqual(calls[2][1], SHARPEN_OPTIONS);
  assert.deepEqual(calls[3][1], { k: 0.3, dt: 1 / 60, frame: 7 });
  assert.deepEqual(done, { bloom: true, fxaa: true, sharpen: true, quant: true, ssaa: false, motionBlur: true });
  assert.equal(frameState.quantDone, true);
  assert.equal(frameState.fxDone, done);
  assert.equal(drawn.length, 1, 'one drawImage of the card\'s canvas');
  calls.length = 0;
  endWith(ctx, X, C, F, { bloom: 0, fxaa: false, sharpen: false, motionBlur: 0, quant: null, scale: 1 });
  assert.deepEqual(calls.map((c) => c[0]), ['trailOff', 'present'], 'nothing asked: no passes, the trail let go');
  frameState.fxDone = null; frameState.quantDone = false;
});

/** A card's division: a reciprocal good to about 2^-19 (not the exactly rounded one), then a product; the error's sign alternated by pixel, the worst either way. */
let flip = 0;
const div = (a, b) => Math.fround(a * Math.fround((1 + ((flip++ & 1) ? 1.9e-6 : -1.9e-6)) / b));
/** The shader's draw of one recorded triangle, in single floats, from planes(): { k, texel, iz } per pixel it takes. */
function shaderTri(A, B, C, mat, W, H, out) {
  const V = new Float32Array(35), f = Math.fround;
  planes(V, 8, A, B, C, false, W, H);
  const rx = V[8], ry = V[9], tex = mat.tex, E = f(-1e-4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = f(f(x + 0.5) - rx), dy = f(f(y + 0.5) - ry);
    const w0 = f(f(V[12] + f(V[13] * dx)) + f(V[14] * dy)), w1 = f(f(V[15] + f(V[16] * dx)) + f(V[17] * dy)), w2 = f(f(V[18] + f(V[19] * dx)) + f(V[20] * dy));
    if (w0 < E || w1 < E || w2 < E) continue;
    const iz = f(f(V[21] + f(V[22] * dx)) + f(V[23] * dy));
    const uz = f(f(V[24] + f(V[25] * dx)) + f(V[26] * dy)), vz = f(f(V[28] + f(V[29] * dx)) + f(V[30] * dy));
    let ix = Math.trunc(div(uz, iz)), iy = Math.trunc(div(vz, iz));
    ix = Math.max(0, Math.min(tex.w - 1, ix)); iy = Math.max(0, Math.min(tex.h - 1, iy));
    const k = y * W + x;
    if (out.iz[k] >= iz) continue; // (nearest wins, the first drawn on a tie: tri()'s test)
    out.iz[k] = iz; out.texel[k] = tex.data[iy * tex.w + ix];
  }
}

test('the interior card\'s planes pick tri()\'s texel on a wall seen down its length (single floats, the corners far off the screen)', () => {
  const W = 320, H = 180, tw = 1200, th = 110;
  const data = new Uint32Array(tw * th);
  for (let i = 0; i < data.length; i++) data[i] = 0xff000000 | (i & 0xffffff); // (every texel its own color: a texel taken is told by its color)
  const tex = { w: tw, h: th, data };
  // a wall 40 m long down the right of a hall, from beside the eye (cut at the near plane) to far ahead; and the floor under it
  const quads = [
    [[[0.4, 1.6, -1.2], [40, 1.6, -1.2], [40, 1.6, 2.2], [0.4, 1.6, 2.2]], [[0, th], [tw, th], [tw, 0], [0, 0]]],
    [[[-0.3, 1.6, -1.2], [40, 1.6, -1.2], [40, -4, -1.2], [-0.3, -4, -1.2]], [[0, 0], [tw, 0], [tw, th], [0, th]]],
  ];
  const draw = (R) => { R.begin({ at: [0, 0, 0], yaw: 0, pitch: -0.02 }); for (const [pts, uv] of quads) R.poly(pts, uv, { tex, shade: 1 }, null); };
  const cpu = new Raster(W, H, 160);
  draw(cpu);
  const R = new Raster(W, H, 160), rec = new InteriorRecord();
  R.rec = rec; draw(R);
  assert.ok(rec.count >= 4, 'triangles recorded');
  const far = rec.list.some((c, i) => i % 4 < 3 && (Math.abs(c[0]) > 2000 || Math.abs(c[1]) > 2000));
  assert.ok(far, 'a corner far off the screen (the near plane\'s cut): the case the planes are for');
  const out = { iz: new Float32Array(W * H), texel: new Uint32Array(W * H) };
  for (let i = 0; i < rec.list.length; i += 4) shaderTri(rec.list[i], rec.list[i + 1], rec.list[i + 2], rec.list[i + 3], W, H, out);
  let px = 0, off = 0, cover = 0;
  for (let k = 0; k < W * H; k++) {
    const a = cpu.color[k] >>> 0, b = out.texel[k] >>> 0;
    if (a >>> 24) px++;
    if ((a >>> 24) !== (b >>> 24)) cover++;
    else if (a !== b) off++;
  }
  assert.ok(px > 20000, `the wall and floor fill much of the picture (${px} px)`);
  assert.ok(cover <= px * 0.0005, `the same pixels taken: ${cover} differ of ${px}`);
  assert.ok(off <= px * 0.0005, `tri()'s texel at all but a few pixels: ${off} of ${px} took another`);
});

test('a live back wall refilled in place keeps its atlas slot: sent again there, the atlas never starts over (a new object each redraw filled it in seconds)', () => {
  const P = new AtlasPlan(4096, 2048), wall = { w: 1536, h: 110, data: new Uint32Array(1536 * 110).fill(0xff102030) };
  const first = P.place(new Set([wall]));
  assert.equal(first.send.length, 1);
  const at = first.slots.get(wall);
  for (let i = 0; i < 200; i++) { wall.data.fill(0xff000000 | i); wall.rev = (wall.rev | 0) + 1; const r = P.place(new Set([wall])); assert.equal(r.send.length, 1); assert.deepEqual(r.slots.get(wall), at); }
  assert.equal(P.resets, 0, 'no fresh start');
  const again = P.place(new Set([wall]));
  assert.equal(again.send.length, 0, 'unchanged: nothing sent');
  // (the old way, a new object each redraw, for contrast: the atlas fills and starts over)
  const Q = new AtlasPlan(4096, 2048);
  for (let i = 0; i < 200; i++) Q.place(new Set([{ w: 1536, h: 110, data: new Uint32Array(1536 * 110) }]));
  assert.ok(Q.resets > 0);
  // a small texture refilled in place: known by its new picture
  const small = { w: 8, h: 8, data: new Uint32Array(64).fill(0xff0000ff) };
  P.place(new Set([small]));
  small.data.fill(0xff00ff00); small.rev = 1;
  assert.equal(P.place(new Set([small])).send.length, 1, 'hashed again, sent');
});

test('textures.js: the back wall\'s picture goes into the same texture object, its rev bumped', () => {
  assert.match(src('src/walk/textures.js'), /old\.data\.set\(fresh\.data\), old\.rev = \(old\.rev \| 0\) \+ 1, old/);
});
