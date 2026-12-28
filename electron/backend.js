// Which ANGLE backend the desktop build asks Chromium for, and what to do when one fails. Pure logic (no Electron): main.js reads the settings file
// synchronously at startup (the switch must be set before app.ready), and calls these to choose, to record a failure and to find the next backend.
//
//   Windows default: gl (ANGLE on OpenGL 4.5, the card driver's own GLSL compiler; the Direct3D FXC compiler chokes on the game's huge shaders).
//   Fallback chain, per machine: gl -> d3d11 -> swiftshader (software). A failed backend is recorded; the next start uses the next one.
//   Precedence: SW_SOFTWARE_GL, SW_ANGLE (env), --angle=<name> (launch option), the settings file's `pinned` (the DEVELOPER page's pick), the file's `backend` (the chain), the default.
//   Linux and macOS are unchanged: the chain and the file are not used there (only an explicit env or launch option is followed).
//
// The settings file, <userData>/gpu-backend.json: { backend, pinned, triedAt, failures, proven, vendor, lastFailure }
//   backend: the backend the chain stands at (null = the default); pinned: the player's own pick (null = automatic);
//   triedAt: { name: ISO time } when each backend last started; failures: { name: count }; proven: { name: true } a backend that measured well;
//   vendor: 'nvidia' | 'amd' | 'intel' | 'other' (from app.getGPUInfo), lastFailure: { backend, reason, at }.
'use strict';

const CHAIN = ['gl', 'd3d11', 'swiftshader'];
/** What the launch option, the env var and the DEVELOPER page may name. */
const CHOICES = ['gl', 'd3d11', 'd3d11on12', 'vulkan', 'swiftshader'];
const DEFAULT_BACKEND = 'gl';
/** A pinned backend that failed this many times is no longer followed (so a bad pick cannot trap the player in a crash loop). */
const PIN_LIMIT = 2;
/** A crash within this long of starting is a failed start: the next backend is recorded and the app relaunches once. */
const STARTUP_MS = 90000;
/** The GPU warm-up on OpenGL measured badly for a non-NVIDIA card when it took this long (the NVIDIA run on ANGLE/GL took 20.7 s) or left a pass on the processor. */
const SLOW_WARM_MS = 60000;

const ALIASES = { software: 'swiftshader', opengl: 'gl', d3d11on12: 'd3d11on12', direct3d11: 'd3d11', d3d: 'd3d11' };
/** A backend name as ANGLE wants it, or null. strict: only the names the game knows. */
function normalize(name, strict = true) {
  const s = String(name == null ? '' : name).trim().toLowerCase();
  if (!s) return null;
  const n = ALIASES[s] || s;
  if (CHOICES.includes(n)) return n;
  return !strict && /^[a-z0-9_-]{1,24}$/.test(n) ? n : null; // (an env var may name a backend this list lacks: it is passed on, as before)
}

const emptyState = () => ({ backend: null, pinned: null, triedAt: {}, failures: {}, proven: {}, vendor: null, lastFailure: null });
const obj = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
/** Whatever was in the file, as a good state (never throws). */
function sanitize(raw) {
  const r = obj(raw), s = emptyState();
  s.backend = normalize(r.backend); s.pinned = normalize(r.pinned);
  for (const [k, v] of Object.entries(obj(r.triedAt))) if (normalize(k) && typeof v === 'string') s.triedAt[normalize(k)] = v.slice(0, 40);
  for (const [k, v] of Object.entries(obj(r.failures))) if (normalize(k) && Number.isFinite(v) && v > 0) s.failures[normalize(k)] = Math.min(99, v | 0);
  for (const [k, v] of Object.entries(obj(r.proven))) if (normalize(k) && v) s.proven[normalize(k)] = true;
  s.vendor = ['nvidia', 'amd', 'intel', 'other'].includes(r.vendor) ? r.vendor : null;
  const lf = obj(r.lastFailure);
  if (normalize(lf.backend)) s.lastFailure = { backend: normalize(lf.backend), reason: String(lf.reason || '').slice(0, 120), at: String(lf.at || '').slice(0, 40) };
  return s;
}

