// When a pass asks the card whether it went wrong. gl.getError() waits for the GPU process to answer, so asked after every
// pass of every frame it was about a ninth of the frame's own time (profiled at the survey helm). A pass is asked only for
// its first few draws after it is made (a new pass object: a new card, or the card back after a loss) or changed (a new
// frame size, a part of it drawn for the first time: the `key`), and again after it was found wrong. ?glcheck=1 (or
// setGlCheck(true), for tests) asks every time.
//
// Kept whatever the setting: a lost card is reported at once (isContextLost is answered without waiting), so the frame is
// still poisoned and drawn again on the processor, and a pass whose shader would not build is still found by its warm().
// What is given up: an error that first appears in a pass long after it was checked is not seen. It stays on the context
// (errors are sticky) until the next check, which may be another pass's: hence drainGl() before a one-time check.

/** How many draws of a pass (and of each `key` of it) are checked. */
export const GL_CHECK_DRAWS = 8;
const CONTEXT_LOST = 0x9242;
/** Past this many keys a pass's counts start over (a render scale that keeps changing). */
const KEYS_MAX = 64;
/**
 * A pass's clean asks over all its keys together: past this many it is not asked again (a new key included) until an error is found in it or ?glcheck=1 says so.
 * A key made of something that changes from frame to frame (a box's size in a climb, a count of models met) would otherwise ask about every frame (the readback hunt,
 * tools/readback-hunt.mjs, found the terrain's and the ground's passes asking all through a descent).
 */
export const GL_CHECK_BUDGET = 64;
let totals = new WeakMap();
let forced = null; // setGlCheck's; null: the address says
let asked = null; // ?glcheck=1, read once
let counts = new WeakMap();
/** How many times the card was asked, and how many times it wasn't (for the tests and the measurements). */
export const glCheckStats = { asked: 0, skipped: 0 };

const flag = () => (asked ??= typeof location !== 'undefined' && /[?&]glcheck=1\b/.test(location.search || ''));
/** Every draw checked (true), only the first ones (false), or as the address says (null). */
export function setGlCheck(on) { forced = on == null ? null : !!on; }
/** Every pass checks its first draws again. */
export function resetGlCheck() { counts = new WeakMap(); totals = new WeakMap(); asked = null; glCheckStats.asked = 0; glCheckStats.skipped = 0; }

/**
 * gl.getError() after a pass's draw, where it is due: `owner` the pass object, `key` what it is drawing as (its frame's size,
 * the parts it has this time). NO_ERROR, without asking, where it isn't due; CONTEXT_LOST_WEBGL where the card is lost.
 */
export function glError(owner, gl, key = '') {
  if (gl.isContextLost()) return CONTEXT_LOST;
  let seen = counts.get(owner);
  if (!seen) counts.set(owner, (seen = new Map()));
  const n = seen.get(key) || 0, total = totals.get(owner) || 0;
  if ((n >= GL_CHECK_DRAWS || total >= GL_CHECK_BUDGET) && !(forced ?? flag())) { glCheckStats.skipped++; return gl.NO_ERROR; }
  if (seen.size >= KEYS_MAX && !seen.has(key)) seen.clear();
  glCheckStats.asked++;
  const err = gl.getError();
  seen.set(key, err === gl.NO_ERROR ? n + 1 : 0);
  totals.set(owner, err === gl.NO_ERROR ? total + 1 : 0);
  // (an error found: the other flags left on the context let go with it. A context keeps one flag per kind of error, and the browser's own checks and the driver's can each hold one, so a
  // single fault could fail this pass and then the next pass to ask (the near ground's 1282 and then the frame's readback in the exposure strip, docs/engine/gl-probe.md). Only on an error:
  // a clean check costs what it did.)
  if (err !== gl.NO_ERROR && err !== CONTEXT_LOST) drainGl(gl);
  return err;
}

/** Errors left on the context by draws nobody asked about, let go: before a one-time check (a shader tried) takes them for its own. */
export function drainGl(gl) { for (let i = 0; i < 8 && gl.getError() !== gl.NO_ERROR; i++) if (gl.isContextLost()) return; }
