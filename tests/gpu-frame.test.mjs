// GPU stage 5: the one GPU frame. What Node can check without a card: the frame's ping-pong and the order of its passes, the depth
// encoding both ways round, the layers (blend lists and opaque layers) laid in by depth exactly as drawing them in would have,
// the palette and dither the card's shader reads (the same tables as the processor's pass), the trips a frame makes counted on a
// stand-in card (none back), the capture path, the ways back to the processor, and nothing in it the size of the picture. The
// card itself against the processor is dev/gpu-parity.html's frame section (node tools/gpu-parity.mjs frame).
import test from 'node:test';
import assert from 'node:assert/strict';
import { GpuFrame, zGlsl, withZ, zModeFor, Z_PLACEHOLDER, UPLOAD_UNIT } from '../src/render/gpu/frame.js';
import { BlendList, FS, UNITS, quantTextures } from '../src/render/gpu/compose-gl.js';
import { gpuCompose } from '../src/render/gpu/compose-gl.js';
import { quantizePass, quantTables, PALETTES } from '../src/render/post.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { Raster, pack } from '../src/walk/raster.js';
import { FOCAL } from '../src/render/celestial.js';
import { WORLDS_FS } from '../src/flight/gpu-worlds-glsl.js';
import { GIANT_FS } from '../src/flight/gpu-giant-glsl.js';
import { HOLE_FS } from '../src/flight/gpu-hole-glsl.js';
import { OCEAN_FS } from '../src/flight/gpu-ocean-glsl.js';
import { RING_FS } from '../src/flight/gpu-rings-glsl.js';
import { MODELS_FS } from '../src/flight/gpu-models-glsl.js';

/** A stand-in for the card's context: every call recorded by name, the constants the frame reads, no card behind it. */
function standIn(extra = {}) {
  const calls = [], consts = { NO_ERROR: 0, RGBA8: 1, R32F: 7, DEPTH_COMPONENT32F: 2, COLOR_ATTACHMENT0: 10, COLOR_ATTACHMENT1: 11, NONE: 0, FRAMEBUFFER_COMPLETE: 5, FRAMEBUFFER: 3, READ_FRAMEBUFFER: 4, DRAW_FRAMEBUFFER: 6, TEXTURE0: 100, ...extra };
  const gl = new Proxy(consts, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'checkFramebufferStatus') return () => 5;
      if (k === 'getError') return () => 0;
      if (k === 'isContextLost') return () => !!t.lost;
      return (...a) => { calls.push([String(k), a]); return {}; };
    },
  });
  return { gl, calls, names: () => calls.map((c) => c[0]), consts };
}
/** pack() is signed (a high alpha); a Uint32Array's words are not. */
const U = (c) => pack(c) >>> 0;
/** Two rasters' colors the same but for a level here and there (the list holds float32 where the processor's sums are float64): at most 1 off, in under 2% of the pixels. */
const near = (A, B) => {
  let off = 0;
  for (let k = 0; k < A.color.length; k++) {
    const a = A.color[k], b = B.color[k];
    if (a === b) continue;
    off++;
    for (const sh of [0, 8, 16, 24]) if (Math.abs(((a >>> sh) & 255) - ((b >>> sh) & 255)) > 1) return false;
  }
  return off <= A.color.length * 0.02;
};
const raster = (w, h) => new Raster(w, h, FOCAL * (w / 320));
const frameOn = (w = 320, h = 180, mode = 'bytes') => { const s = standIn(); const F = new GpuFrame(s.gl, mode); F.size(w, h); s.calls.length = 0; return { F, ...s }; };