/** The value of --angle=<name> (or --angle <name>) in an argument list, or ''. */
function argOf(argv) {
  const a = Array.isArray(argv) ? argv : [];
  for (let i = 0; i < a.length; i++) {
    const x = String(a[i]);
    if (x.startsWith('--angle=')) return x.slice(8);
    if (x === '--angle' && i + 1 < a.length) return String(a[i + 1]);
  }
  return '';
}

/**
 * The backend for this start. Returns { backend (null: leave ANGLE's own default), source, auto (the chain chose it, so a failure is recorded against it) }.
 * source: 'env-software', 'env', 'arg', 'platform', 'pinned', 'file', 'default'.
 */
function chooseBackend({ platform = process.platform, env = {}, argv = [], state = null } = {}) {
  if (env.SW_SOFTWARE_GL) return { backend: 'swiftshader', source: 'env-software', auto: false };
  const e = normalize(env.SW_ANGLE, false);
  if (e) return { backend: e, source: 'env', auto: false };
  const a = normalize(argOf(argv), false);
  if (a) return { backend: a, source: 'arg', auto: false };
  if (platform !== 'win32') return { backend: null, source: 'platform', auto: false };
  const s = sanitize(state);
  if (s.pinned && (s.failures[s.pinned] || 0) < PIN_LIMIT) return { backend: s.pinned, source: 'pinned', auto: false };
  if (s.backend) return { backend: s.backend, source: 'file', auto: true };
  return { backend: DEFAULT_BACKEND, source: 'default', auto: true };
}

/** The command-line switches for a backend: a list of [name, value]. swiftshader is ANGLE's own software Vulkan (what SW_SOFTWARE_GL always did). */
function switchesFor(backend) {
  if (!backend) return [];
  if (backend === 'swiftshader') return [['use-gl', 'angle'], ['use-angle', 'swiftshader'], ['enable-unsafe-swiftshader', null]];
  return [['use-angle', backend]];
}

/** The backend after `current` on the chain that has not failed, or null at the end. A backend off the chain (d3d11on12, vulkan) goes back to the chain's start. */
function nextBackend(current, state) {
  const s = sanitize(state), at = CHAIN.indexOf(current);
  for (let i = at + 1; i < CHAIN.length; i++) if (!s.failures[CHAIN[i]]) return CHAIN[i];
  if (at < 0) for (const c of CHAIN) if (c !== current && !s.failures[c]) return c;
  return null;
}

/**
 * A backend failed (reason: 'gpu-crash', 'no-webgl2', 'context-error', 'hang', 'slow'...). Returns { state, next }: the state with the failure counted and the chain moved on
 * (null `next` = nothing left to try: the chain stays at software). `auto` false (an override or a pin) counts the failure but does not move the chain.
 */
function recordFailure(state, backend, reason, nowIso, auto = true) {
  const s = sanitize(state);
  s.failures[backend] = (s.failures[backend] || 0) + 1;
  delete s.proven[backend];
  s.lastFailure = { backend, reason: String(reason || '').slice(0, 120), at: String(nowIso || '') };
  let next = null;
  if (auto) {
    const standing = s.backend || DEFAULT_BACKEND;
    if (standing === backend) { next = nextBackend(backend, s); s.backend = next || 'swiftshader'; } // (a late report about a backend the chain has left moves nothing)
  }
  return { state: s, next };
}

/** A backend started and ran well: the time is kept, its failure count forgiven (a driver update, a one-off crash). */
function recordSuccess(state, backend, nowIso, proven = false) {
  const s = sanitize(state);
  s.triedAt[backend] = String(nowIso || '');
  delete s.failures[backend];
  if (proven) s.proven[backend] = true;
  return s;
}
/** A backend was started (before it is known to work). */
function recordStart(state, backend, nowIso) {
  const s = sanitize(state);
  if (backend) s.triedAt[backend] = String(nowIso || '');
  return s;
}

/** 'nvidia' | 'amd' | 'intel' | 'other' | null from app.getGPUInfo('basic') (its gpuDevice list: the active device, else the first). */
function vendorOf(info) {
  const devs = info && Array.isArray(info.gpuDevice) ? info.gpuDevice : [];
  const d = devs.find((x) => x && x.active) || devs[0];
  if (!d) return null;
  const id = Number(d.vendorId);
  if (id === 0x10de) return 'nvidia';
  if (id === 0x1002 || id === 0x1022) return 'amd';
  if (id === 0x8086) return 'intel';
  const t = String(d.vendorString || d.deviceString || '').toLowerCase();
  if (/nvidia/.test(t)) return 'nvidia';
  if (/amd|ati|radeon/.test(t)) return 'amd';
  if (/intel/.test(t)) return 'intel';
  return 'other';
}

