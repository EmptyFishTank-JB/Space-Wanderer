// Compressed textures, our own (docs/engine/memory.md): BC7 blocks (src/render/gpu/bc7.js: the encoder's modes 6, 1 and 3; the decoder's 1, 3, 4, 5, 6), the KTX2
// container (src/render/gpu/ktx2.js: written and read back the same, a Basis Universal file refused with its reason), the upload queue's compressed jobs
// (whole rows of blocks a chunk), and, where Playwright is installed, the encoder's blocks and the decoder checked against a card's own BPTC decoder
// (SwiftShader's): every two-subset partition and the one-subset modes, texel for texel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeBC7, decodeBC7, decodeBlock, encodeBlock, encodeBlockMode, psnr, P2, A2 } from '../src/render/gpu/bc7.js';
import { parseKtx2, writeKtx2, uploadKtx2, VK, FORMATS, levelBytes } from '../src/render/gpu/ktx2.js';
import { UploadQueue } from '../src/render/gpu/upload-queue.js';

/** A test picture: smooth gradients, flat areas and hard pixel-art edges between three and four colors. */
function picture(w, h) {
  const d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4, cell = ((x >> 3) + (y >> 3)) % 4;
    const c = cell === 0 ? [x * 4, y * 4, 128] : cell === 1 ? [200, 40, 40] : cell === 2 ? ((x ^ y) & 2 ? [20, 200, 90] : [240, 230, 20]) : [[60, 20, 90], [250, 250, 250], [10, 120, 200], [200, 120, 10]][(x & 1) + 2 * (y & 1)]; // (a four-color dither)
    d.set([c[0] & 255, c[1] & 255, c[2] & 255, 255], o);
  }
  return d;
}

test('BC7: a quarter of the bytes; a flat block exact; the pixel art close (PSNR), the two-subset modes taken where one line misses', () => {
  const w = 64, h = 40, src = picture(w, h), b = encodeBC7(src, w, h);
  assert.equal(b.length, (w / 4) * (h / 4) * 16, 'a quarter of RGBA8');
  const out = decodeBC7(b, w, h), q = psnr(src, out);
  assert.equal(decodeBC7.unsupported, 0);
  assert.ok(q.db > 30, `PSNR ${q.db}`);
  assert.ok(encodeBC7.stats.split > 0, 'some blocks in modes 1 or 3');
  const flat = new Uint8Array(16 * 4); for (let i = 0; i < 16; i++) flat.set([123, 45, 210, 255], i * 4);
  const fb = encodeBC7(flat, 4, 4), fo = decodeBC7(fb, 4, 4);
  assert.deepEqual([...fo.subarray(0, 4)], [123, 45, 210, 255], 'one color, exact');
  const odd = encodeBC7(picture(10, 7), 10, 7); // (edge blocks padded)
  assert.equal(odd.length, 3 * 2 * 16); assert.equal(decodeBC7(odd, 10, 7).length, 10 * 7 * 4);
});

test('BC7: the two-subset tables are the format\'s (64 partitions; the second subset\'s anchor is in it); every mode-1 and mode-3 block decodes to near its texels', () => {
  assert.equal(P2.length, 64); assert.equal(A2.length, 64);
  for (let p = 0; p < 64; p++) { assert.equal((P2[p] >> A2[p]) & 1, 1, `partition ${p}: anchor ${A2[p]} in subset 1`); assert.equal(P2[p] & 1, 0, `partition ${p}: texel 0 in subset 0`); }
  const px = new Int32Array(64), b = new Uint8Array(16), d = new Uint8Array(64);
  for (let p = 0; p < 64; p++) for (const mode of [1, 3]) {
    for (let i = 0; i < 16; i++) { const s = (P2[p] >> i) & 1; px.set(s ? [30 + i * 5, 200, 40] : [220, 20 + i * 9, 160], i * 4); px[i * 4 + 3] = 255; }
    encodeBlockMode(px, mode, p, b, 0);
    assert.ok(decodeBlock(b, 0, d, 0));
    let m = 0; for (let i = 0; i < 64; i++) m = Math.max(m, Math.abs(d[i] - px[i]));
    assert.ok(m <= 24, `mode ${mode} partition ${p}: off by ${m}`);
  }
});

