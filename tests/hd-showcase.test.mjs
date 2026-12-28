// The HD showcase's giant air (src/flight/gpu-air-hd.js, gpu-air-hd-glsl.js; docs/hd-showcase/README.md): a dev-only drawer that must leave the game's own path as it is.
// Checked here: the game's air shaders are not changed by it (its patches apply to a copy, each under AIR_HD, and the copy without the define is the game's own text); nothing in
// the game imports it; with HD off it is the game's drawer, call for call; with HD on, a pass in tiles over the frame and nothing read back (a stand-in card); and its shader
// compiles and links on a real WebGL2 compiler (SwiftShader in Chromium, skipped where Playwright is not installed).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { MARCH_FS, OVER_FS, AIR_SAMPLE } from '../src/flight/gpu-air-glsl.js';
import { GpuAir } from '../src/flight/gpu-air-draw.js';
import { GpuFrame, withZ } from '../src/render/gpu/frame.js';
import { VS } from '../src/render/gpu/compose-gl.js';
import { hdPatch, hdSample, hdOverFs } from '../src/flight/gpu-air-hd-glsl.js';
import { GpuAirHD, HD_DEFAULTS, hdPhaseScale } from '../src/flight/gpu-air-hd.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The text a preprocessor keeps with AIR_HD undefined (its #ifdef AIR_HD blocks dropped, their #else kept) and HDQ false. */
function withoutHd(src) {
  const out = [], stack = [];
  for (const line of src.split('\n')) {
    const t = line.trim();
    if (t === '#ifdef AIR_HD') { stack.push('hd'); continue; }
    if (stack.length && stack[stack.length - 1].startsWith('hd') && t === '#else') { stack[stack.length - 1] = 'hd-else'; continue; }
    if (stack.length && stack[stack.length - 1].startsWith('hd') && t === '#endif') { stack.pop(); continue; }
    if (stack.includes('hd')) continue;
    out.push(line);
  }
  return out.join('\n').replace('#ifndef HDQ\n#define HDQ false\n#endif\n', '').replace('!HDQ && ', '');
}

test('the game\'s air shaders are untouched: the HD hooks are patched into a copy, and that copy without AIR_HD is the game\'s own text', () => {
  for (const s of [MARCH_FS, OVER_FS, AIR_SAMPLE]) assert.ok(!/AIR_HD|hdErode|hdLight|HDQ/.test(s), 'no HD name in the game\'s shaders');
  const hd = hdSample();
  assert.notEqual(hd, AIR_SAMPLE);
  assert.equal(withoutHd(hd), AIR_SAMPLE);
  assert.throws(() => hdPatch('abc abc', 'abc', 'x'), /exactly one/);
  assert.throws(() => hdPatch('abc', 'zzz', 'x'), /exactly one/);
  const fs1 = hdOverFs();
  for (const k of ['#define AIR_HD 1', '#define GIANT_MARCH 1', 'void main()', 'uniform vec4 uHD;', 'hdSunTau', 'loadPropsF']) assert.ok(fs1.includes(k), k);
});

test('nothing in the game imports the HD drawer: only the showcase page does', () => {
  const hits = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.m?js$/.test(e.name) && /(from|import\()\s*['"][^'"]*gpu-air-hd/.test(fs.readFileSync(p, 'utf8'))) hits.push(path.relative(ROOT, p));
    }
  };
  walk(path.join(ROOT, 'src'));
  assert.deepEqual(hits.sort(), ['src/flight/gpu-air-hd.js'].sort(), 'the drawer imports its shaders; nothing else in src/ names it');
  assert.ok(fs.readFileSync(path.join(ROOT, 'dev/hd-showcase.js'), 'utf8').includes('gpu-air-hd.js'));
});

// ───────── a stand-in card (as tests/gpu-giantair.test.mjs has it) ─────────
const K = { COLOR_ATTACHMENT0: 2000, TEXTURE0: 1000, MAX_DRAW_BUFFERS: 100, MAX_ARRAY_TEXTURE_LAYERS: 101, NO_ERROR: 0, FRAMEBUFFER_COMPLETE: 5, NONE: 0, DEPTH_COMPONENT32F: 2 };
function standIn() {
  const calls = [];
  const gl = new Proxy({ ...K }, {
    get(t, k) {
      if (k in t) return t[k];
      if (/^COLOR_ATTACHMENT(\d+)$/.test(String(k))) return K.COLOR_ATTACHMENT0 + Number(String(k).slice(16));
      if (k === 'getParameter') return (p) => (p === K.MAX_DRAW_BUFFERS ? 8 : p === K.MAX_ARRAY_TEXTURE_LAYERS ? 2048 : 0);
      if (k === 'checkFramebufferStatus') return () => 5;
      if (k === 'getError') return () => 0;
      if (k === 'isContextLost') return () => false;
      if (k === 'getShaderParameter' || k === 'getProgramParameter') return () => true;
      if (/^[A-Z0-9_]+$/.test(String(k))) return 7000 + String(k).length;
      return (...a) => { calls.push([String(k), a]); return {}; };
    },
  });
  return { gl, calls };
}
const s0 = fresh('clouds-a'), seed = s0.space.galaxySeed, at = mavisAt(seed, data.space);
const scene = systemScene(seed, at.systemId, data.space, 0), b = scene.byId[at.bodyId];
function prepared() {
  const sun = v3.norm(v3.mul(b.c, -1)), up0 = v3.norm(v3.add(sun, [0, 0, -0.2])), east0 = v3.norm(v3.cross(up0, [0, 0, 1]));
  const f = v3.norm(v3.add(east0, v3.mul(up0, -0.3))), r = v3.norm(v3.cross(f, up0)), u = v3.cross(r, f), cam = { p: v3.add(b.c, v3.mul(up0, b.R + 12)), f, r, u };
  const Rn = new SpaceRenderer();
  let A = null, Fm = null;
  Rn.airMarch = function (a, F) { a.prepare(F); A = a; Fm = F; };
  Rn.giantAir(b, { cam, scene, t: 12 });
  return { A, Fm, view: { w: Fm.w, h: Fm.h, focal: Fm.focal, cx: Fm.w / 2, cy: Fm.h / 2, cam: { f: Fm.f, r: Fm.r, u: Fm.u } } };
}

