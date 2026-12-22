// The UI's own layer: drawn over the picture ON THE PICTURE'S OWN PIXEL GRID (docs/hud/pixel-grid/README.md). The
// layer is a canvas of texels, the size of the 3D picture at the render scale, scaled up nearest-neighbor exactly as
// the picture is, so the world and every HUD pixel share one grid. Drawing is laid out in UI units, `K` texels to a
// unit (1, 1.5, 2, 2.5 or 3, never more than the render scale): the layer is UW x UH units; a picture pixel (at 1x)
// is UK units (so a point the HUD tracks in the picture lands in the right place). Panels, laid out for 320x180, sit
// centered in the layer at (PX, PY). How big the UI is: the player's choice, stepped by the render scale, kept in the
// browser. The one exception to the single grid: FINE at 1x, a layer twice as fine as the picture (about half size).
// Pure apart from that one stored number.
export let UW = 320, UH = 180, UK = 1, U = 1, PX = 0, PY = 0;
/** Texels to a UI unit on the layer, the layer's size in texels, and the render scale the layout follows. */
export let K = 1, LW = 320, LH = 180, RS_HUD = 1;
/** The share of the old size (100% is the picture's own pixels) a saved setting may ask for, and the one a new player's steps lean toward. */
export const UI_MIN = 0.3, UI_MAX = 1, UI_DEFAULT = 0.7;
/** How finely a sweep over sizes need go (the stored size is a fraction; the layer takes the nearest step). */
export const UI_STEP = 0.05;
/** FINE: half a picture pixel a unit, offered at 1x only. */
export const UI_FINE = 0.5;
/** The texels to a unit there are (a whole advance of 4 units for the fine font at each). */
export const HUD_KS = [1, 1.5, 2, 2.5, 3];
const KEY = 'space-wanderer.uiSize';
let size = UI_DEFAULT, saved = false, screen = { w: 320, h: 180, s: 1, rs: 1 };
try { const v = parseFloat(globalThis.localStorage && globalThis.localStorage.getItem(KEY)); if (v >= UI_MIN && v <= UI_MAX) { size = v; saved = true; } } catch { /* a private window: the default */ }

/** The steps at a render scale, on a screen drawing s pixels to a picture pixel: FINE (at 1x, if the screen has the pixels for it) and each of HUD_KS up to the scale. */
export function hudSteps(rsHud, s = 2) {
  const steps = HUD_KS.filter((k) => k <= rsHud + 1e-9);
  if (rsHud < 1.5 - 1e-9 && s >= 2 * rsHud - 1e-9) steps.unshift(UI_FINE);
  return steps.length ? steps : [1];
}
/**
 * The step for a size: nearest size x rsHud (a tie: the larger). A new player (nothing saved) is biased to the fine
 * font (1.5 texels a unit and up) where the render scale allows, and at 1x gets 100%.
 */
export function pickK(rsHud, want, chosen, s = 2) {
  const steps = hudSteps(rsHud, s), fine = steps.filter((k) => k >= 1.5);
  if (!chosen && !fine.length) return steps.includes(1) ? 1 : steps[steps.length - 1];
  const pool = chosen ? steps : fine, target = (chosen ? want : UI_DEFAULT) * rsHud;
  return pool.reduce((b, k) => { const d = Math.abs(k - target) - Math.abs(b - target); return d < -1e-9 || (d < 1e-9 && k > b) ? k : b; });
}

/**
 * The render scale: how many of the picture's pixels the 3D views (flying and walking) draw across each of its own
 * 320×180 (1, 1.5, 2, 3, 4 or 6: 320×180, 480×270, 640×360, 960×540, 1280×720, 1920×1080), for a sharper view at the cost of speed; kept in the
 * browser. (The graphics settings' AUTO picks one itself: src/render/graphics.js.)
 */