test('KTX2: written and read back the same (levels, sizes, key/values); levels placed smallest first and aligned; Basis files refused with the reason', () => {
  const w = 20, h = 12, lv = [encodeBC7(picture(w, h), w, h), encodeBC7(picture(10, 6), 10, 6), encodeBC7(picture(5, 3), 5, 3)];
  const file = writeKtx2({ vkFormat: VK.BC7, w, h, levels: lv, kv: { KTXwriter: 'test', look: 'nearest' } });
  const k = parseKtx2(file);
  assert.deepEqual([k.vkFormat, k.w, k.h, k.levels.length, k.basis, k.format.name], [VK.BC7, w, h, 3, false, 'BC7_UNORM']);
  assert.equal(k.kv.look, 'nearest');
  for (let l = 0; l < 3; l++) { assert.deepEqual([...k.levels[l].data], [...lv[l]], `level ${l}`); assert.equal(k.levels[l].data.byteOffset % 16, 0); assert.equal(k.levels[l].data.length, levelBytes(FORMATS[VK.BC7], k.levels[l].w, k.levels[l].h)); }
  assert.ok(k.levels[2].data.byteOffset < k.levels[0].data.byteOffset, 'the smallest level first in the file');
  assert.throws(() => parseKtx2(new Uint8Array(80)), /not a KTX2/);
  const basis = file.slice(); new DataView(basis.buffer).setUint32(44, 1, true); // (BasisLZ supercompression)
  const kb = parseKtx2(basis);
  assert.equal(kb.basis, true);
  assert.throws(() => uploadKtx2({}, kb), /Basis Universal/);
});

test('KTX2 upload: storage for every level, NEAREST filtering, the blocks sent through the queue a row of blocks at a time; a card without BPTC gets the decoded texels', () => {
  const calls = [], C = { TEXTURE_2D: 0x0de1, TEXTURE_MIN_FILTER: 0x2801, TEXTURE_MAG_FILTER: 0x2800, NEAREST: 0x2600, NEAREST_MIPMAP_NEAREST: 0x2700, TEXTURE_WRAP_S: 0x2802, TEXTURE_WRAP_T: 0x2803, CLAMP_TO_EDGE: 0x812f, RGBA: 0x1908, UNSIGNED_BYTE: 0x1401 };
  const mk = (exts) => ({ ...C, getExtension: (n) => (exts.includes(n) ? {} : null), createTexture: () => ({}), bindTexture: () => {}, texParameteri: (t, k, v) => calls.push(['param', k, v]), texStorage2D: (...a) => calls.push(['storage', ...a.slice(1)]), compressedTexSubImage2D: (t, l, x, y, w, h, f, d) => calls.push(['ctex', l, y, h, d.length]), texSubImage2D: (t, l, x, y, w, h, f, ty, d) => calls.push(['tex', l, y, h, d.length]), pixelStorei: () => {} });
  const w = 16, h = 16, lv = [encodeBC7(picture(w, h), w, h), encodeBC7(picture(8, 8), 8, 8)], k = parseKtx2(writeKtx2({ vkFormat: VK.BC7, w, h, levels: lv }));
  const gl = mk(['EXT_texture_compression_bptc']), q = new UploadQueue({ budgetBytes: 64, chunkBytes: 64, budgetMs: 1e9 });
  const r = uploadKtx2(gl, k, { queue: q, key: 'k' });
  assert.deepEqual(calls.find((c) => c[0] === 'storage'), ['storage', 2, FORMATS[VK.BC7].gl, 16, 16]);
  assert.ok(calls.some((c) => c[0] === 'param' && c[1] === C.TEXTURE_MAG_FILTER && c[2] === C.NEAREST), 'nearest: the pixel look');
  assert.equal(r.bytes, 256 + 64); assert.equal(r.decoded, false);
  q.pump({ frame: 1 });
  const first = calls.filter((c) => c[0] === 'ctex');
  assert.deepEqual(first[0], ['ctex', 0, 0, 4, 64], 'a row of blocks (4 texels high, 64 bytes) within the frame\'s 64 bytes');
  for (let f = 2; q.pending && f < 100; f++) q.pump({ frame: f });
  const sent = calls.filter((c) => c[0] === 'ctex');
  assert.equal(sent.reduce((a, c) => a + c[4], 0), 256 + 64, 'every block once'); assert.deepEqual(sent.filter((c) => c[1] === 0).map((c) => c[2]), [0, 4, 8, 12]);
  calls.length = 0;
  const r2 = uploadKtx2(mk([]), k);
  assert.equal(r2.decoded, true); assert.equal(r2.bytes, 16 * 16 * 4 + 8 * 8 * 4, 'RGBA8: four times the memory');
  const t = calls.find((c) => c[0] === 'tex'); assert.equal(t[4], 16 * 16 * 4);
});