test('HD off is the game\'s drawer: march, over and the wisps are GpuAir\'s own calls, the same sequence on the card', () => {
  const { A, Fm, view } = prepared();
  const run = (GA, s) => {
    s.calls.length = 0;
    GA.march(A, Fm, view, 0);
    const F = new GpuFrame(s.gl, 'float'); F.size(320, 180); F.deferred = true; F.where = 'gpu'; F.resetCounts();
    GA.over(F);
    return s.calls.map(([n, a]) => `${n}:${a.filter((x) => typeof x === 'number').join(',')}`);
  };
  const s1 = standIn(), s2 = standIn();
  const game = run(new GpuAir({ gl: s1.gl, generation: 1, zMode: 'float', canvas: {}, lost: false }), s1);
  const off = run(new GpuAirHD({ gl: s2.gl, generation: 1, zMode: 'float', canvas: {}, lost: false }, { on: false }), s2);
  assert.deepEqual(off, game, 'HD off draws exactly as the game\'s drawer');
});

test('HD on: the tables and the cloud map sent up, no step layers; the pass over the frame in tiles; nothing read back', () => {
  const { A, Fm, view } = prepared(), s = standIn();
  const GA = new GpuAirHD({ gl: s.gl, generation: 1, zMode: 'float', canvas: {}, lost: false }, { tile: 64 });
  s.calls.length = 0;
  GA.march(A, Fm, view, 0);
  assert.equal(s.calls.filter(([n]) => n === 'drawArrays').length, 0, 'no march layers');
  assert.equal(GA.rays, null, 'no ray targets made');
  const F = new GpuFrame(s.gl, 'float'); F.size(320, 180); F.deferred = true; F.where = 'gpu'; F.resetCounts(); s.calls.length = 0;
  const was = F.read();
  GA.over(F);
  assert.equal(s.calls.filter(([n]) => n === 'drawArrays').length, 5 * 3, 'a draw a 64 px tile');
  assert.equal(GA.hdStats.tiles, 15);
  assert.ok(!s.calls.some(([n]) => n === 'readPixels' || n === 'getBufferSubData'), 'nothing read back');
  assert.equal(F.counts.readbacks, 0);
  assert.notEqual(F.read(), was);
  const ft = s.calls.find(([n]) => n === 'uniform4fv')[1][1];
  assert.ok(Math.abs(ft[6 * 4] - 1 / view.focal) < 1e-9, 'every noise scale as fine as a pixel (the footprint a km off is a pixel\'s)');
  assert.equal(GA.wisps(F, { n: 3 }, view, [1, 1, 1]), false, 'no wisps in HD');
  // the phase's scale: a side-lit unshadowed point as bright as the game's (0.78 x 1.24) and 15% more
  const o = HD_DEFAULTS, hg = (c, g) => (1 - g * g) / Math.pow(1 + g * g - 2 * g * c, 1.5);
  let ms = 0, a = 1, g = 1;
  for (let i = 0; i < 4; i++) { ms += a * (hg(0, o.gFwd * g) * 0.78 + hg(0, o.gBack * g) * 0.22); a *= 0.55; g *= 0.6; }
  assert.ok(Math.abs(ms * hdPhaseScale() - 0.78 * 1.24 * 1.15) < 1e-9);
});

test('the HD pass compiles and links on a real WebGL2 compiler (SwiftShader)', async (t) => {
  let chromium;
  try { chromium = (await import(path.join(ROOT, 'tools/browser-launch.mjs').replace(/^/, 'file://'))).loadChromium; chromium = await chromium(); } catch { t.skip('no Playwright here'); return; }
  const { launchOptions } = await import(path.join(ROOT, 'tools/browser-launch.mjs').replace(/^/, 'file://'));
  let browser;
  try { browser = await chromium.launch(launchOptions(false)); } catch (e) { t.skip(`no browser: ${e.message}`); return; }
  try {
    const p = await browser.newPage();
    const r = await p.evaluate(([vs, fs]) => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return { skip: 'no WebGL2' };
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? { s } : { err: gl.getShaderInfoLog(s) }; };
      const v = sh(gl.VERTEX_SHADER, vs), f = sh(gl.FRAGMENT_SHADER, fs);
      if (v.err || f.err) return { err: v.err || f.err };
      const pr = gl.createProgram(); gl.attachShader(pr, v.s); gl.attachShader(pr, f.s); gl.linkProgram(pr);
      return gl.getProgramParameter(pr, gl.LINK_STATUS) ? { ok: true, uniforms: gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS) } : { err: gl.getProgramInfoLog(pr) };
    }, [withZ(VS, 'float'), withZ(hdOverFs(), 'float')]);
    if (r.skip) { t.skip(r.skip); return; }
    assert.equal(r.err, undefined, r.err);
    assert.ok(r.ok && r.uniforms > 10);
  } finally { await browser.close(); }
});
