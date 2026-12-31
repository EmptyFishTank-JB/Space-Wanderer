// Building programs without waiting for them. A browser on Windows builds a WebGL program through ANGLE's Direct3D 11 translation and Microsoft's FXC, which can take seconds to minutes for the
// game's big shaders (the sea's and the clouds' are 80,000 characters with two dozen loops each), and anything that asks for the result (getProgramParameter LINK_STATUS, getUniformLocation,
// getShaderParameter) stops the page until it is there. With KHR_parallel_shader_compile the compile and link calls return at once, the browser builds the programs on its own threads (all of them at
// the same time), and COMPLETION_STATUS_KHR says when one is done without asking for it. So: kick every program of a pass first (kickProgram), give the frame back until programsReady, then ask
// for the results (they are there, nothing waits). Where the extension is missing, programsReady is true at once and the first query waits as it always did. Importable in Node: nothing runs as it loads.
//
// The kicked programs are the ones the passes use (round 3, docs/engine/d3d-shaders.md). Every program the warm-up kicks goes into a pool of its context, keyed by its exact sources; a pass's
// constructor builds through buildProgram, which takes the kicked program with the same sources out of the pool (built by then: the warm-up polled it) instead of compiling and linking the sources
// again. Before, the pass compiled them a second time and counted on the browser's program cache to serve the link at once. That cache is small (Chrome's is about 6 MB, least recently used first out,
// and every program of the warm-up was kicked at its start), and where it missed, the second build was a whole FXC build again with the page stopped on its LINK_STATUS: a pass at a time, the sum of
// their times (the owner's RTX 3060 Ti, Direct3D 11: 98 s on screen for programs that build in 31 s side by side), and on main a build of minutes that froze the page until Windows reset the driver.
// buildProgram never asks about a program the browser has not said is built, unless nothing was kicked for it (a build outside the warm-up: buildStats.cold counts them).

/** KHR_parallel_shader_compile's COMPLETION_STATUS_KHR. */
export const COMPLETION_STATUS_KHR = 0x91b1;

/** Whether this context builds programs on its own threads (and so can be polled): turns the extension on. */
export function parallelBuild(gl) {
  try { return !!gl.getExtension('KHR_parallel_shader_compile'); } catch { return false; }
}

/**
 * A program with its two shaders compiled and linked, not asked about: vs and fs are the final sources (the depth snippet put in). shaders: an array the two shaders are put in, for whoever deletes them
 * (asking the program for them would wait). attribs: attribute names bound to locations 0, 1, ... before the link (the haze's), as the pass binds them.
 */
export function kickProgram(gl, vs, fs, shaders = null, attribs = null) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
    if (shaders) shaders.push(s);
  }
  if (attribs) attribs.forEach((a, i) => gl.bindAttribLocation(p, i, a));
  gl.linkProgram(p);
  return p;
}

/** Whether every program in the list has been built (true where the card cannot tell: asking for the result then waits). */
export function programsReady(gl, programs) {
  if (!parallelBuild(gl)) return true;
  for (const p of programs) if (p && !gl.getProgramParameter(p, COMPLETION_STATUS_KHR)) return false;
  return true;
}

/** A kicked program, once built: it, or a thrown error naming what it was and the compiler's words. lostOk: a lost card's program given back as it is (the pass finds out at its first draw). */
export function finishProgram(gl, p, what, lostOk = false) {
  if (gl.getProgramParameter(p, gl.LINK_STATUS)) return p;
  if (gl.isContextLost()) { if (lostOk) return p; throw new Error(`${what}: the card was lost`); }
  const logs = (gl.getAttachedShaders(p) || []).map((s) => gl.getShaderInfoLog(s)).filter(Boolean);
  throw new Error(`${what}: ${gl.getProgramInfoLog(p) || ''} ${logs.join(' ')}`.trim());
}

// ---- the pool of kicked programs, a context's own: key (the sources) -> entries { p, shaders, taken } in the order kicked
const pools = new WeakMap();
const keyOf = (vs, fs, attribs) => `${attribs && attribs.length ? attribs.join(',') : ''}\u0001${vs}\u0000${fs}`;
const poolOf = (gl) => { let m = pools.get(gl); if (!m) { m = new Map(); pools.set(gl, m); } return m; };
/** How the programs were come by since the page loaded: adopted (a kicked program taken: no build), waited (taken before the browser said it was built: the page waited for it), cold (nothing kicked: built and asked at once). */
export const buildStats = { adopted: 0, waited: 0, cold: 0, coldWhat: [] };
/** For the tests. */
export function resetBuildStatsForTest() { buildStats.adopted = 0; buildStats.waited = 0; buildStats.cold = 0; buildStats.coldWhat.length = 0; }

/**
 * Kick every [vs, fs] (or [vs, fs, attribs]) pair at once, into the context's pool: { programs, shaders, entries }, for programsReady and dropPrograms. The warm-up's early kick of a pass's captured
 * sources (shader-capture.js), the loading screen's of an item's. A pass built while they are in the pool takes them (buildProgram, takeKicked) instead of building its own.
 */
