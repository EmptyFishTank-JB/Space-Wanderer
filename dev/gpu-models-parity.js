// The models on the graphics card against the processor (dev/gpu-parity.html's models section, run by
// node tools/gpu-parity.mjs models): each shot of dev/gpu-models-shots.js drawn twice by the flight renderer,
// RENDERER on SOFTWARE and on GPU (the models' scene always sent to the card, whatever its cost), at render scales 1, 2
// and 3, and the rasters compared pixel by pixel (colors, depths, what's covered); the frame's trips to the card counted
// (readbacks and uploads a frame, before and after); the ways back to the processor (the card lost between frames).
import { loadData } from '../src/load.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { gpuDecide, gpuDevice } from '../src/render/gpu/context.js';
import { gpuModels } from '../src/flight/gpu-models-draw.js';
import { COST } from '../src/flight/gpu-models.js';
import { drawPicture } from '../src/render/film.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { modelShots } from './gpu-models-shots.js';
import { GLASS_SPEC } from '../src/flight/lighting.js';

const median = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const tick = () => new Promise((ok) => setTimeout(ok, 0));
const POST = { fog: false, shafts: false, dof: 0, shadows: true, detail: true };

export async function installModelsParity() {
  const data = await loadData();
  const shots = await modelShots(data);
  const canvases = {};
  const canvasAt = (s, key) => canvases[`${key}:${s}`] || (canvases[`${key}:${s}`] = Object.assign(document.createElement('canvas'), { width: Math.round(W0 * s), height: Math.round(H0 * s) }));
  const sw = new GraphicsRenderer(), gp = new GraphicsRenderer();
  /** One frame of a shot: the renderer, the scale, on the card or not; force: the scene sent whatever its cost. Its time (ms). */
  function frame(r, shot, s, gpu, key, force = false, dt = 0) {
    const G = force ? gpuModels() : null, cost = G && G.cost;
    if (G) G.cost = COST.always;
    try {
      const c = canvasAt(s, key), t0 = performance.now();
      r.render(c.getContext('2d'), { ...shot.opts(shot.t + dt), post: { ...POST, ...shot.post, gpu } }, s);
      return performance.now() - t0;
    } finally { if (G) G.cost = cost; }
  }
  const snap = (r) => ({ bytes: r.R.bytes.slice(), depth: r.R.depth.slice(), w: r.R.w, h: r.R.h, scene: r.stats.gpuScene, models: r.stats.gpuModels });
  /** Two rasters compared (A the processor's, G the card's): exact, within 2 and 8 levels, the largest difference, coverage one way and not the other, depth where both cover. box: the card's pass's box (the same measures inside it). */
  function compare(A, G, box) {
    const n = A.w * A.h;
    let eq = 0, o2 = 0, o8 = 0, max = 0, cov = 0, zRel = 0, covered = 0, bn = 0, beq = 0, b2 = 0, b8 = 0, alpha = 0, zBad = 0, first = null;
    for (let k = 0; k < n; k++) {
      const o = k * 4, x = k % A.w, y = (k / A.w) | 0;
      const d = Math.max(Math.abs(A.bytes[o] - G.bytes[o]), Math.abs(A.bytes[o + 1] - G.bytes[o + 1]), Math.abs(A.bytes[o + 2] - G.bytes[o + 2]));
      const za = A.depth[k], zg = G.depth[k];
      if (A.bytes[o + 3] !== G.bytes[o + 3]) alpha++;
      if (d > 8 && !first) first = [x, y, [...A.bytes.slice(o, o + 4)], [...G.bytes.slice(o, o + 4)], za, zg];
      if (d === 0) eq++; if (d <= 2) o2++; if (d <= 8) o8++; if (d > max) max = d;
      if ((za > 0) !== (zg > 0)) cov++;
      if (za > 0) covered++;
      if (za > 0 && zg > 0) { const r = Math.abs(za - zg) / Math.max(za, zg); zRel = Math.max(zRel, r); if (r > 1e-3) zBad++; }
      if (box && x >= box[0] && y >= box[1] && x <= box[2] && y <= box[3]) { bn++; if (d === 0) beq++; if (d <= 2) b2++; if (d <= 8) b8++; }
    }
    const pct = (v, m = n) => (m ? (100 * v) / m : 100);
    return { n, alpha, first, zBad, zBadPct: pct(zBad, covered), eqPct: pct(eq), le2: pct(o2), le8: pct(o8), max, covXor: cov, covXorPct: pct(cov), covered, zRel, boxPx: bn, boxEq: pct(beq, bn), boxLe2: pct(b2, bn), boxLe8: pct(b8, bn) };
  }
  /** What a trip count of a frame says: the models' (from the frame's own counts) and the worlds' and the hole's (one each when they were on the card). */
  const trips = (r) => {
    const m = r.stats.gpuScene && r.stats.gpuScene.ok ? r.stats.gpuScene : null;
    const w = r.stats.gpuWorlds != null ? 1 : 0, h = r.stats.gpuHole != null ? 1 : 0;
    return { models: m ? m.readbacks : 0, modelUploads: m ? m.uploads : 0, worlds: w, hole: h, readbacks: (m ? m.readbacks : 0) + w + h, readbacksBefore: w + h };
  };
  /** One shot at one scale: the parity frame (drawn twice first, so the card has its meshes), then reps timed each way. */
  async function shotAt(shot, s, reps) {
    for (let i = 0; i < 2; i++) { frame(sw, shot, s, false, 'sw'); frame(gp, shot, s, true, 'gp', true); }
    const A = snap(sw), G = snap(gp), sc = G.scene, cmp = compare(A, G, sc && sc.ok ? sc.box : null), tr = trips(gp);
    const t = { swFrame: [], gpFrame: [], swThings: [], gpThings: [], pass: [] };
    for (let i = 0; i < reps; i++) {
      const dt = (i + 1) * 0.04;
      t.swFrame.push(frame(sw, shot, s, false, 'sw', false, dt)); t.swThings.push(sw.stats.things);
      t.gpFrame.push(frame(gp, shot, s, true, 'gp', true, dt)); t.gpThings.push(gp.stats.things); if (gp.stats.gpuModels != null) t.pass.push(gp.stats.gpuModels);
      await tick();
    }
    const ms = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, median(v)]));
    return { shot: shot.name, why: shot.why, s, w: A.w, h: A.h, scene: sc ? { instances: sc.instances, polys: sc.polys, box: sc.box, px: sc.px, ok: sc.ok } : null, cmp, trips: tr, ms };
  }
  /**
   * The tolerances: each a name and whether the result meets it. The hangar's are wider, for a reason that is the processor's:
   * Raster.tri tests a pixel against its edges in barycentric units (EPS = -1e-4 of the whole triangle), so a very long
   * polygon cut by the near plane (the hangar's 900 m girders and tiles, one end behind the eye) is drawn some tens of pixels
   * too wide there; the card draws it exactly. With that tolerance tightened to 1e-9 the hangar is 98.8% within 8 levels.
   */
  const TOL = { hangar: { le8: 96, zBad: 3, why: 'the processor over-covers near-plane-cut long polygons (Raster.tri EPS)' } };
  const verdicts = (r) => {
    const c = r.cmp, t = TOL[r.shot] || { le8: 98, zBad: 1 };
    return [['the scene went through on the card', !!(r.scene && r.scene.ok)], ['coverage 0.1% at most', c.covXorPct <= 0.1], [`${t.le8}% within 8 levels`, c.le8 >= t.le8], [`${t.zBad}% of covered pixels' depths off by 1e-3 at most`, c.zBadPct <= t.zBad], ['one readback', r.trips.models === 1]];
  };
  async function run({ scales = [1, 2, 3], reps = 5, only = null } = {}) {
    const decision = gpuDecide('gpu', location.search), results = [];
    if (decision.path !== 'gpu') return { decision, results };
    for (const shot of shots) {
      if (only && !only.includes(shot.name)) continue;
      for (const s of scales) { const r = await shotAt(shot, s, reps); r.verdicts = verdicts(r); results.push(r); }
    }
    return { decision, renderer: gpuDevice() && gpuDevice().probe.renderer, results };
  }
  /** A shot alone on the page (its processor or card picture), k times up, at its own size for a screenshot: its id. */
  function picture(name, s, which, k = 1) {
    gpuDecide('gpu', location.search); // (the card made and its shaders tried: a page that only draws pictures needs it too)
    const shot = shots.find((x) => x.name === name), onCard = which === 'gp';
    if (which === 'diff') {
      // where they differ: the largest channel's difference, times 4
      for (let i = 0; i < 2; i++) { frame(sw, shot, s, false, 'sw'); frame(gp, shot, s, true, 'gp', true); }
      const a = canvasAt(s, 'sw').getContext('2d').getImageData(0, 0, W0 * s, H0 * s), g = canvasAt(s, 'gp').getContext('2d').getImageData(0, 0, W0 * s, H0 * s), d = canvasAt(s, 'diff'), x = d.getContext('2d'), D = x.createImageData(a.width, a.height);
      for (let i = 0; i < a.data.length; i += 4) { const v = Math.min(255, 4 * Math.max(Math.abs(a.data[i] - g.data[i]), Math.abs(a.data[i + 1] - g.data[i + 1]), Math.abs(a.data[i + 2] - g.data[i + 2]))); D.data[i] = v; D.data[i + 1] = v; D.data[i + 2] = v; D.data[i + 3] = 255; }
      x.putImageData(D, 0, 0);
    } else for (let i = 0; i < 2; i++) frame(onCard ? gp : sw, shot, s, onCard, which, onCard);
    const c = canvasAt(s, which), b = Object.assign(document.createElement('canvas'), { width: c.width * k, height: c.height * k });
    drawPicture(b.getContext('2d'), c, b.width, b.height, 0, 0, 'pixel');
    b.id = `models-${name}-${which}-${s}-${k}`; b.style.width = `${c.width / s}px`; b.style.height = `${c.height / s}px`;
    let host = document.getElementById('mshots'); if (!host) { host = document.createElement('div'); host.id = 'mshots'; document.body.append(host); }
    host.append(b);
    return b.id;
  }
  function showAlone(id) {
    for (const c of document.querySelectorAll('#mshots > canvas')) c.style.display = c.id === id ? 'block' : 'none';
    const c = document.getElementById(id);
    Object.assign(c.style, { position: 'fixed', left: '0', top: '0', zIndex: '9999' });
    return { w: parseFloat(c.style.width), h: parseFloat(c.style.height) };
  }
  /** The card lost between frames: the next frame the processor's (no black frame), then restored: parity again. */
  async function lost() {
    const shot = shots.find((x) => x.name === 'dogfight'), same = (gpu) => { frame(sw, shot, 1, false, 'sw'); frame(gp, shot, 1, gpu, 'gp', true); const A = snap(sw), G = snap(gp); let diff = 0; for (let k = 0; k < A.bytes.length; k++) if (A.bytes[k] !== G.bytes[k]) diff++; return { diff, identical: diff === 0, ok: !!(G.scene && G.scene.ok) }; };
    const d0 = gpuDecide('gpu', ''), before = same(d0.path === 'gpu'), dev = gpuDevice(), ext = dev.gl.getExtension('WEBGL_lose_context');
    ext.loseContext();
    const d1 = gpuDecide('gpu', ''), next = same(d1.path === 'gpu');
    await new Promise((ok) => setTimeout(ok, 100));
    const d2 = gpuDecide('gpu', '');
    ext.restoreContext();
    await new Promise((ok) => setTimeout(ok, 300));
    const d3 = gpuDecide('gpu', '');
    for (let i = 0; i < 2; i++) same(d3.path === 'gpu');
    const after = same(d3.path === 'gpu'), c = compare(snap(sw), snap(gp), null);
    return { before, next, decisionLost: d2, decisionRestored: d3, after: { ...after, le8: c.le8, covXorPct: c.covXorPct } };
  }
  /** The same frame at two render scales, the card's: the scene it was handed, to see nothing in it is the picture's size. */
  function planAt(name) {
    const shot = shots.find((x) => x.name === name), out = {};
    for (const s of [1, 2]) { frame(gp, shot, s, true, 'gp', true); out[s] = { w: gp.R.w, h: gp.R.h, focal: gp.R.focal, scene: gp.stats.gpuScene }; }
    return out;
  }
  /** For debugging: a shot's two frames compared (raster, and as drawn on the canvas), and the first n pixels that differ by more than 8: [x, y, cpu, gpu, z cpu, z gpu]. */
  function worst(name, s = 1, n = 12) {
    gpuDecide('gpu', location.search);
    const shot = shots.find((x) => x.name === name);
    for (let i = 0; i < 2; i++) { frame(sw, shot, s, false, 'sw'); frame(gp, shot, s, true, 'gp', true); }
    const A = snap(sw), G = snap(gp), out = [];
    for (let k = 0; k < A.w * A.h && out.length < n; k++) { const o = k * 4, d = Math.max(Math.abs(A.bytes[o] - G.bytes[o]), Math.abs(A.bytes[o + 1] - G.bytes[o + 1]), Math.abs(A.bytes[o + 2] - G.bytes[o + 2])); if (d > 8) out.push([k % A.w, (k / A.w) | 0, [...A.bytes.slice(o, o + 4)], [...G.bytes.slice(o, o + 4)], A.depth[k], G.depth[k]]); }
    const a = canvasAt(s, 'sw').getContext('2d').getImageData(0, 0, A.w, A.h).data, g = canvasAt(s, 'gp').getContext('2d').getImageData(0, 0, A.w, A.h).data;
    let nz = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - g[i]) + Math.abs(a[i + 1] - g[i + 1]) + Math.abs(a[i + 2] - g[i + 2]) > 8) nz++;
    return { out, canvasDiff: nz, raster: compare(A, G, null) };
  }
  /**
   * The glass's gloss on the card alone (GLASS_SPEC): the card's frame of a shot against the processor's with the gloss off (its k and rim zeroed for that frame), and against the processor's with it on.
   * Off: the card is the brighter over the glass (pixels lifted by more than 24 levels, the largest lift); on: they agree as every shot does, and the processor's own gloss lifts the same pixels (`darker` counts the card's lifts it does not: edge pixels, reported only). Returns the shares within 8 levels each way and those counts.
   */
  function glassOnly(name = 'racerCanopyClose') {
    gpuDecide('gpu', location.search);
    const shot = shots.find((x) => x.name === name), keep = { k: GLASS_SPEC.k, rim: GLASS_SPEC.rim };
    for (let i = 0; i < 2; i++) frame(gp, shot, 1, true, 'gp', true);
    const G = snap(gp);
    let on, off;
    try {
      for (let i = 0; i < 2; i++) frame(sw, shot, 1, false, 'sw'); on = snap(sw);
      GLASS_SPEC.k = 0; GLASS_SPEC.rim = 0;
      for (let i = 0; i < 2; i++) frame(sw, shot, 1, false, 'sw'); off = snap(sw);
    } finally { GLASS_SPEC.k = keep.k; GLASS_SPEC.rim = keep.rim; }
    let lifted = 0, maxLift = 0, darker = 0;
    const lum = (B, o) => B.bytes[o] + B.bytes[o + 1] + B.bytes[o + 2];
    for (let k = 0; k < G.w * G.h; k++) {
      const o = k * 4, d = lum(G, o) - lum(off, o);
      if (d > 24) { lifted++; maxLift = Math.max(maxLift, d / 3); if (lum(on, o) - lum(off, o) <= 24) darker++; } // (darker: lifted on the card that the processor's own gloss does not lift)
    }
    const cOn = compare(on, G, null), cOff = compare(off, G, null);
    return { onLe8: cOn.le8, offLe8: cOff.le8, lifted, maxLift, darker };
  }
  window.parityModels = { glassOnly, worst, run, picture, showAlone, lost, planAt, SHOTS: shots.map((s) => s.name), why: Object.fromEntries(shots.map((s) => [s.name, s.why])) };
  window.parityModelsReady = true;
}