test('the frame passes ping-pong: each pass reads the newest slot and writes the other, then the written one is the newest', () => {
  const { F, calls } = frameOn();
  const a = F.read(), b = F.write();
  assert.notEqual(a, b);
  // a chain of three passes (the worlds', the rings', the models'): each reads what the one before wrote
  const seen = [];
  for (let i = 0; i < 3; i++) { seen.push([F.read(), F.write()]); F.begin([0, 0, 319, 179], { c: 0, z: 1 }); F.commit(); }
  assert.equal(seen[0][0], a); assert.equal(seen[1][0], b); assert.equal(seen[2][0], a, 'the third reads what the second wrote');
  for (let i = 1; i < 3; i++) assert.equal(seen[i][0], seen[i - 1][1], 'a pass reads the slot the one before wrote');
  assert.equal(F.counts.passes, 3);
  assert.equal(F.where, 'gpu', 'the card holds the newest after a pass');
  // and each pass carried the whole picture along (deferred), not only its box
  F.deferred = true;
  calls.length = 0;
  F.begin([10, 10, 20, 20], null); F.commit();
  const blits = calls.filter(([n]) => n === 'blitFramebuffer');
  assert.equal(blits.length, 2, 'the colors and the depths');
  for (const [, args] of blits) assert.deepEqual(args.slice(0, 4), [0, 0, 320, 180], 'the whole frame');
});
test('a pass over a box only carries that box (the passes\' own use, nothing deferred)', () => {
  const { F, calls } = frameOn();
  F.begin([5, 6, 15, 16], null); F.commit();
  const b = calls.filter(([n]) => n === 'blitFramebuffer').map(([, a]) => a.slice(0, 4));
  assert.deepEqual(b[0], [5, 6, 16, 17]);
});
test('the raster goes up once for a chain of passes, and not at all where the card already holds the newest', () => {
  const { F } = frameOn();
  const R = raster(320, 180);
  assert.equal(F.upload(R), true);
  F.begin([0, 0, 319, 179], null, R); F.commit(); // (begin's own upload finds the card holding the newest)
  F.begin([0, 0, 319, 179], null, R); F.commit();
  assert.equal(F.counts.uploads, 1);
  F.where = 'cpu'; // the processor drew
  F.begin([0, 0, 319, 179], null, R); F.commit();
  assert.equal(F.counts.uploads, 2);
});

