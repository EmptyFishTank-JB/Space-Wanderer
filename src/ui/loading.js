// The loading screen (owner, 2026-12-28; docs/TODO.md "A loading screen that warms the game up before play"): black, the game's name, a "loading and preparing"
// notice, a small graphic and a bar that shows real progress through what is being warmed up behind it, so the first frames in a new place don't stall on a shader
// build or a table upload. What it counts:
//   1. the card's own warm-up (src/render/gpu/context.js onWarm: every pass that decides whether the GPU is on, a step a frame, the processor drawing nothing while
//      the screen is up), one unit a warmer;
//   2. the passes that used to be built on first use (src/render/warm-list.js: the flora, the cities, the streets, the lights, the rain, the galaxy map's programs
//      and tables...), one unit each, those the game would use here only.
// It ends only when every one of them is ready (done, or found not to build here, as its first use would have found), then hands over to the menu or the game.
// With KHR_parallel_shader_compile the builds are kicked and polled, never waited for, so the bar moves and the page never stops. Nothing is read back.
//
// On the processor (RENDERER on SOFTWARE: no card, nothing to warm) it is up for a beat and goes. Once it has run to its end on this machine for this card and this
// build (the driver's shader cache warm), a later start may be skipped with A or START: the screen goes, and whatever is still to warm goes on behind the game a step
// a frame (nothing is left out: it only stops waiting for it).
//
// The small graphic is a "scene" (LoadingScreen's opts.scene: { draw(ctx, box, t, view) }), a slowly turning barred spiral by default: the later options (a galaxy
// hologram drawn by the card, a flythrough past a few systems whose drawing compiles their shaders as it goes) are scenes put in its place, and a flythrough's own
// steps can be items of the plan (LoadingPlan counts whatever it is given).
//
// Pure apart from the controller's defaults (the card's state, localStorage): the plan, the drawing and the controller take what they need, so the tests drive them
// with stand-ins. Drawn on the UI layer (src/flight/hudfont.js gridContext) in UI units, so the 2X UI has the finer font.
import { rect, textWidth } from '../render/gfx.js';
import { text as hudText } from '../flight/hudfont.js';

export const GREEN = [150, 240, 190], AMBER = [240, 200, 120], DIM = [110, 150, 130], WHITE = [225, 235, 230], DASH = [255, 140, 40];
/** The studio's name over the game's, as the main menu sets them (src/flight/menuscene.js). */
export const STUDIO = 'EMPTYFISHTANK', TITLE = 'DEEP-SPACE WANDERER';
/** The shortest time it is up (ms): on the card (long enough to read the name), and on the processor (a beat: there is nothing to warm). */
export const MIN_MS = { card: 900, software: 500 };
/** How long the full bar stays up before it hands over (ms). */
export const HOLD_MS = 250;
/** How long a frame may spend finding and kicking items' programs ahead of their turns (ms; at least one a frame): the screen is up, and an item kicked late builds late. */
export const PREFETCH_MS = 20;
/** The record of a warm-up that ran to its end on this machine (localStorage), what makes a later start skippable. */
export const RECORD_KEY = 'space-wanderer.loadingDone';

/**
 * The progress: units of work, each finished or not. warm: the card's warm-up ({ done, total, final }: final once it has ended, however it ended); items: the
 * listed passes, each pending until it is given a result. The fraction is the units finished over all of them, so the bar is the work, not a clock.
 */