test('BC7 on a card: the encoder\'s blocks and the decoder match the card\'s own BPTC decoder texel for texel (SwiftShader; every partition, modes 1, 3, 4, 5, 6)', async (t) => {
  let chromium;
  try { ({ chromium } = await import(process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs')); } catch { t.skip('no Playwright'); return; }
  // the blocks: every partition in modes 1 and 3, encoded blocks of a picture (mode 6 and splits), and random mode 4 and 5 blocks
  const blocks = [], px = new Int32Array(64), b = new Uint8Array(16);
  let seed = 7; const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8) & 255;
  for (let p = 0; p < 64; p++) for (const mode of [1, 3]) { for (let i = 0; i < 64; i++) px[i] = (i & 3) === 3 ? 255 : rnd(); encodeBlockMode(px, mode, p, b, 0); blocks.push(...b); }
  for (let i = 0; i < 64; i++) { for (let j = 0; j < 64; j++) px[j] = (j & 3) === 3 ? (i < 32 ? 255 : rnd()) : rnd(); encodeBlock(px, b, 0); blocks.push(...b); }
  for (const mode of [4, 5]) for (let i = 0; i < 32; i++) { for (let j = 0; j < 16; j++) b[j] = rnd(); b[0] = (b[0] & ~((1 << (mode + 1)) - 1)) | (1 << mode); blocks.push(...b); }
  const n = blocks.length / 16, bw = 16, bh = Math.ceil(n / bw);
  while (blocks.length < bw * bh * 16) blocks.push(...encodeBC7(new Uint8Array(64).fill(255), 4, 4));
  const W = bw * 4, H = bh * 4, mine = decodeBC7(new Uint8Array(blocks), W, H);
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage();
    const res = await page.evaluate(([blocks, W, H]) => {
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const gl = c.getContext('webgl2'), ext = gl.getExtension('EXT_texture_compression_bptc');
      if (!ext) return { skip: 'no BPTC' };
      const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, ext.COMPRESSED_RGBA_BPTC_UNORM_EXT, W, H);
      gl.compressedTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, ext.COMPRESSED_RGBA_BPTC_UNORM_EXT, new Uint8Array(blocks));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      const sh = (ty, s) => { const x = gl.createShader(ty); gl.shaderSource(x, s); gl.compileShader(x); return x; };
      const p = gl.createProgram();
      gl.attachShader(p, sh(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 v=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(v*2.0-1.0,0,1);}'));
      gl.attachShader(p, sh(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;uniform sampler2D t;out vec4 o;void main(){o=texelFetch(t,ivec2(gl_FragCoord.xy),0);}'));
      gl.linkProgram(p); gl.useProgram(p);
      const rt = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, rt); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, W, H);
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, rt, 0);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.viewport(0, 0, W, H); gl.drawArrays(gl.TRIANGLES, 0, 3);
      const out = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, out); // (a test's own read: rows bottom up as GL keeps them, which is the texture's top-down order here: row 0 is texture row 0)
      return { px: Array.from(out), err: gl.getError() };
    }, [blocks, W, H]);
    if (res.skip) { t.skip(res.skip); return; }
    assert.equal(res.err, 0);
    let bad = 0, first = null;
    for (let i = 0; i < mine.length; i++) if (mine[i] !== res.px[i]) { bad++; if (!first) { const tx = (i >> 2) % W, ty = Math.floor((i >> 2) / W); first = `texel ${tx},${ty} (block ${Math.floor(ty / 4) * bw + Math.floor(tx / 4)}) channel ${i & 3}: ours ${mine[i]}, the card's ${res.px[i]}`; } }
    assert.equal(bad, 0, first);
  } finally { await browser.close(); }
});

test('.glb textures: a KTX2 image (KHR_texture_basisu\'s source or image/ktx2) read as far as its header, a PNG by its bytes, the material pointing at its texture', async () => {
  const { parseGltf } = await import('../src/models/glb/gltf.js');
  const k = writeKtx2({ vkFormat: VK.BC7, w: 8, h: 8, levels: [encodeBC7(picture(8, 8), 8, 8)] }), png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
  const bin = new Uint8Array(k.length + 8); bin.set(k, 0); bin.set(png, k.length);
  const json = { asset: { version: '2.0' }, buffers: [{ byteLength: bin.length }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: k.length }, { buffer: 0, byteOffset: k.length, byteLength: 8 }],
    images: [{ bufferView: 0, mimeType: 'image/ktx2', name: 'hull' }, { bufferView: 1, mimeType: 'image/png' }], textures: [{ extensions: { KHR_texture_basisu: { source: 0 } } }, { source: 1 }],
    materials: [{ name: 'm', pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }], extensionsUsed: ['KHR_texture_basisu'], extensionsRequired: ['KHR_texture_basisu'], nodes: [], scenes: [{ nodes: [] }], scene: 0 };
  const doc = parseGltf(json, bin);
  assert.equal(doc.materials[0].baseColorTexture, 0);
  assert.deepEqual([doc.textures[0].mime, doc.textures[0].w, doc.textures[0].h, doc.textures[0].format, doc.textures[0].basis, doc.textures[0].name], ['image/ktx2', 8, 8, 'BC7_UNORM', false, 'hull']);
  assert.equal(doc.textures[0].bytes.length, k.length, 'a view of the file\'s bytes');
  assert.deepEqual([doc.textures[1].mime, doc.textures[1].bytes.length], ['image/png', 8]);
});