export function kickAll(gl, pairs) {
  const programs = [], shaders = [], entries = [], pool = poolOf(gl);
  for (const [vs, fs, attribs] of pairs) {
    const sh = [], p = kickProgram(gl, vs, fs, sh, attribs || null), e = { p, shaders: sh, taken: false, key: keyOf(vs, fs, attribs) };
    programs.push(p); shaders.push(...sh); entries.push(e);
    const l = pool.get(e.key); if (l) l.push(e); else pool.set(e.key, [e]);
  }
  return { programs, shaders, entries };
}
/** A kicked program with these sources taken out of the pool (the oldest not taken), or null: it is the taker's from now on (dropPrograms leaves it alone). Its shaders are flagged for deletion (they go with it). */
export function takeKicked(gl, vs, fs, attribs = null) {
  const m = pools.get(gl), k = keyOf(vs, fs, attribs), l = m && m.get(k);
  if (!l || !l.length) return null;
  const e = l.shift();
  if (!l.length) m.delete(k);
  e.taken = true;
  for (const s of e.shaders) { try { gl.deleteShader(s); } catch { /* lost: the context's */ } }
  return e.p;
}
// ---- programs given up before the browser built them, kept until it has (retireProgram, sweepRetired)
// Deleting a program whose link is still under way makes ANGLE wait for the link to finish (Program::onDestroy resolves the link first), on the browser's GPU thread: every page's drawing stops for
// the rest of the build, and the page itself at its next query. A pass the warm-up gave up for its time had its programs deleted at once: on main, the near sea's programs left after 60 s of a
// 139 to 345 s Direct3D build, the GPU thread then stopped for the minutes left, and Windows reset the driver (the owner's freeze at RETRY SKIPPED GPU; the same at a first start that skipped the sea).
const retired = []; // { gl, p, shaders }
/** A program (and its shaders) to delete: now if the browser has built it (or cannot say), else once it has (sweepRetired, every frame). */
export function retireProgram(gl, p, shaders = []) {
  if (!p) { for (const s of shaders) { try { gl.deleteShader(s); } catch { /* lost */ } } return; }
  let done = true;
  try { done = gl.isContextLost() || !parallelBuild(gl) || !!gl.getProgramParameter(p, COMPLETION_STATUS_KHR); } catch { done = true; }
  if (!done) { retired.push({ gl, p, shaders: shaders.slice() }); return; }
  try { gl.deleteProgram(p); } catch { /* lost: the context's */ }
  for (const s of shaders) { try { gl.deleteShader(s); } catch { /* lost: the context's */ } }
}
/** The retired programs the browser has built since, deleted (context.js calls it every frame). Returns how many are still waiting. */
export function sweepRetired() {
  for (let i = retired.length - 1; i >= 0; i--) {
    const r = retired[i];
    let done;
    try { done = r.gl.isContextLost() || !!r.gl.getProgramParameter(r.p, COMPLETION_STATUS_KHR); } catch { done = true; }
    if (!done) continue;
    retired.splice(i, 1);
    if (r.gl.isContextLost()) continue; // (gone with its context)
    try { r.gl.deleteProgram(r.p); } catch { /* lost */ }
    for (const s of r.shaders) { try { r.gl.deleteShader(s); } catch { /* lost */ } }
  }
  return retired.length;
}
/** How many retired programs wait for the browser (the tests, the diagnostics). */
export const retiredCount = () => retired.length;

/** The programs and shaders kickAll made, deleted (once built: retireProgram), apart from the ones a pass took (buildProgram, takeKicked): those are its own. */
export function dropPrograms(gl, kicked) {
  if (!kicked) return;
  const m = pools.get(gl);
  if (kicked.entries) {
    for (const e of kicked.entries) {
      if (e.taken) continue;
      e.taken = true; // (gone: never taken after this)
      const l = m && m.get(e.key);
      if (l) { const i = l.indexOf(e); if (i >= 0) l.splice(i, 1); if (!l.length) m.delete(e.key); }
      retireProgram(gl, e.p, e.shaders);
    }
    kicked.entries.length = 0;
  } else { // (programs kicked by hand, not through kickAll: all of them)
    for (const p of kicked.programs) retireProgram(gl, p);
    for (const s of kicked.shaders) { try { gl.deleteShader(s); } catch { /* lost: the context's */ } } // (attached: only flagged, freed with their program)
  }
  kicked.programs.length = 0; kicked.shaders.length = 0;
}
/** How many kicked programs are in a context's pool, not taken (the tests; the warm-up's end leaves none). */
export function pooledCount(gl) { let n = 0; const m = pools.get(gl); if (m) for (const l of m.values()) n += l.length; return n; }

/**
 * A pass's program: vs and fs the final sources (withZ's, withZLean's: as the pass would give them to shaderSource). The kicked program with the same sources if the warm-up kicked one (built by
 * then: no compile, no link, nothing waited for), else compiled and linked here and asked about at once (the only status query on a program the browser has not said is built; buildStats.cold).
 * what: the error's words ("the worlds' shader"); { attribs } names bound to locations 0, 1, ... before the link; { lostOk } a lost card's program given back unbuilt instead of thrown.
 */
export function buildProgram(gl, vs, fs, what, opts = {}) {
  const attribs = opts.attribs || null, lostOk = !!opts.lostOk;
  const kicked = gl.__stub ? null : takeKicked(gl, vs, fs, attribs); // (shader-capture.js's stand-in: nothing kicked there, nothing counted)
  if (kicked) {
    if (parallelBuild(gl) && !gl.getProgramParameter(kicked, COMPLETION_STATUS_KHR)) buildStats.waited++; else buildStats.adopted++;
    return finishProgram(gl, kicked, what, lostOk);
  }
  if (!gl.__stub) { buildStats.cold++; if (buildStats.coldWhat.length < 40) buildStats.coldWhat.push(String(what)); }
  // (the link asked first, then each shader's compile status: by then both are done, so asking waits for nothing more; a card that says a shader did not compile has its words in the error)
  const sh = [], p = finishProgram(gl, kickProgram(gl, vs, fs, sh, attribs), what, lostOk);
  for (const s of sh) if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`${what}: ${gl.getShaderInfoLog(s) || 'a shader would not compile'}`);
  return p;
}
