// Undo and redo for every edit. The history keeps snapshots of what it watches (a design, a texture library, or any
// plain data), taken in pieces: each top-level field as its JSON text, an array field item by item, an object field
// key by key. A piece that didn't change shares the text of the step before, so a long history of small edits stays
// small. An edit is a call made through commit(h, label, fn), or a begin/end pair around a drag (one step for the
// whole drag, cancel to put it back); an edit that changes nothing leaves no step. Undo and redo put the target back
// in place (the same object, its fields replaced). Pure: no DOM.

/** A history over `target`; at most `limit` steps back. */
export function createHistory(target, { limit = 200 } = {}) {
  return { target, past: [], future: [], limit, open: null, depth: 0, last: snapshot(target, null) };
}

/** The target in pieces of JSON text; pieces equal to `prev`'s share its strings. */
export function snapshot(target, prev) {
  const out = {};
  for (const [k, v] of Object.entries(target)) {
    const was = prev && prev[k];
    if (Array.isArray(v)) {
      const items = v.map((x) => JSON.stringify(x));
      out[k] = { kind: 'array', items: items.map((s, i) => (was && was.kind === 'array' && was.items[i] === s ? was.items[i] : s)) };
    } else if (v && typeof v === 'object') {
      const keys = {};
      for (const [kk, vv] of Object.entries(v)) { const s = JSON.stringify(vv); keys[kk] = was && was.kind === 'object' && was.keys[kk] === s ? was.keys[kk] : s; }
      out[k] = { kind: 'object', keys };
    } else out[k] = { kind: 'value', text: JSON.stringify(v ?? null) };
  }
  return out;
}
const same = (a, b) => {
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    const x = a[k], y = b[k];
    if (!y || x.kind !== y.kind) return false;
    if (x.kind === 'value' && x.text !== y.text) return false;
    if (x.kind === 'array' && (x.items.length !== y.items.length || x.items.some((s, i) => s !== y.items[i]))) return false;
    if (x.kind === 'object') { const a2 = Object.keys(x.keys), b2 = Object.keys(y.keys); if (a2.length !== b2.length || a2.some((kk) => x.keys[kk] !== y.keys[kk])) return false; }
  }
  return true;
};
/** Puts a snapshot back into the target, in place. */
export function restore(target, snap) {
  for (const k of Object.keys(target)) if (!(k in snap)) delete target[k];
  for (const [k, p] of Object.entries(snap)) {
    if (p.kind === 'array') target[k] = p.items.map((s) => JSON.parse(s));
    else if (p.kind === 'object') target[k] = Object.fromEntries(Object.entries(p.keys).map(([kk, s]) => [kk, JSON.parse(s)]));
    else target[k] = JSON.parse(p.text);
  }
}

/** Starts an edit (nested begins make one step). */
export function begin(h, label = 'Edit') {
  // taken afresh (sharing what's unchanged), so a change made outside the history isn't lost by an undo
  if (h.depth++ === 0) { h.last = snapshot(h.target, h.last); h.open = { label, before: h.last }; }
}
/** Ends an edit: one step if anything changed. Whether it made a step. */
export function end(h) {
  if (h.depth === 0) return false;
  if (--h.depth > 0) return false;
  const before = h.open.before, label = h.open.label, now = snapshot(h.target, before);
  h.open = null;
  if (same(before, now)) return false;
  h.past.push({ label, snap: before });
  if (h.past.length > h.limit) h.past.shift();
  h.future = [];
  h.last = now;
  return true;
}
/** Ends an edit by putting everything back as it was when it began (a drag let go of with Escape). */
export function cancel(h) {
  if (!h.open) return;
  restore(h.target, h.open.before);
  h.open = null;
  h.depth = 0;
}
/**
 * One edit: fn(target) run as a step labeled `label`; its result returned. If it throws, or returns { ok: false } (a
 * refusal), the target is put back as it was and no step is left.
 */
export function commit(h, label, fn) {
  begin(h, label);
  let r;
  try { r = fn(h.target); } catch (e) { h.depth = 1; cancel(h); throw e; }
  if (r && r.ok === false && h.depth === 1) { cancel(h); return r; }
  end(h);
  return r;
}
export function undo(h) {
  if (h.open || !h.past.length) return false;
  const step = h.past.pop();
  h.future.push({ label: step.label, snap: h.last });
  restore(h.target, step.snap);
  h.last = step.snap;
  return true;
}
export function redo(h) {
  if (h.open || !h.future.length) return false;
  const step = h.future.pop();
  h.past.push({ label: step.label, snap: h.last });
  restore(h.target, step.snap);
  h.last = step.snap;
  return true;
}
export const canUndo = (h) => !h.open && h.past.length > 0;
export const canRedo = (h) => !h.open && h.future.length > 0;
/** What undo would take back, and what redo would do again (their labels), or null. */
export const undoLabel = (h) => (h.past.length ? h.past[h.past.length - 1].label : null);
export const redoLabel = (h) => (h.future.length ? h.future[h.future.length - 1].label : null);
/** Forget the steps (after loading another design into the same target, say), keeping what's there now. */
export function reset(h) { h.past = []; h.future = []; h.open = null; h.depth = 0; h.last = snapshot(h.target, null); }