/** Every scale the renderer supports (3, 4 and 6: 960x540, 720p and 1080p). */
export const RENDER_SCALES_ALL = [1, 1.5, 2, 3, 4, 6];
/** The highest scale the game offers (owner, 2026-12-22: the target is 1X on HIGH; the scales past 2X stay in the code but are disabled). */
export const SCALE_MAX_ENABLED = 2;
/** The scales the settings offer and accept. */
export const RENDER_SCALES = RENDER_SCALES_ALL.filter((s) => s <= SCALE_MAX_ENABLED);
const RS_KEY = 'space-wanderer.renderScale';
let rscale = 1;
try { const v = parseFloat(globalThis.localStorage && globalThis.localStorage.getItem(RS_KEY)); if (RENDER_SCALES_ALL.includes(v)) rscale = Math.min(v, SCALE_MAX_ENABLED); } catch { /* the default */ } // (a saved 3X, 4X or 6X comes back as 2X)
// (a dev and screenshot override, ?rscale=N with N from 1 to 8: any scale, e.g. 4 for 1280x720 or 6 for 1920x1080; never kept, never in the menus)
const RS_OVERRIDE = (() => { try { const m = /[?&]rscale=([\d.]+)/.exec((typeof location !== 'undefined' && location.search) || ''); const v = m ? parseFloat(m[1]) : NaN; return v >= 1 && v <= 8 ? v : null; } catch { return null; } })();
export const renderScale = () => (RS_OVERRIDE ?? rscale);
/**
 * How the picture fills the screen: 'pixel' (whole-number scaling, every pixel the same size, black bars round it),
 * 'fit' (as big as fits, keeping its shape: bars only where the screen's shape differs) or 'fill' (stretched to the
 * whole screen, nothing left black). Kept in the browser.
 */
export const SCREEN_FITS = ['pixel', 'fit', 'fill'];
export const SCREEN_FIT_NAMES = { pixel: 'PIXEL PERFECT', fit: 'FIT', fill: 'FILL SCREEN' };
const FIT_KEY = 'space-wanderer.screenFit';
let fit = 'fit';
try { const v = globalThis.localStorage && globalThis.localStorage.getItem(FIT_KEY); if (SCREEN_FITS.includes(v)) fit = v; } catch { /* the default */ }
export const screenFit = () => fit;
const fitListeners = [];
/** Set how the picture fills the screen (one of SCREEN_FITS), keep it, and lay the screen out again. */
export function setScreenFit(v) {
  if (!SCREEN_FITS.includes(v)) return fit;
  fit = v;
  try { if (globalThis.localStorage) globalThis.localStorage.setItem(FIT_KEY, v); } catch { /* fine */ }
  for (const f of fitListeners) f();
  return fit;
}
/** The frames-a-second counter, shown or not (the options), kept in the browser. */
const FPS_KEY = 'space-wanderer.fps';
let fpsOn = false;
try { fpsOn = globalThis.localStorage && globalThis.localStorage.getItem(FPS_KEY) === '1'; } catch { /* off */ }
export const fpsShown = () => fpsOn;
export function setFpsShown(v) { fpsOn = !!v; try { if (globalThis.localStorage) globalThis.localStorage.setItem(FPS_KEY, fpsOn ? '1' : '0'); } catch { /* fine */ } return fpsOn; }
/**
 * The flight HUD's style (the options' DISPLAY page): CLASSIC (the HUD as it was, the default), CONSOLE, VISOR, CLUSTER or HALO (src/flight/hudstyles/),
 * kept in the browser. The address's ?hud=console|visor|cluster|halo|classic wins over it for that visit, to try one without changing the setting.
 */
export const HUD_STYLES = ['classic', 'console', 'visor', 'cluster', 'halo'];
export const HUD_STYLE_NAMES = { classic: 'CLASSIC', console: 'CONSOLE', visor: 'VISOR', cluster: 'CLUSTER', halo: 'HALO' };
const HUD_KEY = 'space-wanderer.hudStyle';
let hudSty = 'classic';
try { const v = globalThis.localStorage && globalThis.localStorage.getItem(HUD_KEY); if (HUD_STYLES.includes(v)) hudSty = v; } catch { /* the default */ }
try { const q = globalThis.location && new URLSearchParams(globalThis.location.search).get('hud'); if (q && HUD_STYLES.includes(q.toLowerCase())) hudSty = q.toLowerCase(); } catch { /* no address */ }
export const hudStyle = () => hudSty;
/** Set the HUD style (one of HUD_STYLES), and keep it. Returns it. */
export function setHudStyle(v) {
  if (!HUD_STYLES.includes(v)) return hudSty;
  hudSty = v;
  try { if (globalThis.localStorage) globalThis.localStorage.setItem(HUD_KEY, v); } catch { /* fine */ }
  return hudSty;
}
/** The next style (or the one before: d = -1), set and kept. */
export const stepHudStyle = (d = 1) => setHudStyle(HUD_STYLES[(HUD_STYLES.indexOf(hudSty) + d + HUD_STYLES.length) % HUD_STYLES.length]);
/**
 * The VISOR style's two own settings (the options' VIDEO page, shown there only while VISOR is the HUD style), kept in the browser as the style is:
 * the target compass, OVAL (the whole visor oval is the compass sphere: the default), BALL (the small conventional ball) or BOTH; and the radar,
 * SCOPE (the scope at the foot: the default), RIM (contacts as ticks on the oval's rim) or BOTH.
 */
