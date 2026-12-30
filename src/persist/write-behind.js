// The game's saves written between frames. The autosave (every 5 s, and after a purchase, a kill, a drink) turned the career and the flight into JSON and
// wrote them to localStorage inside the frame that asked: a few ms each time with a big career (docs/engine/hitches.md). Here a save is a promise to write:
// the key's newest write is kept (a later save of the same key replaces an earlier one still waiting) and made in an idle period with room for it
// (requestIdleCallback; within IDLE_TIMEOUT_MS whatever happens), so its JSON is the state as it is then, never older than asked.
// Nothing is lost or written over what should not be:
// - a read of the saves (loadProfile, loadFlight, the export) flushes first, so it sees what was saved;
// - a key cleared (clearFlight) or a game put in place of this one (a new career, an import: dropWrites) lets go of what was waiting, so an older
//   write can never land over it;
// - as the page goes (pagehide, or hidden), what is waiting is written at once, and a save asked from then on is written at once too.
// Where there is no requestIdleCallback (Node: the tests) a save is written at once, as before.

/** How long a save may wait for an idle period (ms), and the least room it wants in one (its last cost, at least this). */
export const WRITE = { timeoutMs: 1500, minRoomMs: 2 };

const pending = new Map(); // storage → Map(key → make)
let scheduled = false, hiding = false, lastCost = 0;
const ric = typeof globalThis.requestIdleCallback === 'function' ? globalThis.requestIdleCallback.bind(globalThis) : null;
const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
/** What the writes have done: how many were made, how many were folded into a later one, the longest (ms). For the hitch tool and the tests. */
export const writeStats = { written: 0, folded: 0, worstMs: 0, sync: 0 };

function writeOne(storage, key, make) {
  const t = clock();
  try { storage.setItem(key, make()); } catch { /* private window, or full: as before, quietly */ }
  const ms = clock() - t;
  lastCost = ms; writeStats.written++; writeStats.worstMs = Math.max(writeStats.worstMs, ms);
}

/** A save of `key` in `storage`: make() gives the text, called when it is written. Written at once where saves can't wait (no idle callbacks, the page going). */
export function writeLater(storage, key, make) {
  if (!storage) return;
  if (!ric || hiding) { writeStats.sync++; writeOne(storage, key, make); return; }
  let m = pending.get(storage);
  if (!m) { m = new Map(); pending.set(storage, m); }
  if (m.has(key)) writeStats.folded++;
  m.delete(key); m.set(key, make);
  schedule();
}

function schedule() {
  if (scheduled || !ric) return;
  scheduled = true;
  ric(idle, { timeout: WRITE.timeoutMs });
}
function idle(dl) {
  scheduled = false;
  const room = Math.max(WRITE.minRoomMs, lastCost * 1.2);
  for (const [storage, m] of pending) {
    for (const [key, make] of m) {
      if (!dl.didTimeout && dl.timeRemaining() < room) { schedule(); return; } // (not room enough in this one: the next idle period)
      m.delete(key);
      writeOne(storage, key, make);
    }
    if (!m.size) pending.delete(storage);
  }
}

/** Every save still waiting, written now (before the saves are read). */
export function flushWrites() {
  for (const [storage, m] of pending) for (const [key, make] of m) { m.delete(key); writeOne(storage, key, make); }
  pending.clear();
}
/** The saves still waiting let go of: all of them, or only those of `key` (that key cleared, or this game replaced by another). */
export function dropWrites(key = null) {
  if (key == null) { pending.clear(); return; }
  for (const m of pending.values()) m.delete(key);
}
/** How many saves are waiting (the tests). */
export const pendingWrites = () => { let n = 0; for (const m of pending.values()) n += m.size; return n; };

if (typeof globalThis.addEventListener === 'function') {
  // (capture, and registered as the module loads: before the pilot's own pagehide save, which is then written at once)
  const going = () => { hiding = true; flushWrites(); };
  globalThis.addEventListener('pagehide', going, true);
  globalThis.addEventListener('pageshow', () => { hiding = false; }, true);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushWrites(); }, true);
}
