// The card's residency manager (docs/engine/memory.md): every big resource the game keeps on the card registered with a label, its category, its bytes, the
// frame it was last used and a priority, so the page knows what it holds, and lets go of what is far or unused when a category is over its budget.
//
//   residency.add(label, { category, bytes, priority, pinned, idleFrames, evict })  -> a handle: touch() when drawn from, setBytes(b), drop() when its owner frees it
//   residency.frame()        once a frame (src/render/app.js, beside uploadFrame): the frame count moves on and, every few frames, the budgets are enforced
//   residencyReport()        { mb, byCategory, budgetMb, top, evictions, card } for tools/memory-run.mjs and DEVELOPER > GPU DIAGNOSTICS
//
// Categories: 'meshes' (vertex buffers, the models' poly tables), 'textures' (sampled images: atlases, maps), 'targets' (drawn into: render targets).
// A category over its budget lets go of its least recently used entries that may be let go (not pinned, unused for at least MIN_IDLE frames), the lowest
// priority first, then the oldest, a few a frame (evicting is a delete: cheap; making it again is the owner's, through the upload queue, when it is next wanted).
// An entry with `idleFrames` is let go once unused that long whatever the budget (a cache that is cheap to make again: the interior's atlas while flying).
// Nothing used in the last MIN_IDLE frames is ever let go, so the picture is the same frame to frame; with every category under budget, nothing is evicted at all.
//
// The budgets come from the card's memory, which WebGL does not report: estimated from the renderer's name (cardEstimate: a table of common cards), else a safe
// default (2 GB), and the setting (localStorage space-wanderer.vramMb, or ?vram=MB) overrides both. The game takes 60% of it (the browser, the compositor and other
// pages share the card), split 40% meshes, 45% textures, 15% targets.
// Pure: no imports; the owners do the GL calls in their evict callbacks.

export const CATEGORIES = ['meshes', 'textures', 'targets'];
/** The knobs: the game's share of the card, each category's share of that, the least idle frames before anything is let go, evictions a frame, the default card (MB). */
export const RESIDENCY = { share: 0.6, split: { meshes: 0.4, textures: 0.45, targets: 0.15 }, minIdle: 300, perFrame: 4, defaultMb: 2048, every: 15 };