test('depth encoding: bytes hold the float32 exactly (round trip), float holds the float itself; one snippet each', () => {
  // the bytes as the card's texture holds them are the raster's own float32 bytes (the frame uploads Float32Array's buffer as RGBA8)
  const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer), by = new Uint8Array(f32.buffer);
  const encode = (z) => { f32[0] = z; return [u32[0] & 255, (u32[0] >>> 8) & 255, (u32[0] >>> 16) & 255, u32[0] >>> 24]; };
  const decode = (b) => { u32[0] = (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0; return f32[0]; };
  for (const z of [0, 1e-9, 1 / 40000, 0.25, 1, 2.5, 1 / 0.4, 3.4e38, 1.17549435e-38, 5e-324 * 0 + 0.123456789]) {
    f32[0] = z;
    const want = f32[0], b = encode(z);
    assert.deepEqual(b, [...by], `${z}: the same four bytes the raster holds`);
    assert.equal(decode(b), want, `${z}: bit for bit`);
  }
  // (the snippets say the same: the shader's unpack and pack are those operations, in that byte order)
  const B = zGlsl('bytes'), Fl = zGlsl('float');
  assert.ok(B.includes('uintBitsToFloat(b.x | (b.y << 8u) | (b.z << 16u) | (b.w << 24u))'));
  assert.ok(B.includes('floatBitsToUint(z)') && B.includes('u & 255u') && B.includes('(u >> 8u) & 255u') && B.includes('(u >> 16u) & 255u') && B.includes('u >> 24u'));
  assert.ok(Fl.includes('return t.r;') && Fl.includes('vec4(z, 0.0, 0.0, 1.0)'));
  for (const mode of ['bytes', 'float']) assert.ok(zGlsl(mode).includes('float zDecode(vec4 t)') && zGlsl(mode).includes('vec4 zEncode(float z)'));
  assert.equal(withZ(`a ${Z_PLACEHOLDER} b`, 'float'), `a ${Fl} b`);
});
test('depth encoding: one for every pass: each of the six shaders and the frame\'s own take the snippet, none carries its own packing', () => {
  for (const [name, src] of [['worlds', WORLDS_FS], ['giant', GIANT_FS], ['hole', HOLE_FS], ['ocean', OCEAN_FS], ['rings', RING_FS], ['models', MODELS_FS], ...Object.entries(FS)]) {
    assert.ok(src.includes(Z_PLACEHOLDER), `${name} has a place for the snippet`);
    const text = withZ(src, 'float');
    assert.ok(/zDecode\(|zEncode\(/.test(text), `${name} reads or writes depth through it`);
    // (outside the snippet itself, no pass unpacks bytes of its own)
    const rest = src.split(Z_PLACEHOLDER).join('');
    assert.ok(!/uintBitsToFloat/.test(rest), `${name}: no unpacking of its own`);
    assert.ok(!/floatBitsToUint/.test(rest), `${name}: no packing of its own`);
  }
});
test('the depth mode: float where the card renders to float textures, bytes where it does not or the address asks', () => {
  const ext = (has) => ({ getExtension: (n) => (has && n === 'EXT_color_buffer_float' ? {} : null) });
  assert.equal(zModeFor(ext(true), ''), 'float');
  assert.equal(zModeFor(ext(false), ''), 'bytes');
  assert.equal(zModeFor(ext(true), '?gpuz=bytes'), 'bytes');
  assert.equal(zModeFor(ext(true), '?other=1'), 'float');
  // and the frame's depth texture follows it (R32F or RGBA8)
  const s = standIn();
  new GpuFrame(s.gl, 'float').size(8, 8);
  assert.ok(s.calls.some(([n, a]) => n === 'texStorage2D' && a[1] === 1 && a[2] === s.consts.R32F), 'a float depth texture');
  const s2 = standIn();
  new GpuFrame(s2.gl, 'bytes').size(8, 8);
  assert.ok(!s2.calls.some(([n, a]) => n === 'texStorage2D' && a[2] === s2.consts.R32F), 'no float texture in bytes mode');
});

test('a blend list replayed is what the drawers would have made: the same depth tests, adds and lerps, in the order recorded', () => {
  const W = 40, H = 30, mk = () => { const R = raster(W, H); R.color.fill(pack([30, 60, 90])); R.depth.fill(0.1); return R; };
  const A = mk(), B = mk(), L = new BlendList();
  // a nearer thing in the way over part of the picture
  for (const R of [A, B]) for (let y = 10; y < 20; y++) for (let x = 5; x < 15; x++) R.depth[y * W + x] = 0.9;
  const ops = [];
  for (let i = 0; i < 400; i++) { const x = (i * 7) % W, y = (i * 13) % H, iz = 0.05 + ((i * 29) % 100) / 100; ops.push({ x, y, iz: Math.fround(iz), add: i % 3 !== 0, c: [200 - (i % 50), 120 + (i % 40), 255 - (i % 90)], w: 0.2 + (i % 7) / 10 }); }
  // the processor's own writes
  for (const o of ops) {
    const k = o.y * W + o.x;
    if (A.depth[k] > o.iz) continue;
    const p = A.color[k];
    if (o.add) A.color[k] = pack([(p & 255) + o.c[0] * o.w, ((p >>> 8) & 255) + o.c[1] * o.w, ((p >>> 16) & 255) + o.c[2] * o.w]);
    else { const a = Math.min(1, o.w); A.color[k] = pack([(p & 255) + (o.c[0] - (p & 255)) * a, ((p >>> 8) & 255) + (o.c[1] - ((p >>> 8) & 255)) * a, ((p >>> 16) & 255) + (o.c[2] - ((p >>> 16) & 255)) * a]); }
  }
  for (const o of ops) { if (o.add) L.add(o.x, o.y, o.iz, o.c, o.w); else L.lerp(o.x, o.y, o.iz, o.c, Math.min(1, o.w)); }
  L.replay(B);
  assert.ok(near(B, A) , 'the same pixels (a float32 weight can tip one level)');
  assert.ok(L.runs.length === 1 && L.runs[0].to === ops.length && !L.empty, 'one run of points, in the order recorded');
  L.clear(); assert.ok(L.empty && L.runs.length === 0);
});
test('a blend list\'s discs: the radial falloff, the depth test and the truncation of each add, as plumes() makes them', () => {
  const W = 64, H = 48, A = raster(W, H), B = raster(W, H);
  for (const R of [A, B]) { R.color.fill(pack([10, 20, 40])); R.depth.fill(0); for (let y = 0; y < H; y++) for (let x = 40; x < W; x++) R.depth[y * W + x] = 2; }
  const discs = [[20.3, 22.1, 9, Math.fround(0.5), 0.6, [60, 100, 255]], [30, 24, 14.7, Math.fround(0.8), 0.3, [225, 238, 255]], [45, 10, 6, 1, 0.9, [190, 215, 255]]];
  const L = new BlendList();
  for (const [sx, sy, rr, iz, amp, c] of discs) {
    const x0 = Math.max(0, Math.floor(sx - rr)), x1 = Math.min(W - 1, Math.ceil(sx + rr)), y0 = Math.max(0, Math.floor(sy - rr)), y1 = Math.min(H - 1, Math.ceil(sy + rr));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const q = ((x + 0.5 - sx) ** 2 + (y + 0.5 - sy) ** 2) / (rr * rr);
      if (q > 1) continue;
      const k = y * W + x;
      if (A.depth[k] > iz) continue;
      const w = amp * (1 - q), p = A.color[k];
      A.color[k] = pack([(p & 255) + c[0] * w, ((p >>> 8) & 255) + c[1] * w, ((p >>> 16) & 255) + c[2] * w]);
    }
    L.disc(sx, sy, rr, iz, amp, c);
  }
  L.replay(B);
  assert.ok(near(B, A), 'the same pixels (a float32 weight can tip one level)');
  assert.ok([...B.color].some((c) => c !== U([10, 20, 40])), 'something was drawn');
  // (the far disc's pixels behind the nearer thing at x >= 40 are untouched: its own depth is under 2)
  assert.equal(B.color[30 * W + 50], U([10, 20, 40]));
});
test('an add is whole levels: many faint adds (a plume\'s dozens a pixel) sum as the processor\'s bytes do, not as the fractions', () => {
  const R = raster(4, 4), P = raster(4, 4), L = new BlendList();
  R.color.fill(pack([0, 0, 0])); P.color.fill(pack([0, 0, 0]));
  for (let i = 0; i < 60; i++) {
    const c = [90, 110, 240], w = 0.04 + (i % 5) * 0.005, p = P.color[5];
    P.color[5] = pack([(p & 255) + c[0] * w, ((p >>> 8) & 255) + c[1] * w, ((p >>> 16) & 255) + c[2] * w]);
    L.add(1, 1, 0.5, c, w);
  }
  L.replay(R);
  assert.equal(R.color[5], P.color[5]);
  const exact = 60 * 90 * 0.06; // (the sum without the truncation would be higher: this is the point)
  assert.ok((P.color[5] & 255) < exact, 'the processor\'s sum is under the fractions\' sum');
});
test('the opaque layer laid in by depth is what drawing into the frame would have left: a z-buffer does not care about order', () => {
  const W = 96, H = 54, mk = () => { const R = raster(W, H); R.color.fill(pack([5, 8, 20])); R.depth.fill(0); R.beginBasisAgain = null; return R; };
  const view = { at: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] };
  const look = (R) => R.look(view.at, view.f, view.r, view.u);
  const polys = [
    { pts: [[4, -1.2, -0.7], [4, 1.2, -0.7], [4, 0, 0.9]], c: [200, 40, 30] },
    { pts: [[3, -0.3, -0.9], [3, 1.5, -0.2], [3, 0.5, 0.8]], c: [40, 200, 90] },
    { pts: [[5, -2, -1], [5, 2, -1], [5, 2, 1], [5, -2, 1]], c: [60, 90, 220] },
    { pts: [[2, 0.1, -0.4], [2, 0.6, -0.4], [2, 0.6, 0.1], [2, 0.1, 0.1]], c: [230, 230, 60] },
  ];
  const direct = mk(), mainR = mk(), layer = raster(W, H);
  look(direct); look(mainR); look(layer);
  for (const p of polys) direct.poly(p.pts, null, { color: pack(p.c) });
  for (const [i, p] of polys.entries()) (i % 2 ? layer : mainR).poly(p.pts, null, { color: pack(p.c) });
  // lay the layer in as the card's shader does, per pixel: the layer wins where it is nearer (no depth in it and a color: added)
  for (let k = 0; k < W * H; k++) {
    const c = layer.color[k], z = layer.depth[k];
    if (c === 0 && z === 0) continue;
    if (z > 0) { if (z > mainR.depth[k]) { mainR.color[k] = c; mainR.depth[k] = z; } }
  }
  assert.deepEqual([...mainR.color], [...direct.color]);
  assert.deepEqual([...mainR.depth], [...direct.depth]);
  assert.ok(direct.color.some((c) => c === U([200, 40, 30])), 'the far one shows');
});
test('GraphicsRenderer.mergeLayers: the opaque layer by depth and the blend list in order, onto the raster the processor holds', () => {
  const r = new GraphicsRenderer(), W = 32, H = 20, R = raster(W, H), op = raster(W, H), bl = new BlendList();
  R.color.fill(pack([20, 20, 20])); R.depth.fill(0.2);
  op.color[3 * W + 3] = U([250, 0, 0]); op.depth[3 * W + 3] = 0.5; // nearer: wins
  op.color[4 * W + 4] = U([0, 250, 0]); op.depth[4 * W + 4] = 0.1; // farther: loses
  op.color[5 * W + 5] = U([30, 30, 30]); // a glow with no depth: added
  bl.add(6, 6, 0.3, [100, 100, 100], 1); bl.add(7, 7, 0.1, [100, 100, 100], 1); // (the second behind what's there)
  r.lay = { R, op, bl, dirty: true };
  r.mergeLayers();
  assert.equal(R.color[3 * W + 3], U([250, 0, 0])); assert.equal(R.depth[3 * W + 3], 0.5);
  assert.equal(R.color[4 * W + 4], U([20, 20, 20]));
  assert.equal(R.color[5 * W + 5], U([50, 50, 50]));
  assert.equal(R.color[6 * W + 6], U([120, 120, 120]));
  assert.equal(R.color[7 * W + 7], U([20, 20, 20]));
  assert.ok(bl.empty && !r.lay.dirty && op.color.every((c) => c === 0), 'both emptied');
});

