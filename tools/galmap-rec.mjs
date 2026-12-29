// The galaxy map's processor work per frame on the card's path, measured in Node (stage 4, docs/galaxy-map/gpu-stage4.md): the game's own
// drawGalaxy (through dev/galmap-shot.js, the 1X picture, 320 x 180) drawing into a stand-in WebGL2 that does nothing but count what is sent
// up, so the time is the recording alone, what a real card's frame leaves the processor (on SwiftShader the card's own work is the
// processor's too and muddles it). Per view and motion (orbit: the camera turning round its target; pan: the target sliding across the
// plane): the frame's processor ms (median, p90, mean), what went up a frame (buffer and texture bytes, calls), and with --stages where the
// time goes (cpu med: the processor time the process spent in drawGalaxy, process.cpuUsage, steadier than the clock on a busy machine;
// garbage collection on its own threads counts in it) (performance marks round the map's stages: wrapped exports, inclusive).
//
//   node tools/galmap-rec.mjs [--frames 40] [--cases a,b] [--motion orbit,pan] [--binning card|processor] [--territory haze] [--deck on|off] [--stages] [--json out.json]
//     --deck off            stage 4's stars (each star's instances recorded by the processor each frame), not stage 5's star deck on the card
//     --binning processor   stage 3's way (the bubbles' scene built and sent up each picture, the haze's list too), for the before numbers
// Prints one line a case and motion; exits 0 (it measures, it does not judge).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, flag = (n) => args.includes(n);
const FRAMES = Number(opt('--frames', 40)), MOTIONS = opt('--motion', 'orbit,pan').split(','), JSON_OUT = opt('--json', ''), STAGES = flag('--stages');