// [pattern, MB]: the first that matches the renderer string wins (ANGLE's "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Ti (0x...) Direct3D11 ...)" and the like)
const TABLE = [
  [/swiftshader|llvmpipe|software/i, 1024],
  [/rtx\s*50 ?90/i, 32768], [/rtx\s*50 ?80/i, 16384], [/rtx\s*50 ?70 ?ti/i, 16384], [/rtx\s*50 ?70/i, 12288], [/rtx\s*50 ?60/i, 8192],
  [/rtx\s*40 ?90/i, 24576], [/rtx\s*40 ?80/i, 16384], [/rtx\s*40 ?70/i, 12288], [/rtx\s*40 ?60 ?ti/i, 8192], [/rtx\s*40 ?60/i, 8192], [/rtx\s*40 ?50/i, 6144],
  [/rtx\s*30 ?90/i, 24576], [/rtx\s*30 ?80 ?ti/i, 12288], [/rtx\s*30 ?80/i, 10240], [/rtx\s*30 ?70/i, 8192], [/rtx\s*30 ?60 ?ti/i, 8192], [/rtx\s*30 ?60/i, 12288], [/rtx\s*30 ?50/i, 8192],
  [/rtx\s*20 ?80 ?ti/i, 11264], [/rtx\s*20 ?80/i, 8192], [/rtx\s*20 ?70/i, 8192], [/rtx\s*20 ?60/i, 6144], [/titan/i, 12288],
  [/gtx\s*16 ?[56]0/i, 6144], [/gtx\s*16 ?50/i, 4096], [/gtx\s*10 ?80 ?ti/i, 11264], [/gtx\s*10 ?[78]0/i, 8192], [/gtx\s*10 ?60/i, 6144], [/gtx\s*10 ?50/i, 4096], [/gtx\s*9[78]0/i, 4096], [/gtx\s*9[56]0/i, 2048],
  [/rx\s*7900\s*xtx/i, 24576], [/rx\s*7900/i, 20480], [/rx\s*7800/i, 16384], [/rx\s*7700/i, 12288], [/rx\s*7600/i, 8192],
  [/rx\s*69[05]0|rx\s*68[05]0/i, 16384], [/rx\s*67[05]0/i, 12288], [/rx\s*66[05]0/i, 8192], [/rx\s*65[05]0|rx\s*64[05]0/i, 4096], [/rx\s*5[67]00/i, 8192], [/rx\s*5500/i, 4096],
  [/rx\s*(vega|590|580|480)/i, 8192], [/rx\s*(570|470)/i, 4096], [/arc.*a7[57]0/i, 8192], [/arc.*a5[0-9]0/i, 8192], [/arc.*a3[0-9]0/i, 6144],
  [/apple\s*m\d\s*(max|ultra)/i, 16384], [/apple\s*m\d\s*pro/i, 8192], [/apple\s*m\d/i, 4096], [/apple/i, 2048],
  [/geforce|quadro|nvidia/i, 4096], [/radeon\s*(rx|pro)/i, 4096], [/intel.*(uhd|iris|hd graphics)|radeon(\(tm\))?\s*graphics|vega\s*\d+\s*graphics/i, 1536],
];
/** The card's memory in MB as best it can be known: { mb, source: 'setting' | 'table' | 'default', renderer }. `setting`: a number of MB (0 or absent: none). */
export function cardEstimate(renderer = lastRenderer, setting = settingMb()) {
  if (setting > 0) return { mb: setting, source: 'setting', renderer };
  for (const [re, mb] of TABLE) if (re.test(renderer || '')) return { mb, source: 'table', renderer };
  return { mb: RESIDENCY.defaultMb, source: 'default', renderer };
}
let lastRenderer = '';
function settingMb() {
  try {
    const q = typeof location !== 'undefined' && /[?&]vram=(\d+)/.exec(location.search || '');
    if (q) return Number(q[1]);
    const v = typeof localStorage !== 'undefined' && Number(localStorage.getItem('space-wanderer.vramMb'));
    return v > 0 ? v : 0;
  } catch { return 0; }
}
/** Each category's budget in bytes for a card of `mb` MB. */
export function budgetsFor(mb) {
  const game = mb * 1048576 * RESIDENCY.share, out = {};
  for (const c of CATEGORIES) out[c] = Math.floor(game * RESIDENCY.split[c]);
  return out;
}