test('post effects: the palette and dither the card reads are the processor\'s tables, and its arithmetic on them gives the processor\'s picture, byte for byte', () => {
  const w = 64, h = 48, src = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { const hs = (Math.imul(i, 2654435761) >>> 8); src[i * 4] = (i * 5) & 255; src[i * 4 + 1] = hs & 255; src[i * 4 + 2] = (hs >> 8) & 255; src[i * 4 + 3] = 255; }
  for (const palette of Object.keys(PALETTES)) for (const dither of [0, 2, 4]) {
    const want = new Uint8ClampedArray(src); quantizePass(want, w, h, { palette, dither }, {});
    const X = quantTextures({ palette, dither });
    assert.ok(X, palette);
    // the shader's main(), on the textures' bytes (FS.quant in compose-gl.js)
    const tab = (v, q, ch) => X.A[(q * 256 + v) * 4 + ch];
    const got = new Uint8ClampedArray(src);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, v = [src[i], src[i + 1], src[i + 2]], q = ((y & X.mask) << X.shift) + (x & X.mask);
      let c;
      if (X.kind === 0) c = [tab(v[0], q, 0), tab(v[1], q, 1), tab(v[2], q, 2)];
      else if (X.kind === 1) { const l = (v[0] * 77 + v[1] * 150 + v[2] * 29) >> 8, n = tab(l, q, 0); c = [X.C4[n * 4], X.C4[n * 4 + 1], X.C4[n * 4 + 2]]; }
      else { const n = X.T4[(((tab(v[0], q, 0) << 10) | (tab(v[1], q, 0) << 5) | tab(v[2], q, 0))) * 4]; c = [X.C4[n * 4], X.C4[n * 4 + 1], X.C4[n * 4 + 2]]; }
      got[i] = c[0]; got[i + 1] = c[1]; got[i + 2] = c[2];
    }
    assert.deepEqual([...got], [...want], `${palette} dither ${dither}`);
  }
});
test('post effects: the dither matrices are Bayer\'s 2x2 and 4x4 in the tables the card reads (cell thresholds), the luma weights the processor\'s', () => {
  // a cell's threshold: ((order + 0.5) / cells - 0.5) * 0.8 of a step: the cube's table row for a mid value moves by it
  const levels = 4, step = 255 / (levels - 1), T2 = quantTables({ palette: 'c64', dither: 2 }, {}), T4 = quantTables({ palette: 'c64', dither: 4 }, {});
  assert.deepEqual([T2.m, T2.mask, T2.shift, T4.m, T4.mask, T4.shift], [4, 1, 1, 16, 3, 2]);
  const BAYER2 = [0, 2, 3, 1], BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (const [T, B] of [[T2, BAYER2], [T4, BAYER4]]) for (let q = 0; q < B.length; q++) for (const v of [10, 60, 100, 128, 170, 200, 250]) {
    const th = ((B[q] + 0.5) / B.length - 0.5) * 0.8, l = Math.max(0, Math.min(levels - 1, Math.round((v + th * step) / step)));
    assert.equal(T.L[0][q * 256 + v], Math.round(l * step), `cell ${q}, value ${v}`);
  }
  assert.ok(FS.quant.includes('(v.r * 77 + v.g * 150 + v.b * 29) >> 8'), 'the luma of post.js lumaAt');
  assert.ok(FS.quant.includes('((P.y & uQ.y) << uQ.z) + (P.x & uQ.y)'), 'the cell by the pixel\'s own place');
  assert.deepEqual(Object.keys(PALETTES).sort(), ['amber', 'c16', 'c256', 'c64', 'gray', 'green', 'light']);
});