export class LoadingPlan {
  constructor() { this.warm = { done: 0, total: 0, final: false }; this.items = new Map(); this.itemsKnown = false; this.expected = 0; }
  /** The card's warm-up as context.js says it (state: 'idle', 'running', 'ready', 'failed', 'slow'), or software: no card at all (nothing to warm). */
  setWarm(st, software = false) {
    if (software) { this.warm = { done: 0, total: 0, final: true }; return; }
    const total = Math.max(0, st.total | 0), final = st.state === 'ready' || st.state === 'failed' || st.state === 'slow';
    this.warm = { done: final ? total : Math.min(total, Math.max(0, st.done | 0)), total, final };
  }
  /** How many listed items are expected before they are known (they are known once the warm-up has ended and the renderer is settled). */
  expect(n) { if (!this.itemsKnown) this.expected = Math.max(0, n | 0); }
  /** The listed items the game will use here (ids): each a unit, pending. */
  setItems(ids) { this.items = new Map(ids.map((id) => [id, null])); this.itemsKnown = true; }
  /** An item's result: 'done', 'failed', 'none' (no card for it), 'skipped' (not wanted after all). Every result finishes it. */
  finish(id, result) { if (this.items.has(id)) this.items.set(id, result || 'done'); }
  get itemsDone() { let n = 0; for (const v of this.items.values()) if (v) n++; return n; }
  get units() { return this.warm.total + (this.itemsKnown ? this.items.size : this.expected); }
  get unitsDone() { return this.warm.done + (this.itemsKnown ? this.itemsDone : 0); }
  /** 0..1: the share of the work finished (1 only when all of it is). */
  get fraction() { const u = this.units; if (this.finished) return 1; return u > 0 ? Math.min(0.999, this.unitsDone / u) : 0; }
  /** Every unit finished: the warm-up ended and every listed item given a result. */
  get finished() { return this.warm.final && this.itemsKnown && this.itemsDone === this.items.size; }
}