export class Residency {
  constructor(o = {}) {
    this.entries = new Set(); this.frameNo = 0; this.evictions = 0; this.evicted = []; this.seq = 0;
    this.setCard(o.renderer || '', o.mb);
  }
  /** The card: its renderer string (the budgets follow it), or a size in MB. */
  setCard(renderer, mb) {
    if (renderer) lastRenderer = renderer;
    this.card = mb ? { mb, source: 'given', renderer } : cardEstimate(renderer || lastRenderer);
    this.budget = budgetsFor(this.card.mb);
    return this.card;
  }
  /** A resource on the card. o: { category, bytes, priority (lower goes first; default 1), pinned, idleFrames, evict () => void }. Returns its handle. */
  add(label, o = {}) {
    const r = this, e = { id: ++this.seq, label, category: CATEGORIES.includes(o.category) ? o.category : 'textures', bytes: o.bytes || 0, priority: o.priority ?? 1, pinned: !!o.pinned, idleFrames: o.idleFrames || 0, evict: o.evict || null, used: this.frameNo, live: true,
      touch() { e.used = r.frameNo; }, setBytes(b) { e.bytes = b || 0; }, drop() { if (e.live) { e.live = false; r.entries.delete(e); } } };
    this.entries.add(e);
    return e;
  }
  /** Bytes registered in a category (all, if none named). */
  bytes(category) { let b = 0; for (const e of this.entries) if (!category || e.category === category) b += e.bytes; return b; }
  /** A new frame: every RESIDENCY.every frames the budgets (and the idle limits) are enforced. */
  frame() { this.frameNo++; if (this.frameNo % RESIDENCY.every === 0) this.enforce(); }
  /** Whether an entry may be let go now. */
  evictable(e) { return e.live && !e.pinned && e.evict && this.frameNo - e.used >= Math.max(RESIDENCY.minIdle, 1); }
  /** The budgets and the idle limits: what is over goes, the least recently used and lowest priority first, at most RESIDENCY.perFrame. Returns how many went. */
  enforce(max = RESIDENCY.perFrame) {
    let n = 0;
    for (const e of [...this.entries]) if (n < max && e.idleFrames && this.evictable(e) && this.frameNo - e.used >= e.idleFrames) { this.evict(e, 'idle'); n++; }
    for (const c of CATEGORIES) {
      let over = this.bytes(c) - this.budget[c];
      if (over <= 0 || n >= max) continue;
      const cand = [...this.entries].filter((e) => e.category === c && this.evictable(e)).sort((a, b) => a.priority - b.priority || a.used - b.used);
      for (const e of cand) { if (over <= 0 || n >= max) break; over -= e.bytes; this.evict(e, 'budget'); n++; }
    }
    return n;
  }
  evict(e, why) {
    e.live = false; this.entries.delete(e); this.evictions++;
    this.evicted.push({ label: e.label, category: e.category, mb: +(e.bytes / 1048576).toFixed(2), frame: this.frameNo, why }); if (this.evicted.length > 32) this.evicted.shift();
    try { e.evict(); } catch (err) { if (typeof console !== 'undefined') console.warn('residency: an eviction failed', e.label, err); }
  }
  /** Everything let go of (the context lost: the owners make their own again). */
  clear() { this.entries.clear(); }
  report(nTop = 12) {
    const byCategory = {};
    for (const c of CATEGORIES) byCategory[c] = { n: 0, mb: 0 };
    for (const e of this.entries) { const b = byCategory[e.category]; b.n++; b.mb += e.bytes; }
    for (const c of CATEGORIES) byCategory[c].mb = +(byCategory[c].mb / 1048576).toFixed(1);
    const budgetMb = Object.fromEntries(CATEGORIES.map((c) => [c, Math.round(this.budget[c] / 1048576)]));
    // (the top by label: entries of one label summed, a mesh store's hundred meshes as one line)
    const byLabel = new Map();
    for (const e of this.entries) { const k = `${e.category}|${e.label}`; const t = byLabel.get(k) || { label: e.label, category: e.category, n: 0, bytes: 0, pinned: e.pinned, idle: Infinity }; t.n++; t.bytes += e.bytes; t.idle = Math.min(t.idle, this.frameNo - e.used); byLabel.set(k, t); }
    const top = [...byLabel.values()].sort((a, b) => b.bytes - a.bytes).slice(0, nTop).map((t) => ({ label: t.label, category: t.category, n: t.n, mb: +(t.bytes / 1048576).toFixed(2), pinned: t.pinned, idleFrames: t.idle }));
    return { mb: +(this.bytes() / 1048576).toFixed(1), n: this.entries.size, byCategory, budgetMb, card: this.card, frame: this.frameNo, evictions: this.evictions, lastEvicted: this.evicted.slice(-8), top };
  }
}

/** The page's manager (one for the page: a lost and remade card's owners register again). */
export const residency = new Residency();
/** The page's report (tools/memory-run.mjs). */
export const residencyReport = (n) => residency.report(n);
// (bytes a texel of the sized formats the passes use: RGBA8, RGB8, R8, RG8, R8UI, R16F, RG16F, RGBA16F, R32F, RG32F, RGBA32F, R32UI, RGBA32UI, R11G11B10F, DEPTH24, DEPTH32F)
const TEXEL = { 0x8058: 4, 0x8051: 3, 0x8229: 1, 0x822b: 2, 0x8232: 1, 0x822d: 2, 0x822f: 4, 0x881a: 8, 0x822e: 4, 0x8230: 8, 0x8814: 16, 0x8236: 4, 0x8d70: 16, 0x8c3a: 4, 0x81a6: 4, 0x8cac: 4 };
/** An estimate of a texture's bytes: a sized format, its size, layers (or depth) and mip levels (each a quarter of the last). */
export function texBytes(fmt, w, h, layers = 1, levels = 1) {
  let b = 0;
  for (let l = 0; l < levels; l++) b += Math.max(1, w >> l) * Math.max(1, h >> l);
  return b * Math.max(1, layers) * (TEXEL[fmt] || 4);
}