test('zero readbacks in a frame on a stand-in card: the passes, the layers, the overlays and the palette are all on the card; only the processor\'s own need brings it back, once', () => {
  const { F, calls, names } = frameOn();
  const R = raster(320, 180);
  F.resetCounts(); F.deferred = true; F.where = 'cpu';
  F.upload(R); // (the sky up once)
  for (let i = 0; i < 6; i++) { F.begin([0, 0, 319, 179], { c: 0, z: 1 }, R); F.commit(); } // (worlds, a giant, its rings, the hole, the models, the layers: six passes)
  assert.equal(F.counts.readbacks, 0);
  assert.ok(!names().includes('readPixels'), 'no readPixels call at all');
  assert.equal(F.counts.uploads, 1, 'the raster up once for the chain');
  // the processor needs the frame (a ground, a shadow): one trip, two reads (colors, depths)
  assert.equal(F.needCpu(R), true);
  assert.equal(F.counts.readbacks, 1);
  assert.equal(names().filter((n) => n === 'readPixels').length, 2);
  assert.equal(F.where, 'cpu');
  // and asking again with the processor holding it costs nothing
  assert.equal(F.needCpu(R), true);
  assert.equal(F.counts.readbacks, 1);
});
test('the capture path: a readback only when asked, counted apart from the frame\'s own', () => {
  const { F, names } = frameOn(64, 32);
  F.resetCounts(); F.deferred = true; F.begin([0, 0, 63, 31], null); F.commit();
  const px = F.capture();
  assert.equal(px.length, 64 * 32 * 4);
  assert.deepEqual([F.counts.captures, F.counts.readbacks], [1, 0]);
  assert.equal(names().filter((n) => n === 'readPixels').length, 1, 'the colors only');
  // (the raster back as a capture: counted as one too, and the frame's own count stays 0)
  const R = raster(64, 32);
  F.where = 'gpu';
  assert.equal(F.toCpu(R, null, true), true);
  assert.deepEqual([F.counts.captures, F.counts.readbacks], [2, 0]);
  // a lost card has nothing to capture
  const lostS = standIn({ lost: true }); const G = new GpuFrame(lostS.gl, 'bytes'); G.size(8, 8);
  assert.equal(G.capture(), null);
});

