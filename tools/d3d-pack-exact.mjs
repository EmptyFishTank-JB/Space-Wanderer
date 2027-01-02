// Whether the packed frame passes (src/render/gpu/frame-pack.js, docs/engine/d3d-outputs.md) store exactly what the two targets stored: a test program writes a color and a depth from a hash of the
// pixel (colors over a wide range of exponents, above the half float's top too, a share rounded to bytes; depths of every size and some 0), drawn once into the frame's two targets as before
// and once packed (RGBA32UI) and unpacked (the two one-output programs), then both read back and compared bit for bit: the color slot as RGBA16F (the float frame) and as RGBA8 (the byte
// frame), the depth as R32F. And the clouds' march's fourth number, written as the depth (times 2^-27) into a 32-bit float depth texture and read back: exact.
//   node tools/d3d-pack-exact.mjs [--realgpu]            (on the owner's PC: SW_ANGLE=d3d11 node tools/d3d-pack-exact.mjs --realgpu, the Direct3D 11 backend the packing is for)
// Prints each check's mismatches (0 expected) and the first few, with two kinds apart, judged by the color the program wrote (drawn a third time into an RGBA32F target):
//   overflow   the color past the half float's top (over 65504, where packHalf2x16 is not defined): one way 65504, the other an infinity (the owner's card) or an infinity against a NaN
//              (SwiftShader). No frame color comes near it.
//   one level  the byte slot one level apart where the color times 255 sits next to a rounding point (x.5): Direct3D converts a float to a byte within a tolerance (0.6 of a level) rather than
//              exactly to the nearest, the pack rounds exactly; printed with how far from x.5 the farthest was. A level's difference in the byte frame, on a color on the edge.
// A tool: it reads back, the game never does.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const REAL = realGpu(process.argv.slice(2));
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (u === '/__blank') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!DOCTYPE html><title>pack exact</title>'); }
  const file = path.join(ROOT, u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': /\.m?js$/.test(file) ? 'text/javascript' : 'application/octet-stream' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('page error:', e.message));
await page.goto(`http://127.0.0.1:${srv.address().port}/__blank`);
const out = await page.evaluate(async () => {
  const FP = await import('/src/render/gpu/frame-pack.js'), { withZ } = await import('/src/render/gpu/frame.js');
  const W = 256, H = 256, cv = document.createElement('canvas'), gl = cv.getContext('webgl2');
  if (!gl || !gl.getExtension('EXT_color_buffer_float')) return { error: 'no WebGL2 with float targets' };
  const renderer = (() => { const d = gl.getExtension('WEBGL_debug_renderer_info'); return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); })();
  const VS = '#version 300 es\nvoid main() { vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0); gl_Position = vec4(p, 0.0, 1.0); }';
  const FS = `#version 300 es
precision highp float;
precision highp int;
/*Z_GLSL*/
uniform float uSpread;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
uint h(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
void main() {
  uvec2 p = uvec2(gl_FragCoord.xy); uint s = p.x + p.y * 4096u;
  vec4 c;
  for (int i = 0; i < 4; i++) { uint a = h(s * 4u + uint(i)); float m = float(a & 0xffffu) / 65536.0; float e = float(int((a >> 16) & 63u)) - 40.0; c[i] = i == 3 ? m : m * exp2(e * uSpread); }
  if ((p.x & 7u) == 3u) c = floor(clamp(c, 0.0, 1.0) * 255.0) / 255.0; // (a byte-valued pass's colors: k / 255)
  float z = uintBitsToFloat((h(s * 7u + 9u) & 0x3fffffffu) | 0x10000000u);
  if ((p.y & 15u) == 0u) z = 0.0;
  oColor = c; oDepth = zEncode(z);
}`;
  const prog = (vs, fs) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh)); gl.attachShader(p, sh); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p; };
  const tex = (fmt) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, W, H); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); return t; };
  const fbo = (cols, depth = null) => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); cols.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0)); if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0); return f; };
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.viewport(0, 0, W, H);
  const read = (f, i, float) => { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, f); gl.readBuffer(gl.COLOR_ATTACHMENT0 + i); const a = float ? new Float32Array(W * H * 4) : new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, float ? gl.FLOAT : gl.UNSIGNED_BYTE, a); return a; };
  // (src: the colors as written, float32, for sorting the mismatches: past the half float's top, or a byte one level off beside a rounding point)
  const same = (a, b, n, pick = null, src = null) => { const ua = a instanceof Float32Array ? new Uint32Array(a.buffer) : a, ub = b instanceof Float32Array ? new Uint32Array(b.buffer) : b; let bad = 0; const first = [];
    let over = 0, level = 0, edge = 0;
    for (let i = 0; i < ua.length; i++) { if (pick && (i & 3) !== pick) continue; const na = a instanceof Float32Array && Number.isNaN(a[i]) && Number.isNaN(b[i]); if (ua[i] !== ub[i] && !na) {
      if (a instanceof Float32Array && !Number.isFinite(a[i]) && !Number.isFinite(b[i])) { over++; continue; } // (past the half float's top: an infinity one way, a NaN the other)
      if (src && Math.abs(src[i]) > 65504) { over++; continue; } // (past the half float's top: 65504 one way, an infinity the other)
      if (src && a instanceof Uint8Array && Math.abs(a[i] - b[i]) === 1) { const f = Math.min(1, Math.max(0, src[i])) * 255; level++; edge = Math.max(edge, Math.abs(f - Math.floor(f) - 0.5)); continue; }
      bad++; if (first.length < 4) first.push([i >> 2, i & 3, a[i], b[i], src ? src[i] : null]); } } return { n, bad, first, over, level, edge: +edge.toFixed(4) }; };
  const res = {};
  for (const mode of ['hdr', 'ldr']) {
    const cf = mode === 'hdr' ? gl.RGBA16F : gl.RGBA8, float = mode === 'hdr';
    const A = fbo([tex(cf), tex(gl.R32F)]), B = fbo([tex(cf), tex(gl.R32F)]), pk = tex(gl.RGBA32UI), P = fbo([pk]), S = fbo([tex(gl.RGBA32F), tex(gl.R32F)]);
    const pa = prog(VS, withZ(FS, 'float')), pp = prog(VS, withZ(FP.packFrameOut(FS), 'float')), [[uvc, ufc], [uvz, ufz]] = FP.unpackSources('float'), uc = prog(uvc, ufc), uz = prog(uvz, ufz);
    for (const p of [pa, pp]) { gl.useProgram(p); gl.uniform1f(gl.getUniformLocation(p, 'uSpread'), 1); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, A); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); gl.useProgram(pa); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, S); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); gl.drawArrays(gl.TRIANGLES, 0, 3); // (the colors as written)
    gl.bindFramebuffer(gl.FRAMEBUFFER, P); gl.drawBuffers([gl.COLOR_ATTACHMENT0]); gl.clearBufferuiv(gl.COLOR, 0, new Uint32Array([0, 0, FP.PACK_EMPTY, 0])); gl.useProgram(pp); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, B); gl.activeTexture(gl.TEXTURE0 + 31); gl.bindTexture(gl.TEXTURE_2D, pk);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]); gl.useProgram(uc); gl.uniform1i(gl.getUniformLocation(uc, 'uPack'), 31); gl.uniform1i(gl.getUniformLocation(uc, 'uHdr'), float ? 1 : 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1]); gl.useProgram(uz); gl.uniform1i(gl.getUniformLocation(uz, 'uPack'), 31); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, null);
    res[`${mode} color`] = same(read(A, 0, float), read(B, 0, float), W * H * 4, null, read(S, 0, true));
    res[`${mode} depth`] = same(read(A, 1, true), read(B, 1, true), W * H, 0);
  }
  { // the march's fourth number through a depth texture (gpu-sea-draw.js marchPacked): dh in [0, 1e8] times 2^-27, written as the depth, read back times 2^27
    const D = tex(gl.DEPTH_COMPONENT32F), R = tex(gl.R32F), E = tex(gl.R32F), F1 = fbo([E], D), F2 = fbo([R]);
    const FD = `#version 300 es
precision highp float; precision highp int;
layout(location = 0) out vec4 o;
uint h(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
void main() { uvec2 p = uvec2(gl_FragCoord.xy); uint a = h(p.x + p.y * 4096u + 77u); float dh = float(a & 0xffffffu) / 16777216.0 * exp2(float(int((a >> 24) & 31u)) - 4.0); dh = min(dh, 1e8); if ((p.x & 31u) == 0u) dh = 0.0;
  o = vec4(dh, 0.0, 0.0, 1.0); gl_FragDepth = clamp(dh * (1.0 / 134217728.0), 0.0, 1.0); }`;
    const FR = `#version 300 es
precision highp float; uniform highp sampler2D uD; layout(location = 0) out vec4 o;
void main() { o = vec4(texelFetch(uD, ivec2(gl_FragCoord.xy), 0).r * 134217728.0, 0.0, 0.0, 1.0); }`;
    const pd = prog(VS, FD), pr = prog(VS, FR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, F1); gl.drawBuffers([gl.COLOR_ATTACHMENT0]); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.ALWAYS); gl.depthMask(true); gl.useProgram(pd); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, F2); gl.activeTexture(gl.TEXTURE0 + 30); gl.bindTexture(gl.TEXTURE_2D, D); gl.useProgram(pr); gl.uniform1i(gl.getUniformLocation(pr, 'uD'), 30); gl.drawArrays(gl.TRIANGLES, 0, 3);
    res['march dh via depth'] = same(read(F1, 0, true), read(F2, 0, true), W * H, 0);
  }
  return { renderer, res, glError: gl.getError() };
});
await browser.close(); srv.close();
if (out.error) { console.log(out.error); process.exit(1); }
console.log(`${out.renderer}${REAL ? '' : ' (SwiftShader)'}`);
let all = 0;
let overs = 0, levels = 0;
for (const [k, r] of Object.entries(out.res)) {
  all += r.bad; overs += r.over || 0; levels += r.level || 0;
  console.log(`  ${k.padEnd(20)} ${r.bad} of ${r.n} differ${r.over ? ` (and ${r.over} overflow: colors past the half float's top, over 65504, 65504 or a NaN one way and an infinity the other)` : ''}${r.level ? ` (and ${r.level} one level apart in the byte slot, the color times 255 at most ${r.edge} from x.5: Direct3D's float-to-byte tolerance)` : ''}${r.first.length ? '  first: ' + r.first.map((f) => `px ${f[0]} ch ${f[1]}: ${f[2]} vs ${f[3]}${f[4] != null ? ` (written ${f[4]})` : ''}`).join('; ') : ''}`);
}
const notes = [overs ? `${overs} overflow` : '', levels ? `${levels} one level beside a rounding point` : ''].filter(Boolean).join(', ');
console.log(all ? `NOT EXACT: ${all} values differ` : `exact: every value the same, bit for bit${notes ? `, apart from ${notes} (explained above)` : ''}`, out.glError ? `(GL error ${out.glError})` : '');
process.exit(all ? 1 : 0);
