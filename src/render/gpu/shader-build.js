// Building programs without waiting for them. A browser on Windows builds a WebGL program through ANGLE's Direct3D 11 translation and Microsoft's FXC, which can take seconds to minutes for the
// game's big shaders (the sea's and the clouds' are 80,000 characters with two dozen loops each), and anything that asks for the result (getProgramParameter LINK_STATUS, getUniformLocation,
// getShaderParameter) stops the page until it is there. With KHR_parallel_shader_compile the compile and link calls return at once, the browser builds the programs on its own threads (all of them at
// the same time), and COMPLETION_STATUS_KHR says when one is done without asking for it. So: kick every program of a pass first (kickProgram), give the frame back until programsReady, then ask
// for the results (they are there, nothing waits). Where the extension is missing, programsReady is true at once and the first query waits as it always did. Importable in Node: nothing runs as it loads.

/** KHR_parallel_shader_compile's COMPLETION_STATUS_KHR. */
export const COMPLETION_STATUS_KHR = 0x91b1;

/** Whether this context builds programs on its own threads (and so can be polled): turns the extension on. */
export function parallelBuild(gl) {
  try { return !!gl.getExtension('KHR_parallel_shader_compile'); } catch { return false; }
}

/** A program with its two shaders compiled and linked, not asked about: vs and fs are the final sources (the depth snippet put in). shaders: an array the two shaders are put in, for whoever deletes them (asking the program for them would wait). */
export function kickProgram(gl, vs, fs, shaders = null) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
    if (shaders) shaders.push(s);
  }
  gl.linkProgram(p);
  return p;
}

/** Whether every program in the list has been built (true where the card cannot tell: asking for the result then waits). */
export function programsReady(gl, programs) {
  if (!parallelBuild(gl)) return true;
  for (const p of programs) if (p && !gl.getProgramParameter(p, COMPLETION_STATUS_KHR)) return false;
  return true;
}

/** A kicked program, once built: it, or a thrown error naming what it was and the compiler's words. */
export function finishProgram(gl, p, what) {
  if (gl.getProgramParameter(p, gl.LINK_STATUS)) return p;
  if (gl.isContextLost()) throw new Error(`${what}: the card was lost`);
  const logs = (gl.getAttachedShaders(p) || []).map((s) => gl.getShaderInfoLog(s)).filter(Boolean);
  throw new Error(`${what}: ${gl.getProgramInfoLog(p) || ''} ${logs.join(' ')}`.trim());
}

/** Kick every [vs, fs] pair at once: { programs, shaders }, for programsReady and dropPrograms. The loading screen's warm-up of a pass's captured sources (shader-capture.js). */
export function kickAll(gl, pairs) {
  const programs = [], shaders = [];
  for (const [vs, fs] of pairs) programs.push(kickProgram(gl, vs, fs, shaders));
  return { programs, shaders };
}
/** The programs and shaders kickAll made, deleted (their builds stay in the browser's program cache: the pass's own builds of the same sources are found there). */
export function dropPrograms(gl, kicked) {
  if (!kicked) return;
  for (const p of kicked.programs) { try { gl.deleteProgram(p); } catch { /* lost: the context's */ } }
  for (const s of kicked.shaders) { try { gl.deleteShader(s); } catch { /* lost: the context's */ } }
  kicked.programs.length = 0; kicked.shaders.length = 0;
}
