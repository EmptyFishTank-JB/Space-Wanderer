// The FIELD OF VIEW setting: the 3D views' horizontal lens in degrees (flying in cockpit, chase and free views, the helm and the
// walk views, the rover's cab, racing), kept in the browser like the other video settings (src/render/ui.js). The default is the
// game's own lens, exactly 1.25 rad (71.6 degrees: celestial.js FOV_REF), kept exact so a player who never touches it sees
// nothing change; the slider's steps are every 5 degrees from FOV_MIN to FOV_MAX, and a value between steps shows as the nearest.
// Views that add their own to the lens (the speeder's widening with speed, the free camera's zoom) add it as an OFFSET to this one:
// fovOffset() is the setting's difference from the default, in radians. Pure apart from the one stored number.
const KEY = 'space-wanderer.fov';
export const FOV_MIN = 60, FOV_MAX = 110, FOV_STEP = 5;
/** The default lens: celestial.js FOV_REF (1.25 rad) in degrees, 71.62. */
export const FOV_DEFAULT_RAD = 1.25;
export const FOV_DEFAULT_DEG = (FOV_DEFAULT_RAD * 180) / Math.PI;
const D2R = Math.PI / 180;
let held = null; // degrees, or null for the exact default
const sane = (v) => Number.isFinite(v) && v >= FOV_MIN - 1e-6 && v <= FOV_MAX + 1e-6;
try { const v = parseFloat(globalThis.localStorage && globalThis.localStorage.getItem(KEY)); if (sane(v)) held = Math.abs(v - FOV_DEFAULT_DEG) < 0.05 ? null : v; } catch { /* a private window: the default */ }

/** The setting in degrees (the exact default, 71.62, until it is changed). */
export const fovDeg = () => (held === null ? FOV_DEFAULT_DEG : held);
/** The setting in radians: exactly FOV_DEFAULT_RAD at the default. */
export const fovRad = () => (held === null ? FOV_DEFAULT_RAD : held * D2R);
/** How far the setting is from the default, radians: what a view's own lens effects are added to. 0 at the default. */
export const fovOffset = () => fovRad() - FOV_DEFAULT_RAD;
/** Whether the setting is the default. */
export const fovIsDefault = () => held === null;
/** The step nearest a value, kept in range (what the screen shows: 70 for the default's 71.6). */
export const nearestStep = (v) => Math.max(FOV_MIN, Math.min(FOV_MAX, Math.round(v / FOV_STEP) * FOV_STEP));
/** The setting as the screen shows it: the nearest step, with a note where it is the default. */
export const fovText = () => `${nearestStep(fovDeg())} DEG${held === null ? ' (DEFAULT)' : ''}`;
/** Set the lens in degrees (clamped to FOV_MIN..FOV_MAX; the default's own value, or anything within a twentieth of a degree of it, is the exact default). Kept. Returns the degrees held. */
export function setFovDeg(v) {
  const d = Number.isFinite(+v) ? Math.max(FOV_MIN, Math.min(FOV_MAX, +v)) : FOV_DEFAULT_DEG;
  held = Math.abs(d - FOV_DEFAULT_DEG) < 0.05 ? null : d;
  try { if (globalThis.localStorage) { if (held === null) globalThis.localStorage.removeItem(KEY); else globalThis.localStorage.setItem(KEY, String(held)); } } catch { /* fine */ }
  return fovDeg();
}
/** One step of the slider (d: +1 wider, -1 narrower): to the next step above or below the value (from the default's 71.6: 75 or 70). */
export function stepFov(d) {
  const v = fovDeg(), e = 1e-6;
  return setFovDeg(d > 0 ? Math.floor(v / FOV_STEP + e) * FOV_STEP + FOV_STEP : Math.ceil(v / FOV_STEP - e) * FOV_STEP - FOV_STEP);
}
