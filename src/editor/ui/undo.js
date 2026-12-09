// One undo and redo for the page's two histories (the design's, and the texture library's, each kept by
// src/editor/history.js): Ctrl+Z takes back the latest edit whichever it changed. Every edit goes through edit() (or
// a begin/end pair for a drag or a paint stroke), which notes which history took a step. Pure.
import * as H from '../history.js';

export function createUndo(histories) {
  const done = [], undone = [];
  const top = (h) => h.past[h.past.length - 1];
  const r = {
    histories,
    /** fn run as one step of history `name`; its result. Notes the step if one was made. */
    edit(name, label, fn) {
      const h = histories[name], before = top(h);
      const out = H.commit(h, label, fn);
      if (top(h) !== before) { done.push(name); undone.length = 0; }
      return out;
    },
    begin(name, label) { H.begin(histories[name], label); r.openName = name; r.openTop = top(histories[name]); },
    /** Ends a begin: whether a step was made. */
    end() {
      const name = r.openName;
      if (!name) return false;
      const h = histories[name], made = H.end(h) && top(h) !== r.openTop;
      if (!h.open) r.openName = null;
      if (made) { done.push(name); undone.length = 0; }
      return made;
    },
    cancel() { if (r.openName) { H.cancel(histories[r.openName]); r.openName = null; } },
    get open() { return !!r.openName; },
    // Nothing while a drag or a stroke is open (its history can't step yet, and the steps before it are still
    // there); a noted step is dropped only when its history has none left (the oldest gone past the limit).
    undo() {
      while (done.length && !r.openName) {
        const name = done[done.length - 1], h = histories[name];
        if (h.open) return null;
        done.pop();
        if (H.undo(h)) { undone.push(name); return name; }
      }
      return null;
    },
    redo() {
      while (undone.length && !r.openName) {
        const name = undone[undone.length - 1], h = histories[name];
        if (h.open) return null;
        undone.pop();
        if (H.redo(h)) { done.push(name); return name; }
      }
      return null;
    },
    canUndo: () => done.length > 0 && !r.openName,
    canRedo: () => undone.length > 0 && !r.openName,
    undoLabel: () => (done.length ? H.undoLabel(histories[done[done.length - 1]]) : null),
    redoLabel: () => (undone.length ? H.redoLabel(histories[undone[undone.length - 1]]) : null),
    /** A history replaced (another design opened): its steps forgotten here too. */
    replace(name, h) { histories[name] = h; for (const list of [done, undone]) for (let i = list.length - 1; i >= 0; i--) if (list[i] === name) list.splice(i, 1); },
    openName: null, openTop: null,
  };
  return r;
}
