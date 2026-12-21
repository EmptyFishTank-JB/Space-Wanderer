// The GPU passes a card could not prepare, and what the game says about them. A card that cannot build ONE pass in reasonable time (the near sea's eleven 90,000-character shaders on Windows' Direct3D
// compiler) used to take the whole GPU down with it (the watchdog gave up, the card was distrusted, the next start was on SOFTWARE). Now each warm-up step has a feature of its own (context.js onWarm);
// a step that is too slow, that throws or that blocks the page is "skipped": that pass stays on the processor (which has every pass as its fallback) and the rest run on the card. The skip is kept
// per card (its renderer string) and per shader build (a hash), so the next start does not try to build the pass again, and a new version of the game (a changed shader) tries it afresh.
// Pure apart from the storage it is given (localStorage by default); importable in Node. tests/gpu-skips.test.mjs.

export const SKIPS_KEY = 'space-wanderer.gpuSkips';
/** Why a pass was skipped: 'slow' (its own time budget ran out: its parallel builds were abandoned), 'blocked' (one step held the page past the step limit), 'error' (it threw or would not build), 'budget' (the whole warm-up's time ran out before its turn). */
export const SKIP_WHY = ['slow', 'blocked', 'error', 'budget'];

/** What each feature is called on screen (the options' note), by its warm-up label. A label with no name is shown as its own, in capitals. */
export const FEATURE_NAMES = {
  compose: 'THE FRAME', post: 'POST EFFECTS', rings: 'RINGS', worlds: 'WORLDS', hole: 'BLACK HOLES', giant: 'GIANTS', air: 'AIR', last: 'LAST PARTS',
  models: 'MODELS', ocean: 'OCEANS', sea: 'SEA', 'sea clouds': 'NEAR CLOUDS', 'sea storm': 'STORMS', overlays: 'OVERLAYS', fx: 'EFFECTS', ground: 'GROUND', under: 'UNDER WATER',
};
export const featureName = (f) => FEATURE_NAMES[f] || String(f || '').toUpperCase();
/** What a reason is called in the note. */
export const WHY_NOTES = { slow: 'TOO SLOW TO PREPARE', blocked: 'TOO SLOW TO PREPARE', error: 'WOULD NOT BUILD HERE', budget: 'NO TIME LEFT TO PREPARE' };

/** A short hash of a string (FNV-1a, 32 bits, hex): the shader build's identity in a skip's record. */
export function hashText(s) {
  let h = 0x811c9dc5;
  const t = String(s);
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

const storageOf = (st) => st || (typeof globalThis !== 'undefined' ? globalThis.localStorage : null) || null;

/** The stored record: { cards: { [renderer]: { [feature]: { hash, why, ms, at } } } }. Never throws; a record that does not parse is empty. */
export function readSkips(st) {
  try {
    const s = storageOf(st);
    const j = s ? JSON.parse(s.getItem(SKIPS_KEY) || 'null') : null;
    if (j && typeof j === 'object' && j.cards && typeof j.cards === 'object') return j;
  } catch { /* no storage, or it does not parse */ }
  return { cards: {} };
}
function writeSkips(rec, st) {
  try { const s = storageOf(st); if (s) s.setItem(SKIPS_KEY, JSON.stringify(rec)); return !!s; } catch { return false; }
}

/** The kept skip of a feature on a card for this shader build, or null (another build's, a card's other name, none). */
export function skipFor(renderer, feature, hash, st) {
  const e = (readSkips(st).cards[renderer] || {})[feature];
  return e && e.hash === hash ? e : null;
}
/** Keep a skip ({ why, ms }) for a feature on a card and shader build. Returns whether it was stored. */
export function storeSkip(renderer, feature, hash, info, st) {
  const rec = readSkips(st);
  (rec.cards[renderer] = rec.cards[renderer] || {})[feature] = { hash, why: info.why, ms: Math.round(info.ms || 0), at: Date.now() };
  // (a few cards at most: a machine that changes its card name is kept to its last eight)
  const names = Object.keys(rec.cards);
  if (names.length > 8) for (const k of names.slice(0, names.length - 8)) delete rec.cards[k];
  return writeSkips(rec, st);
}
/** Forget the kept skips (all cards', or one card's, or one feature's on it). Returns how many entries went. */
export function clearSkips(st, renderer = null, feature = null) {
  const rec = readSkips(st);
  let n = 0;
  for (const card of Object.keys(rec.cards)) {
    if (renderer && card !== renderer) continue;
    for (const f of Object.keys(rec.cards[card])) if (!feature || f === feature) { delete rec.cards[card][f]; n++; }
    if (!Object.keys(rec.cards[card]).length) delete rec.cards[card];
  }
  if (n) writeSkips(rec, st);
  return n;
}

/**
 * The note's tail for a list of skipped passes ([{ feature, why }]): `SEA ON PROCESSOR (TOO SLOW TO PREPARE)`, several grouped by reason:
 * `SEA, GROUND ON PROCESSOR (TOO SLOW TO PREPARE) · MODELS ON PROCESSOR (WOULD NOT BUILD HERE)`. Empty for none. It is two lines of the options screen at most (max characters): a longer one is shortened
 * to the names, then to a count (DEVELOPER, GPU DIAGNOSTICS has the whole list).
 */
export function skippedNote(list, max = 78) {
  if (!list || !list.length) return '';
  const groups = new Map(), all = [];
  for (const s of list) { const t = WHY_NOTES[s.why] || WHY_NOTES.slow; if (!groups.has(t)) groups.set(t, []); const n = featureName(s.feature); if (!groups.get(t).includes(n)) groups.get(t).push(n); if (!all.includes(n)) all.push(n); }
  const full = [...groups].map(([t, names]) => `${names.join(', ')} ON PROCESSOR (${t})`).join(' · ');
  if (full.length <= max) return full;
  const names = `${all.join(', ')} ON PROCESSOR`;
  return names.length <= max ? names : `${all.length} PASSES ON PROCESSOR (SEE THE DIAGNOSTICS)`;
}
