// The ANGLE backend as the page sees it (the desktop build's electron/backend.js decides; this reads, shows and reports). Pure helpers, no DOM:
// the backend named in a renderer string, the DEVELOPER page's GRAPHICS BACKEND line and pick, and the reports the page sends the shell
// (no WebGL2, a context that would not be made, the warm-up's end) through platform.gpuBackend.report (a no-op in a browser).

/** The ANGLE backend named in a WebGL renderer string ("ANGLE (NVIDIA, ... Direct3D11 ..., D3D11)"), or '' when it names none. */
export function angleBackendOf(renderer) {
  const s = String(renderer || '');
  if (/swiftshader/i.test(s)) return 'SwiftShader';
  if (/d3d11on12|direct3d12|d3d12/i.test(s)) return 'D3D11on12';
  if (/direct3d11|d3d11/i.test(s)) return 'D3D11';
  if (/opengl/i.test(s)) return 'OpenGL';
  if (/vulkan/i.test(s)) return 'Vulkan';
  if (/metal/i.test(s)) return 'Metal';
  return '';
}

/** A backend's name as the menus say it (capitals: the pixel font has them). */
export const BACKEND_NAMES = { auto: 'AUTO', gl: 'OPENGL', d3d11: 'D3D11', d3d11on12: 'D3D11ON12', vulkan: 'VULKAN', swiftshader: 'SOFTWARE', default: 'DEFAULT' };
export const backendName = (b) => BACKEND_NAMES[b] || String(b || '').toUpperCase();

/** The GRAPHICS BACKEND line from the shell's status ({ current, source, applies, pinned, next, vendor, options }) and the backend the card says it runs on. */
export function backendLine(status, card = '') {
  if (!status) return 'GRAPHICS BACKEND: THE BROWSER CHOOSES (DESKTOP BUILD ONLY)';
  const used = card ? card.toUpperCase() : backendName(status.current);
  if (!status.applies && !status.pinned) return `GRAPHICS BACKEND: ${used} (THIS SYSTEM'S OWN: A PICK IS FOR WINDOWS)`;
  const pick = status.pinned ? backendName(status.pinned) : 'AUTO';
  const again = (status.pinned || status.next || status.current) !== status.current && !(status.pinned == null && status.next === status.current);
  return `BACKEND ${used}, PICK ${pick}${again ? `: ${backendName(status.pinned || status.next)} AFTER A RESTART` : ''}`;
}

/** The next pick when the row is pressed: auto, then each backend in the status's list, then round to auto. */
export function nextPick(status) {
  const opts = (status && status.options) || ['auto'];
  const cur = status && status.pinned ? status.pinned : 'auto';
  const i = opts.indexOf(cur);
  return opts[(i + 1) % opts.length];
}

/** Tell the shell how the card went; never throws. kind: 'no-webgl2' | 'context-error' | 'warm'. */
export function reportGpu(platform, kind, detail) {
  try { if (platform && platform.gpuBackend && typeof platform.gpuBackend.report === 'function') platform.gpuBackend.report(kind, detail); } catch { /* a courtesy */ }
}
let sharedPlatform = null;
/** The platform the game runs on, handed over once at start (so the card's code, which has none of its own, can report). */
export function setReportPlatform(p) { sharedPlatform = p || null; }
export const report = (kind, detail) => reportGpu(sharedPlatform, kind, detail);
