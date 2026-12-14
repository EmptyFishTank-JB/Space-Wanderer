// The UI's own layer: drawn over the picture at a finer grain than the
// picture's 320×180, so the HUD's text and the panels can be smaller than the
// world's pixels and stay sharp. A UI unit is a whole number of the screen's
// pixels (U), so the pixel font stays crisp at every size; the layer is
// UW × UH units; one framebuffer pixel is UK units (so a point the HUD tracks
// in the picture lands in the right place). Panels, laid out for 320×180, sit
// centered in the layer at (PX, PY). How big the UI is: the player's choice
// (a share of the old size, where 100% is the picture's own pixels), kept in
// the browser. Pure apart from that one stored number.
export let UW = 320, UH = 180, UK = 1, U = 1, PX = 0, PY = 0;
/** The sizes offered (the options' slider steps), and the one a new player starts at. */
export const UI_MIN = 0.4, UI_MAX = 1, UI_STEP = 0.05, UI_DEFAULT = 0.7;
const KEY = 'space-wanderer.uiSize';
let size = UI_DEFAULT, screen = { w: 320, h: 180, s: 1 };
try { const v = parseFloat(globalThis.localStorage && globalThis.localStorage.getItem(KEY)); if (v >= UI_MIN && v <= UI_MAX) size = v; } catch { /* a private window: the default */ }

/**
 * The render scale: how many of the picture's pixels the 3D views (flying and walking) draw across each of its own
 * 320×180 (1, 1.5, 2 or 3: 320×180, 480×270, 640×360, 960×540), for a sharper view at the cost of speed; kept in the
 * browser. (The graphics settings' AUTO picks one itself: src/render/graphics.js.)
 */
export const RENDER_SCALES = [1, 1.5, 2, 3];
const RS_KEY = 'space-wanderer.renderScale';
let rscale = 1;
try { const v = parseFloat(globalThis.localStorage && globalThis.localStorage.getItem(RS_KEY)); if (RENDER_SCALES.includes(v)) rscale = v; } catch { /* the default */ }
export const renderScale = () => rscale;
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
/** What it comes to on this screen: the share of the old size actually drawn (a whole number of pixels a unit). */
export const uiSizeShown = () => U / screen.s;
/** Set the size (and keep it), and lay the layer out again. */
export function setUiSize(v) {
  size = Math.max(UI_MIN, Math.min(UI_MAX, Math.round(v / UI_STEP) * UI_STEP));
  try { if (globalThis.localStorage) globalThis.localStorage.setItem(KEY, String(size)); } catch { /* fine */ }
  layoutUi(screen.w, screen.h, screen.s);
  return size;
}
/** Lay the layer out for a screen of w × h pixels, the picture drawn s pixels to its pixel. */
export function layoutUi(w, h, s) {
  screen = { w, h, s };
  // (never so big that the layer is smaller than the 320×180 the panels are laid out in: that would cut them off)
  U = Math.max(1, Math.min(Math.round(s * size), Math.floor(w / 320), Math.floor(h / 180)));
  UW = Math.floor(w / U); UH = Math.floor(h / U); UK = s / U;
  PX = Math.max(0, Math.round((UW - 320) / 2)); PY = Math.max(0, Math.round((UH - 180) / 2));
}
/** A pointer event, in UI units ([x, y]) and in a centered panel's own 320×180 terms. */
export function pointerUi(e, rc) {
  const x = ((e.clientX - rc.left) / rc.width) * UW, y = ((e.clientY - rc.top) / rc.height) * UH;
  return { x, y, px: x - PX, py: y - PY };
}

/** A panel's backdrop: the whole UI layer covered (a panel is drawn translated to its centered window, so this reaches out from it to the layer's edges). */
export function backdrop(ctx, c, a) {
  ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  ctx.fillRect(-PX, -PY, Math.max(320, UW), Math.max(180, UH));
}