// ───────── the browser the map expects, stood in for ─────────
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, ...rest) => { const s = String(u); if (s.startsWith('file:')) { const b = fs.readFileSync(fileURLToPath(s)); return { ok: true, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer }; } return realFetch(u, ...rest); };
const UP = { bytes: 0, calls: 0, buffers: 0, textures: 0, draws: 0, readbacks: 0 };
const bytesOf = (v) => (v && ArrayBuffer.isView(v) ? v.byteLength : 0);
function fakeGl() {
  let n = 0;
  const own = {
    isContextLost: () => false, getShaderParameter: () => true, getProgramParameter: () => true, getShaderInfoLog: () => '', getProgramInfoLog: () => '',
    getParameter: () => 4096, getExtension: (n) => (n === 'EXT_color_buffer_float' ? {} : null), getAttribLocation: () => 0, getUniformLocation: () => ({}), checkFramebufferStatus: () => 36053, FRAMEBUFFER_COMPLETE: 36053,
    createProgram: () => ({ n: ++n }), createShader: () => ({}), createTexture: () => ({}), createBuffer: () => ({}), createVertexArray: () => ({}), createFramebuffer: () => ({}), createQuery: () => ({}),
    bufferData: (t, d) => { UP.calls++; UP.buffers += bytesOf(d); UP.bytes += bytesOf(d); }, bufferSubData: (t, o, d) => { UP.calls++; UP.buffers += bytesOf(d); UP.bytes += bytesOf(d); },
    texImage2D: (...a) => { const d = a[a.length - 1]; UP.calls++; UP.textures += bytesOf(d); UP.bytes += bytesOf(d); }, texSubImage2D: (...a) => { const d = a[a.length - 1]; UP.calls++; UP.textures += bytesOf(d); UP.bytes += bytesOf(d); },
    texImage3D: (...a) => { const d = a[a.length - 1]; UP.calls++; UP.textures += bytesOf(d); UP.bytes += bytesOf(d); },
    drawArrays: () => { UP.draws++; }, drawArraysInstanced: () => { UP.draws++; }, readPixels: () => { UP.readbacks++; },
  };
  return new Proxy(own, { get: (o, k) => (k in o ? o[k] : typeof k === 'string' && /^[A-Z0-9_]+$/.test(k) ? 1 : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
}
const GL = fakeGl();
function ctx2d() {
  const t = { fillStyle: '', strokeStyle: '', lineWidth: 1, globalCompositeOperation: 'source-over', imageSmoothingEnabled: false, getTransform: () => ({ a: 1, e: 0, f: 0 }), measureText: () => ({ width: 0 }),
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) };
  return new Proxy(t, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
}
globalThis.OffscreenCanvas = class { constructor(w = 0, h = 0) { this.width = w; this.height = h; } addEventListener() {} getContext(kind) { return kind === 'webgl2' ? GL : (this.cx ||= ctx2d()); } };
globalThis.document = { createElement: () => { const c = { width: 0, height: 0, style: {} }; c.getContext = (kind) => (kind === 'webgl2' ? GL : (c.cx ||= ctx2d())); return c; } };
globalThis.location = { search: '' };
// the fill's worker (render/bubblefill-worker.js), stood in for: its job run between frames, outside the frame's time, as a worker's would be
let fillMod = null;
globalThis.Worker = class { constructor() { this.l = []; } addEventListener(t, f) { this.l.push(f); } removeEventListener(t, f) { this.l = this.l.filter((g) => g !== f); }
  postMessage(m) { setTimeout(async () => { fillMod ||= await import(pathToFileURL(path.join(ROOT, 'src/render/bubblefill.js')).href); const res = fillMod.computeFill(m.spheres, { close: m.close }); for (const f of this.l.slice()) f({ data: { id: m.id, res } }); }, 0); } };
const tick = () => new Promise((ok) => setTimeout(ok, 0));
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const { galmapShooter } = await imp('dev/galmap-shot.js');
const { STAGE3_CASES } = await imp('dev/galmap-cases.js');
const PN = await imp('src/flight/panels.js'), { STAR_BUDGET_GPU } = PN;
const BG = await imp('src/render/gpu/bubbles-gl.js').catch(() => ({})); // (the glass bubbles' module: an older checkout's; gone since the bubble view was removed, 2026-12-29)
if (opt('--binning', '') && BG.setBubbleBinning) BG.setBubbleBinning(opt('--binning', 'card')); // (a checkout before stage 4 has none: stage 3's way)
const HG = await imp('src/render/gpu/haze-gl.js');
const MGL = await imp('src/render/gpu/mapgeo-gl.js');
if (opt('--deck', '') === 'off' && MGL.setStarDeck) MGL.setStarDeck(false); // (stage 4's stars, recorded by the processor each frame: the before numbers in the same checkout)
if (opt('--binning', '') === 'processor' && HG.setHazeWorld) HG.setHazeWorld(false);
const shoot = galmapShooter(ctx2d());

// ───────── where the time goes (--stages): a sampling profile of the measured frames alone (node:inspector), the map's functions by inclusive time ─────────
let PROFILE = null;
if (STAGES) {
  const { Session } = await import('node:inspector/promises');
  const ses = new Session(); ses.connect();
  await ses.post('Profiler.enable'); await ses.post('Profiler.setSamplingInterval', { interval: 100 });
  PROFILE = {
    start: () => ses.post('Profiler.start'),
    async stop(label) {
      const { profile: p } = await ses.post('Profiler.stop');
      const nodes = new Map(p.nodes.map((n) => [n.id, n])), parent = new Map();
      for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
      const incl = new Map(), self = new Map();
      p.samples.forEach((sm, i) => {
        const dt = (p.timeDeltas[i] || 0) / 1000, n = nodes.get(sm), f = n.callFrame, k = `${f.functionName || '(anon)'} ${path.basename(f.url)}:${f.lineNumber + 1}`;
        self.set(k, (self.get(k) || 0) + dt);
        const seen = new Set();
        for (let id = sm; id != null; id = parent.get(id)) { const g = nodes.get(id).callFrame, kk = `${g.functionName || '(anon)'} ${path.basename(g.url)}`; if (!seen.has(kk)) { seen.add(kk); incl.set(kk, (incl.get(kk) || 0) + dt); } }
      });
      const map = /panels|galmw|bubble|mapgeo|gfx|galview|galdisk|hudfont|constellations|territory|haze|galmacro/;
      console.log(`  ${label}: inclusive ms a frame: ${[...incl].filter(([k]) => map.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 18).map(([k, v]) => `${k.split(' ')[0]} ${(v / FRAMES).toFixed(2)}`).join(', ')}`);
      console.log(`  self: ${[...self].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k} ${(v / FRAMES).toFixed(2)}`).join(', ')}`);
    },
  };
}
const T = {};
const cases = opt('--cases', '') ? opt('--cases', '').split(',') : Object.keys(STAGE3_CASES);
const out = { frames: FRAMES, binning: BG.bubbleBinning ? BG.bubbleBinning() : 'stage 3', rows: [] };
console.log(`binning: ${BG.bubbleBinning ? BG.bubbleBinning() : 'stage 3 (before stage 4)'} (the processor's time on the card's path; the stand-in card does nothing)`);
console.log('case          motion  cpu med  rec med  rec p90  rec mean  rec max@i  up kB/frame  calls  tex kB  buf kB  draws  readback  world ms');
const med = (v) => v.slice().sort((a, b) => a - b)[v.length >> 1], p90 = (v) => v.slice().sort((a, b) => a - b)[Math.floor(v.length * 0.9)];
for (const name of cases) for (const motion of MOTIONS) {
  const o0 = { ...STAGE3_CASES[name], gpu: true, finish: false, fillSync: false, keepRecs: true, budget: STAR_BUDGET_GPU, territory: opt('--territory', 'haze'), deck: opt('--deck', '') !== 'off', fieldKey: `${name}|node` };
  const at = (i) => (motion === 'pan' ? { routeAt: o0.focus, focus: [o0.focus[0] + o0.dist * 0.004 * (i + 1), o0.focus[1] + o0.dist * 0.002 * (i + 1), o0.focus[2]] } : { yaw: o0.yaw + 0.004 * (i + 1) });
  // (warm: programs, the star field, the world, and the fill worked out over frames as the game does, till it is in)
  for (let i = 0; i < 200; i++) { shoot({ ...o0, frames: 1, ...at(-1) }); await tick(); if (i >= 12 && !PN.bubbleStats.fillBusy) break; }
  if (PROFILE) await PROFILE.start();
  const rows = [];
  for (let i = 0; i < FRAMES; i++) {
    for (const k of Object.keys(UP)) UP[k] = 0;
    const info = shoot({ ...o0, ...at(i), frames: 1 });
    await tick(); // (the fill's worker, between frames)
    rows.push({ ms: info.ms, cpu: info.cpuMs || 0, ...UP, worldMs: (BG.bubbleUploads && BG.bubbleUploads.worldMs) || 0 });
  }
  if (PROFILE) await PROFILE.stop(`${name}-${motion}`);
  const col = (k) => rows.map((r) => r[k]);
  const r = { name, motion, cpuMedian: med(col('cpu')), recMedian: med(col('ms')), recP90: p90(col('ms')), recMean: col('ms').reduce((a, b) => a + b, 0) / rows.length, upKB: med(col('bytes')) / 1024, calls: med(col('calls')), texKB: med(col('textures')) / 1024, bufKB: med(col('buffers')) / 1024, draws: med(col('draws')), readbacks: Math.max(...col('readbacks')), worldMs: med(col('worldMs')), recMax: Math.max(...col('ms')), recMaxAt: col('ms').indexOf(Math.max(...col('ms'))), perFrame: col('ms').map((v) => +v.toFixed(2)), perFrameCpu: col('cpu').map((v) => +v.toFixed(2)), perFrameWorld: col('worldMs').map((v) => +v.toFixed(2)), perFrameKB: col('bytes').map((v) => Math.round(v / 1024)) }; // (the worst frame and which it was: a pan's first frames run code not yet compiled, bubbles-world.js prewarmWorld)
  out.rows.push(r);
  console.log(`${name.padEnd(13)} ${motion.padEnd(6)} ${r.cpuMedian.toFixed(2).padStart(8)} ${r.recMedian.toFixed(2).padStart(8)} ${r.recP90.toFixed(2).padStart(8)} ${r.recMean.toFixed(2).padStart(9)} ${`${r.recMax.toFixed(1)}@${r.recMaxAt}`.padStart(10)} ${r.upKB.toFixed(1).padStart(12)} ${String(r.calls).padStart(6)} ${r.texKB.toFixed(1).padStart(7)} ${r.bufKB.toFixed(1).padStart(7)} ${String(r.draws).padStart(6)} ${String(r.readbacks).padStart(9)} ${r.worldMs.toFixed(2).padStart(9)}`);
}
void T;
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 1));