test('the ways back: a failed pass hands the raster back to the processor (a chain: the frame comes back; a lost card: the frame is drawn again)', () => {
  const R = raster(32, 18);
  // not deferred (a pass of its own): the raster is the processor's again, untouched
  const a = frameOn(32, 18);
  a.F.where = 'gpu';
  assert.equal(a.F.recover(R), true);
  assert.equal(a.F.where, 'cpu');
  assert.ok(!a.names().includes('readPixels'));
  // in a chain: what the card holds comes back (the passes before the failed one are not lost)
  const b = frameOn(32, 18);
  b.F.deferred = true; b.F.where = 'gpu';
  assert.equal(b.F.recover(R), true);
  assert.equal(b.F.counts.readbacks, 1);
  // the card lost: nothing comes back, the frame is poisoned, render() draws it again
  const c = frameOn(32, 18);
  c.F.deferred = true; c.F.where = 'gpu'; c.consts.lost = true;
  assert.equal(c.F.recover(R), false);
  assert.equal(c.F.poisoned, true);
  assert.equal(c.F.needCpu(R), false);
});
test('without a card the GPU frame is not chosen: the composing passes are none, and a frame asked for draws on the processor as ever', () => {
  assert.equal(gpuCompose(), null);
  const r = new GraphicsRenderer();
  assert.equal(r.frameFor({ post: { gpu: true, frame: true } }), null);
  assert.equal(r.frameFor({ post: { gpu: false, frame: true } }), null);
  assert.equal(r.frameFor({ post: { gpu: true } }), null);
  assert.equal(r.frameFor({}), null);
  // and the hooks do nothing without a frame: cpuSync, layers, flush
  assert.doesNotThrow(() => { r.cpuSync('x'); r.flushLayers(); r.mergeLayers(); });
  assert.equal(r.inOpaque(() => 7), 7);
  assert.equal(r.inBlend(() => 8), 8);
  assert.equal(r.BL, null);
});

