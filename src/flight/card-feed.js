// A second view drawn by the card into a texture of its own, in the same frame, nothing read back (docs/gpu-everything/README.md "The aft camera"): the Beetle's aft camera.
// The view is drawn by a flight renderer of its own (render-post.js GraphicsRenderer, the same passes as the main view) into a GpuFrame of its own lent to every pass
// (frame.js withFrame), at the feed's size (80 x 45, the old processor feed's), with o.post.feed set: its end stays in that frame (no present, no page canvas, no effects of the app,
// no eye). Its color texture is then the picture, until the next draw: the Beetle's tile on the glass samples it on the card (gpu-models-draw.js feed tiles).
// Drawn as often as the processor's feed was (rover-feed.js: every 0.1 s, less often where it costs more). On the RGBA8 color mode always (a tile of 64 x 30 texels has no light
// above white to keep). Where the card cannot draw it (no card frame, a lost card, a pass the processor had to take), picture() is null and the caller keeps the processor's feed.
import { GraphicsRenderer } from './render-post.js';
import { GpuFrame, withFrame } from '../render/gpu/frame.js';
import { gpuDevice, gpuMade } from '../render/gpu/context.js';
import { makeCanvas } from '../render/celestial.js';
import { feedEvery, feedCost } from './rover-feed.js';
import { W as W0, H as H0 } from '../render/gfx.js';

/** The switch (?cardfeed=0 off: the processor's feed, as before; the comparison tools flip `on`). */
export const CARD_FEED = { on: !(typeof location !== 'undefined' && /[?&]cardfeed=0\b/.test(location.search || '')) };

export class CardFeed {
  /** scale: the feed's picture to the game's 320 x 180 (0.25: 80 x 45). */
  constructor(scale = 0.25) {
    this.scale = scale;
    this.renderer = null; this.F = null; this.gen = -1;
    this.key = null; this.time = null; this.cost = 0; this.ok = false;
    this.draws = 0; this.ms = 0;
    this.canvas = null; this.ctx = null;
  }
  /** The card's device where the feed can be drawn on it, else null. */
  device() {
    if (!gpuMade()) return null;
    const dev = gpuDevice();
    return dev && !dev.lost && !dev.gl.isContextLost() ? dev : null;
  }
  /**
   * The feed drawn if it is due (key: what it shows, a change draws at once; t: the game's clock in s; opts(): the flight renderer's options for the view, asked only when drawn,
   * their post.frame on). Returns this where the card holds the feed's picture, else null.
   */
  frame(key, t, opts) {
    const dev = CARD_FEED.on ? this.device() : null;
    if (!dev) { this.ok = false; return null; }
    if (!this.F || this.gen !== dev.generation) {
      this.F = new GpuFrame(dev.gl, dev.zMode || 'bytes', 'ldr'); this.F.gen = dev.generation; this.gen = dev.generation; this.time = null; this.ok = false;
      this.renderer = new GraphicsRenderer();
    }
    if (key !== this.key || this.time === null || this.time > t || t - this.time >= feedEvery(this.cost)) {
      const o = opts();
      if (!o || !o.post || !o.post.frame) { this.ok = false; return null; }
      const w = Math.round(W0 * this.scale), h = Math.round(H0 * this.scale);
      if (!this.canvas) { this.canvas = makeCanvas(w, h); this.ctx = this.canvas.getContext('2d'); } // (only drawn on where the card is lost under the feed: the processor draws it again there)
      const t0 = performance.now();
      withFrame(dev, this.F, () => this.renderer.render(this.ctx, { ...o, post: { ...o.post, feed: true, fx: null, quant: null } }, this.scale));
      const g = this.renderer.stats.gpuFrame, ms = performance.now() - t0;
      this.ok = !!(g && g.tail && !g.lost && this.F.slots);
      this.key = key; this.time = t; this.cost = feedCost(this.cost, ms); this.draws++; this.ms = ms;
    }
    return this.ok ? this : null;
  }
  /** The feed's picture on the card: { tex (RGBA8, rows top down), w, h }, or null (none drawn, or the card it was drawn on is gone). */
  picture(dev) {
    const F = this.F;
    if (!this.ok || !F || !F.slots || !dev || dev.generation !== this.gen) return null;
    return { tex: F.read().color, w: F.w, h: F.h };
  }
  /** What the last draw did, for the reports: { draws, ms (the last draw's processor time), every (s between draws), frame (its counts) }. */
  get stats() { return { draws: this.draws, ms: +this.ms.toFixed(2), every: +feedEvery(this.cost).toFixed(2), ok: this.ok, frame: this.renderer && this.renderer.stats.gpuFrame }; }
}