const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** The default small graphic: a barred spiral of a few hundred dots, turning slowly (the galaxy hologram's stand-in until it is built). box: { cx, cy, r }. */
export const SPIRAL_SCENE = {
  draw(ctx, box, t) {
    const { cx, cy, r } = box, turn = t * 0.25;
    for (let i = 0; i < 260; i++) {
      // (two arms off a short bar, the dots spread by a hash so the figure is steady from frame to frame)
      const h = Math.sin(i * 12.9898) * 43758.5453, u = h - Math.floor(h), arm = i & 1, s = (i >> 1) / 130;
      const bar = s < 0.22, a = bar ? arm * Math.PI : arm * Math.PI + (s - 0.22) * 5.2, d = bar ? (s / 0.22) * 0.32 : 0.32 + (s - 0.22) * 0.85;
      const jit = (u - 0.5) * 0.18, rr = Math.min(1, d + jit * 0.4) * r, th = a + turn + jit;
      const x = Math.round(cx + Math.cos(th) * rr), y = Math.round(cy + Math.sin(th) * rr * 0.42);
      rect(ctx, u > 0.85 ? AMBER : GREEN, x, y, 1, 1, 0.35 + 0.5 * (1 - d) * (0.6 + 0.4 * u));
    }
    rect(ctx, WHITE, Math.round(cx) - 1, Math.round(cy), 3, 1, 0.8); rect(ctx, WHITE, Math.round(cx), Math.round(cy) - 1, 1, 3, 0.8); // (the bright core)
  },
};

/**
 * The screen, in UI units (W x H, the UI layer's): view { fraction (the bar, 0..1), label (what is being warmed now), count ('12/30'), software, canSkip, ending }.
 * Centered whatever the UI's size; the bar's length is whole pixels of the work done.
 */
export function drawLoading(ctx, view, W, H, t, scene = SPIRAL_SCENE) {
  // (scene null: the picture under the layer is the station's, already on black: src/ui/loading-station.js; else the layer is the black and the scene is drawn on it)
  if (scene) rect(ctx, [0, 0, 0], 0, 0, W, H, 1);
  const cx = Math.round(W / 2), top = Math.round(H * 0.6) - 40, a = ease(t / 0.35);
  if (scene) scene.draw(ctx, { cx, cy: Math.round(H * 0.29), r: 26 }, t, view);
  // the name, as the main menu has it: the studio's small and spaced over the game's, an orange rule under it
  const sp = (STUDIO.length - 1) * 6 + 3;
  { let x = cx - Math.round(sp / 2); for (const ch of STUDIO) { hudText(ctx, ch, x, top + 40, DIM, a); x += 6; } }
  const tw = (textWidth(TITLE) + 1) * 2 - 1;
  hudText(ctx, TITLE, cx - Math.round(tw / 2), top + 49, WHITE, a, 2);
  rect(ctx, DASH, cx - Math.round(tw / 2), top + 62, tw - 8, 1, 0.85 * a); rect(ctx, DASH, cx + Math.round(tw / 2) - 6, top + 62, 6, 1, 0.4 * a);
  // the notice, the bar and what it's on
  const dots = '...'.slice(0, 1 + (Math.floor(t * 2.5) % 3));
  const notice = view.ending ? 'READY' : view.software ? 'LOADING' : `LOADING AND PREPARING${dots}`;
  hudText(ctx, notice, cx - Math.round(textWidth(notice.replace(/\.+$/, '')) / 2), top + 74, view.ending ? GREEN : AMBER, a); // (centered without its dots: they come and go)
  const bw = 160, bx = cx - bw / 2, by = top + 84, f = Math.max(0, Math.min(1, view.fraction || 0));
  rect(ctx, DIM, bx - 1, by - 1, bw + 2, 1, 0.7 * a); rect(ctx, DIM, bx - 1, by + 5, bw + 2, 1, 0.7 * a); rect(ctx, DIM, bx - 1, by, 1, 5, 0.7 * a); rect(ctx, DIM, bx + bw, by, 1, 5, 0.7 * a);
  const fill = Math.floor(f * bw);
  if (fill > 0) rect(ctx, GREEN, bx, by + 1, fill, 3, a);
  for (let x = bx + 16; x < bx + bw; x += 16) rect(ctx, [0, 0, 0], x, by + 1, 1, 3, 0.5 * a); // (the bar in sixteen-pixel cells, the HUD's gauges' way)
  const pct = `${Math.floor(f * 100)}%`;
  hudText(ctx, pct, bx + bw - textWidth(pct), by + 9, GREEN, a);
  const what = view.label || (view.software ? 'SOFTWARE RENDERER' : '');
  if (what) hudText(ctx, what.length > 30 ? `${what.slice(0, 29)}.` : what, bx, by + 9, DIM, a);
  if (view.canSkip && !view.ending) { const s = 'A OR START: SKIP'; hudText(ctx, s, cx - Math.round(textWidth(s) / 2), Math.min(H - 10, by + 24), DIM, a); }
}

/** The record key of a warm-up on this card and build. */
export const recordKeyOf = (card, build) => `${card || '?'}|${build || '?'}`;
/** Whether a stored record says the warm-up ran to its end for this key. */
export function wasWarmed(store, key) {
  try { const r = JSON.parse((store && store.getItem(RECORD_KEY)) || 'null'); return !!(r && r.key === key && r.done); } catch { return false; }
}

/**
 * The controller: what the app asks each frame. deps (each has its game default, given by src/main.js; the tests give stand-ins):
 *   warmState()    context.js gpuWarmState
 *   list           warm-list.js WARM_LIST; warmItem(item, env, { pre }) its stepper; prefetchItem(item, env, pre) (optional) an item's programs kicked ahead of its turn, from the first frames of
 *                  the card's warm-up on (as many a frame as fit in PREFETCH_MS); dropPrefetched(pre, keep) (optional) the ones kicked for items that turned out not wanted, deleted
 *   store          localStorage (the record of a finished warm-up)
 *   cardKey(r)     the record's key for a renderer answer (its card and the game's build)
 *   search         the page's query
 *   scene          the small graphic (SPIRAL_SCENE)
 */
export class LoadingScreen {
  constructor(deps) {
    this.d = deps; this.plan = new LoadingPlan(); this.t0 = null; this.frames = 0; this.shownF = 0;
    this.software = false; this.handedOver = false; this.skipped = false; this.doneAt = null; this.item = null; this.queue = null; this.label = '';
    this.results = []; this.canSkip = false; this.recorded = false; this.endedAt = null;
  }
  /** Still on the screen (the app draws it instead of the game). */
  get shown() { return !this.handedOver; }
  /** Everything warmed (the screen may have gone already: a skip leaves the rest to finish behind the game). */
  get finished() { return this.plan.finished; }
  /**
   * One frame's work. now: ms; r: the app's gpuDecide answer this frame (null on the very first frame: the screen is drawn before the first warm-up step, which
   * on a software card builds everything at once). budgetMs: how long the listed items may take this frame (a build without the extension is one item, however long).
   */
  tick(now, r, budgetMs = 6) {
    if (this.t0 === null) this.t0 = now;
    this.frames++;
    if (r) {
      // (the processor draws the worlds: RENDERER on SOFTWARE, or a card that could not be used; 'preparing' is the card's warm-up under way)
      const softwareNow = r.path !== 'gpu' && r.reason !== 'preparing';
      if (!this.plan.warm.final) this.software = softwareNow && (this.d.warmState().state === 'idle');
      this.plan.setWarm(this.d.warmState(), this.software);
      if (!this.plan.itemsKnown) this.plan.expect(this.d.list.filter((it) => it.wanted({ renderer: { path: 'gpu', softwareGpu: !!r.softwareGpu }, search: this.d.search || '' })).length);
      // (the items' programs kicked from the card's first warm-up frames on, while the card's own passes build: the browser builds them all side by side, and an item's turn then finds them
      // built. They used to be kicked only once the card's warm-up was over, one a frame, so they built after it: round 3, docs/engine/d3d-shaders.md. As wanted on the card: the warm-up's answer is
      // 'preparing' until it is done)
      if (!this.preQ && this.d.prefetchItem && !softwareNow && !this.plan.itemsKnown) {
        const envPre = { renderer: { path: 'gpu', softwareGpu: !!r.softwareGpu }, search: this.d.search || '' };
        this.pre = new Map(); this.envPre = envPre;
        this.preQ = this.d.list.filter((it) => { try { return it.wanted(envPre); } catch { return false; } });
      }
      if (this.preQ && !this.plan.itemsKnown) this.prefetchSome(this.envPre, PREFETCH_MS);
      if (this.plan.warm.final && !this.plan.itemsKnown) {
        const env = { renderer: r, search: this.d.search || '' };
        this.queue = this.d.list.filter((it) => { try { return it.wanted(env); } catch { return false; } });
        this.plan.setItems(this.queue.map((it) => it.id));
        this.env = env;
        if (!this.pre) this.pre = new Map();
        if (this.d.dropPrefetched) this.d.dropPrefetched(this.pre, new Set(this.queue)); // (kicked for an item not wanted after all: a pass the warm-up left on the processor)
        this.preQ = this.preQ ? this.preQ.filter((it) => this.queue.includes(it) && it !== this.queue[0]) : this.queue.slice(1); // (the items after the first, kicked early: docs/engine/d3d-shaders.md)
        if (!this.canSkip && !this.software) this.canSkip = wasWarmed(this.d.store, this.d.cardKey(r));
      }
      if (this.plan.itemsKnown) this.stepItems(now, budgetMs);
      if (!this.plan.warm.final && !this.canSkip && r.gpu) this.canSkip = wasWarmed(this.d.store, this.d.cardKey(r));
      if (!this.plan.warm.final) { const w = this.d.warmState(); this.label = w.label ? `SHADERS · ${String(w.label).toUpperCase()}` : 'SHADERS'; }
    }
    if (this.plan.finished && this.doneAt === null) { this.doneAt = now; this.record(r); }
    // the bar shown eases toward the work done, never past it
    const f = this.plan.fraction;
    this.shownF = this.shownF < f ? Math.min(f, this.shownF + Math.max(0.004, (f - this.shownF) * 0.25)) : f;
    if (!this.handedOver && this.doneAt !== null) {
      const min = this.software ? MIN_MS.software : MIN_MS.card;
      if (now - this.t0 >= min && now - this.doneAt >= HOLD_MS) { this.handedOver = true; this.endedAt = now; }
    }
  }
  /** The listed items, stepped within the frame's budget: an item's yield (a build being polled) gives the frame back. */
  stepItems(now, budgetMs) {
    const t0 = this.d.clock ? this.d.clock() : now;
    this.prefetchSome(this.env, PREFETCH_MS);
    for (let guard = 0; guard < 64; guard++) {
      if (!this.item) {
        const next = this.queue.shift();
        if (!next) return;
        this.item = { it: next, gen: this.d.warmItem(next, this.env, { pre: this.pre }), t0: this.d.clock ? this.d.clock() : now };
        this.label = `${next.kind === 'tables' ? 'TABLES' : 'SHADERS'} · ${next.name}`;
      }
      let step;
      try { step = this.item.gen.next(); } catch { step = { done: true, value: 'failed' }; }
      if (!step.done) return; // (polling a build: the frame back)
      const ms = (this.d.clock ? this.d.clock() : now) - this.item.t0;
      this.results.push({ id: this.item.it.id, result: step.value || 'done', ms: Math.round(ms * 10) / 10, at: Math.round(this.item.t0 - (this.t0 ?? this.item.t0)) }); // (at: when it began, ms after the screen came up)
      this.plan.finish(this.item.it.id, step.value || 'done');
      this.item = null;
      if (this.d.clock && this.d.clock() - t0 >= budgetMs) return;
      if (!this.d.clock) return; // (no clock: an item a frame)
    }
  }
  /** Items' programs kicked ahead of their turns: at least one a frame, more while the frame's PREFETCH_MS last (with no clock, one). Only items still to come (one done or in hand kicks nothing). */
  prefetchSome(env, budgetMs) {
    if (!this.d.prefetchItem || !this.preQ) return;
    const t0 = this.d.clock ? this.d.clock() : 0;
    while (this.preQ.length) {
      const it = this.preQ.shift();
      if (!this.queue || this.queue.includes(it)) this.d.prefetchItem(it, env, this.pre);
      if (!this.d.clock || this.d.clock() - t0 >= budgetMs) return;
    }
  }
  /** A finished warm-up noted for this card and build (not on the processor: there is nothing to skip). */
  record(r) {
    if (this.recorded || this.software || !r || !this.d.store) return;
    this.recorded = true;
    try { this.d.store.setItem(RECORD_KEY, JSON.stringify({ key: this.d.cardKey(r), done: true, ms: Math.round(this.doneAt - this.t0), at: Date.now() })); } catch { /* no storage: never skippable */ }
  }
  /** A or START (or Enter, Space, Escape): the screen goes now if it may (a warm-up that ran to its end before); the rest goes on behind the game. True if it went. */
  skip(now) {
    if (this.handedOver || !this.canSkip) return false;
    this.handedOver = true; this.skipped = true; this.endedAt = now ?? null;
    return true;
  }
  /** What the screen shows. */
  view() {
    const p = this.plan;
    return { fraction: this.shownF, label: this.label, count: `${p.unitsDone}/${p.units}`, software: this.software, canSkip: this.canSkip, ending: p.finished && this.shownF >= 1 };
  }
  draw(ctx, W, H, now) { drawLoading(ctx, this.view(), W, H, Math.max(0, (now - (this.t0 ?? now)) / 1000), this.scene === undefined ? (this.d.scene === undefined ? SPIRAL_SCENE : this.d.scene) : this.scene); }
  /** What it did (the probe tools, the diagnostics): ms on the screen, the warm-up's units, each item's result and time. */
  report() {
    return { shownMs: this.t0 === null ? 0 : Math.round((this.endedAt ?? this.doneAt ?? this.t0) - this.t0), finishedMs: this.doneAt === null ? null : Math.round(this.doneAt - this.t0), frames: this.frames,
      software: this.software, skipped: this.skipped, canSkip: this.canSkip, warm: { ...this.plan.warm }, items: this.results.slice(), units: this.plan.units, done: this.plan.unitsDone };
  }
}

/** Whether the game shows the loading screen: in the game (not ?wanderer), unless the tools' ?skipmenu asks to go straight aboard; ?loading=1 asks for it anyway, ?loading=0 never. */
export function loadingWanted({ game, search = '' }) {
  if (/[?&]loading=0\b/.test(search)) return false;
  if (/[?&]loading=1\b/.test(search)) return true;
  return !!game && !/[?&]skipmenu\b/.test(search);
}