test('resolution independence: the frame is as big as the raster, no pass or layer has a picture size in it', () => {
  for (const [w, h] of [[320, 180], [640, 360], [1920, 1080], [641, 359]]) {
    const s = standIn();
    const F = new GpuFrame(s.gl, 'float');
    F.size(w, h);
    const st = s.calls.filter(([n]) => n === 'texStorage2D').map(([, a]) => [a[3], a[4]]);
    assert.ok(st.length >= 4 && st.every(([a, b]) => a === w && b === h), `${w}x${h}: every texture is the picture's size`);
    assert.ok(s.calls.some(([n, a]) => n === 'renderbufferStorage' && a[2] === w && a[3] === h));
    assert.equal(F.buf.c.length, w * h * 4);
    F.begin([0, 0, w - 1, h - 1], null);
    assert.ok(s.calls.some(([n, a]) => n === 'viewport' && a[2] === w && a[3] === h), 'the viewport is the picture');
  }
  // the shaders take the size from the texture or a uniform
  for (const [name, src] of Object.entries(FS)) assert.ok(!/\b(320|180|319|179)\b/.test(src), `${name} has no 320 x 180 in it`);
  assert.ok(FS.shift.includes('textureSize(uBase, 0)') && FS.overlay.includes('textureSize(uBase, 0)'));
  // a blend list replays on a 1080p raster (its own width), and the dither's cell follows the pixel, not a picture size
  const R = raster(1920, 1080), L = new BlendList();
  R.depth.fill(0.1); L.add(1919, 1079, 0.5, [100, 100, 100], 1); L.add(1920, 5, 0.5, [100, 100, 100], 1); // (the second off the picture: dropped)
  L.replay(R);
  assert.equal(R.color[1079 * 1920 + 1919], U([100, 100, 100]));
  assert.equal(UNITS.c, 0);
  assert.equal(UPLOAD_UNIT, 31);
  // the processor's pass is the same at any size: a pixel's cell is its own place
  const big = new Uint8ClampedArray(7 * 5 * 4).fill(130), one = quantizePass(big, 7, 5, { palette: 'c64', dither: 4 }, {});
  assert.ok(one >= 0);
});
