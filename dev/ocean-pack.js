// The oceans pack's page (dev/ocean-pack.html, driven by tools/ocean-pack-shots.mjs): the flight renderer's frames of sea scenes on the card (the one GPU frame), as PNGs, with the frame's trips
// (syncs and readbacks: none wanted near the sea) and times; and the card's wave transform read out and held to the processor's (a debug read, never in a frame).
import { loadData } from '../src/load.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { gpuDecide, gpuDevice } from '../src/render/gpu/context.js';
import { drawPicture } from '../src/render/film.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { seaShots } from './gpu-sea-shots.js';
import { coastShots } from './gpu-coast-shots.js';
import { gpuSea, GpuSea } from '../src/flight/gpu-sea-draw.js';
import { gridTwin, assembleTexel } from '../src/flight/sea-gfft.js';
import { seaTakesFrame } from '../src/flight/gpu-sea.js';

const POST = { fog: false, shafts: false, dof: 0, shadows: true, detail: true, gpu: true, sea: true, ground: true, frame: true };

export async function install() {
  const data = await loadData();
  const list = [...await coastShots(data), ...await seaShots(data)];
  const byName = (n) => list.find((s) => s.name === n);
  const gp = new GraphicsRenderer();
  gpuDecide('gpu', location.search);
  GpuSea.shoreNow = true; // (the shore's square made whole in the first frame: a picture wants it now)
  const canvas = (s) => Object.assign(document.createElement('canvas'), { width: Math.round(W0 * s), height: Math.round(H0 * s) });
  /** A shot drawn n times at render scale s; the picture k times up. */
  function render(name, { s = 1, k = 3, n = 3, opts = {}, shot = null, post = {} } = {}) {
    const S = shot || byName(name), c = canvas(s);
    let ms = 0;
    for (let i = 0; i < n; i++) { const t0 = performance.now(); gp.render(c.getContext('2d'), { ...S.opts(true), ...opts, post: { ...POST, ...post } }, s); ms = performance.now() - t0; }
    const big = Object.assign(document.createElement('canvas'), { width: c.width * k, height: c.height * k });
    drawPicture(big.getContext('2d'), c, big.width, big.height, 0, 0, 'pixel');
    const F = gp.stats.gpuFrame || {};
    return { url: big.toDataURL('image/png'), ms, syncs: F.syncs || [], readbacks: F.readbacks ?? null, sea: gp.stats.gpuSea, ground: gp.stats.gpuGround };
  }
  /** Frame times of a shot at scale s: the median of reps frames after two warm ones, the mission clock moving a step each (so the sea's foam and transforms run as in flight). */
  function time(name, { s = 1, reps = 5, post = {} } = {}) {
    const S = byName(name), c = canvas(s), ms = [];
    for (let i = -2; i < reps; i++) {
      const o = S.opts(true);
      if (o.scene && o.scene.mt != null) o.scene.mt += 0.05;
      const t0 = performance.now();
      gp.render(c.getContext('2d'), { ...o, post: { ...POST, ...post } }, s);
      gpuDevice().gl.finish();
      if (i >= 0) ms.push(performance.now() - t0);
    }
    ms.sort((a, b) => a - b);
    return { ms: ms[ms.length >> 1], sea: gp.stats.gpuSea && gp.stats.gpuSea.ms, syncs: (gp.stats.gpuFrame || {}).syncs };
  }
  /** The card's assembled grids of the last frame against the processor's (a JS twin of the passes on the same cascade): the worst differences. */
  function waves(name) {
    render(name, { n: 2 });
    const G = gpuSea(), X = G.fft, out = [];
    for (let layer = 0; layer < X.tiles.length; layer++) {
      const c = X.tiles[layer];
      if (!c) continue;
      const card = G.debugWaves(layer, 0), extra = G.debugWaves(layer, 1), f = gridTwin(c, X.t, true), sd = Math.sqrt(c.variance);
      let eh = 0, es = 0, ed = 0, ej = 0;
      for (let o = 0; o < c.N * c.N; o++) {
        const a = assembleTexel(f, o);
        eh = Math.max(eh, Math.abs(card[o * 4] - a.h)); es = Math.max(es, Math.abs(card[o * 4 + 1] - a.sx), Math.abs(card[o * 4 + 2] - a.sy));
        ed = Math.max(ed, Math.abs(extra[o * 4 + 1] - a.dx), Math.abs(extra[o * 4 + 2] - a.dy)); ej = Math.max(ej, Math.abs(extra[o * 4 + 3] - a.jac));
      }
      out.push({ layer, N: c.N, sd: +sd.toFixed(3), height: eh, slope: es, sway: ed, jacobian: ej });
    }
    return out;
  }
  window.oceanPack = { render, time, waves, names: list.map((s) => s.name), seaTakesFrame };
  window.oceanPackReady = true;
}