/** The vendor rule: OpenGL is kept for NVIDIA; on any other card the first run on gl is a trial (its warm-up is measured) until it is proven. */
function glOnTrial(state, vendor) {
  const s = sanitize(state), v = vendor || s.vendor;
  return !!v && v !== 'nvidia' && !s.proven.gl;
}
/** The page's warm-up report { ms, skipped (passes left on the processor), software (the card was a software one) } judged: { bad, reason }. NVIDIA is judged on nothing but a software fallback. */
function judgeWarm(report, vendor) {
  const r = obj(report);
  if (r.software) return { bad: true, reason: 'the warm-up ended on a software card' };
  if (vendor === 'nvidia') return { bad: false, reason: '' };
  if (Number(r.skipped) > 0) return { bad: true, reason: `${r.skipped} GPU pass${r.skipped === 1 ? '' : 'es'} left on the processor` };
  if (Number(r.ms) > SLOW_WARM_MS) return { bad: true, reason: `the warm-up took ${Math.round(r.ms / 1000)} s` };
  return { bad: false, reason: '' };
}
/** Whether a crash at `at` of a run begun at `startedAt` is a failed start that relaunches (once: `relaunched`), given the backend to relaunch on. */
function shouldRelaunch({ now, startedAt, relaunched, next }) {
  return !!next && !relaunched && now - startedAt < STARTUP_MS;
}

/** The DEVELOPER page's pick ('auto' clears it): the state with `pinned` set, the failures of the picked backend forgotten (a deliberate retry). Returns the state, or null for a name not known. */
function pick(state, name) {
  const s = sanitize(state);
  if (String(name) === 'auto') { s.pinned = null; return s; }
  const n = normalize(name);
  if (!n) return null;
  s.pinned = n; delete s.failures[n];
  return s;
}

const fileOf = (path, userData) => path.join(userData, 'gpu-backend.json');
/** Read the settings file (synchronously: before app.ready). A missing or broken file is an empty state. */
function loadState(fs, file) {
  try { return sanitize(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { return emptyState(); }
}
/** Write it (a temporary file, then a rename). Returns whether it was written. */
function saveState(fs, file, state) {
  try { fs.writeFileSync(file + '.tmp', JSON.stringify(sanitize(state), null, 2)); fs.renameSync(file + '.tmp', file); return true; } catch { return false; }
}

/** A page's process that died is loaded again at most once in this long (ms): one that dies again at once is left, so it cannot loop. */
const PAGE_RELOAD_MS = 120000;
/**
 * What to do when the page's process is gone (webContents 'render-process-gone': docs/crash-memory/README.md): { reload, url } or { reload: false, why }.
 * A clean exit, a hang being rescued already, a screenshot run or a second death within PAGE_RELOAD_MS is not reloaded; else the game is loaded again with
 * ?pagecrash=<reason> (src/main.js says why), back at the menu with the last save.
 */
function pageGoneAction(reason, lastReload, now, o = {}) {
  const why = String(reason || 'gone').replace(/[^a-z-]/g, '') || 'gone';
  if (why === 'clean-exit') return { reload: false, why: 'clean exit' };
  if (o.hang || o.shot) return { reload: false, why: o.hang ? 'the hang rescue reloads it' : 'a screenshot run' };
  if (lastReload && now - lastReload < PAGE_RELOAD_MS) return { reload: false, why: 'gone again within two minutes' };
  return { reload: true, url: `app://game/index.html?pagecrash=${why}` };
}

module.exports = { PAGE_RELOAD_MS, pageGoneAction, CHAIN, CHOICES, DEFAULT_BACKEND, PIN_LIMIT, STARTUP_MS, SLOW_WARM_MS, normalize, emptyState, sanitize, argOf, chooseBackend, switchesFor, nextBackend, recordFailure, recordSuccess, recordStart, vendorOf, glOnTrial, judgeWarm, shouldRelaunch, pick, fileOf, loadState, saveState };