export const VISOR_COMPASS = ['oval', 'ball', 'both'], VISOR_RADAR = ['scope', 'rim', 'both'];
export const VISOR_OPTION_NAMES = { oval: 'OVAL', ball: 'BALL', both: 'BOTH', scope: 'SCOPE', rim: 'RIM' };
const visorSetting = (key, list) => {
  let v = list[0];
  try { const s = globalThis.localStorage && globalThis.localStorage.getItem(key); if (list.includes(s)) v = s; } catch { /* the default */ }
  return { get: () => v, set: (n) => { if (!list.includes(n)) return v; v = n; try { if (globalThis.localStorage) globalThis.localStorage.setItem(key, n); } catch { /* fine */ } return v; }, step: (d = 1) => { v = list[(list.indexOf(v) + d + list.length) % list.length]; try { if (globalThis.localStorage) globalThis.localStorage.setItem(key, v); } catch { /* fine */ } return v; } };
};
const vCompass = visorSetting('space-wanderer.visorCompass', VISOR_COMPASS), vRadar = visorSetting('space-wanderer.visorRadar', VISOR_RADAR);
export const visorCompass = vCompass.get, setVisorCompass = vCompass.set, stepVisorCompass = vCompass.step;
export const visorRadar = vRadar.get, setVisorRadar = vRadar.set, stepVisorRadar = vRadar.step;
/** Called whenever the fit changes (the app lays its canvas out again). */
export const onScreenFit = (f) => fitListeners.push(f);
/** Set the render scale (one of RENDER_SCALES), and keep it. */
export function setRenderScale(v) {
  if (!RENDER_SCALES.includes(v)) return rscale;
  rscale = v;
  try { if (globalThis.localStorage) globalThis.localStorage.setItem(RS_KEY, String(v)); } catch { /* fine */ }
  return rscale;
}
/** The size asked for (UI_MIN..UI_MAX). */
export const uiSize = () => size;
/** The step in force (FINE: 0.5), and the steps there are now. */
export const uiStep = () => pickK(RS_HUD, size, saved, screen.s);
export const uiStepsNow = () => hudSteps(RS_HUD, screen.s);
/** What it comes to on this screen: the share of the picture's own pixel a UI unit is. */
export const uiSizeShown = () => uiStep() / RS_HUD;
/** Set the size (and keep it), and lay the layer out again. */
export function setUiSize(v) {
  size = Math.max(UI_MIN, Math.min(UI_MAX, v)); saved = true;
  try { if (globalThis.localStorage) globalThis.localStorage.setItem(KEY, String(size)); } catch { /* fine */ }
  layoutUi(screen.w, screen.h, screen.s, screen.rs);
  return size;
}
/** One step up or down among the steps the render scale offers (the options' UI SIZE row). */
export function stepUiSize(d) {
  const steps = uiStepsNow(), k = steps[Math.max(0, Math.min(steps.length - 1, steps.indexOf(uiStep()) + d))];
  return setUiSize(k / RS_HUD);
}
/**
 * Lay the layer out for a screen of w x h pixels, the picture drawn s pixels to its pixel, at the render scale the HUD
 * follows (rs: the set scale, capped to what the screen has; under AUTO a fixed one: src/render/app.js hudScale).
 */
export function layoutUi(w, h, s, rs = rscale) {
  screen = { w, h, s, rs };
  RS_HUD = Math.max(1, Math.min(rs, s));
  const k = pickK(RS_HUD, size, saved, s), fine = k < 1, g = fine ? RS_HUD * 2 : RS_HUD; // (g: the layer's texels to a picture pixel)
  K = fine ? 1 : k;
  LW = Math.round((w / s) * g); LH = Math.round((h / s) * g);
  UW = Math.floor(LW / K + 1e-9); UH = Math.floor(LH / K + 1e-9); UK = g / K; U = (s / g) * K;
  PX = Math.max(0, Math.round((UW - 320) / 2)); PY = Math.max(0, Math.round((UH - 180) / 2));
}
/** A pointer event, in UI units ([x, y]) and in a centered panel's own 320×180 terms. */
export function pointerUi(e, rc) {
  const x = ((e.clientX - rc.left) / rc.width) * (LW / K), y = ((e.clientY - rc.top) / rc.height) * (LH / K);
  return { x, y, px: x - PX, py: y - PY };
}

/** A panel's backdrop: the whole UI layer covered (a panel is drawn translated to its centered window, so this reaches out from it to the layer's edges). */
export function backdrop(ctx, c, a) {
  ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  ctx.fillRect(-PX, -PY, Math.max(320, UW) + 1, Math.max(180, UH) + 1); // (+1: a layer's last part-unit)
}
