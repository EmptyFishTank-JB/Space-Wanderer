// The Beetle's glass HUD, as the game places it until the Blender session's layout.json says otherwise (docs/briefs/beetle-glass-hud-blender.md):
// the six new tiles' default places (heading, nav, attitude, comms, prompts, status) and a default `hud_area` for the conformal markers, each by angle from the
// driver's eye as `layout.readouts.tiles` has the first six. Anything layout.json provides wins: a tile it names replaces (field by field) the default of that name,
// a `hud_area` it gives replaces the default box (axis by axis), and a tile only layout.json knows is drawn with the plain text drawing's blank. So the Blender
// update drops in with no code change. Pure: no DOM.

/** Texels to a meter at 1 m at the default lens: the picture is 320 px across 71.6 degrees (celestial.js FOCAL_REF), so a tile `width_at_1m` wide is that many x 222 px, and a texel is a pixel. */
export const TEXELS_PER_M1 = 222;
/** The same at a lens: k is the lens's focal length over the default's (celestial.js FOCAL / FOCAL_REF; 1 at 71.6 degrees). A narrower lens shows a tile larger, so it takes more texels to stay a pixel to a texel; a wider one fewer. */
export const texelsPerM1 = (k = 1) => TEXELS_PER_M1 * (k > 0 ? k : 1);

/** The default tiles, sized so the game's 3 x 5 pixel font is a pixel to a texel (the least it reads at): the heading tape 79 x 14, the text blocks of 14 to 23 characters. */
export const DEFAULT_TILES = {
  heading: { right_degrees: 0, up_degrees: 3.4, width_at_1m: 0.36, height_at_1m: 0.065 },
  nav: { right_degrees: -20, up_degrees: 0.5, width_at_1m: 0.26, height_at_1m: 0.17 },
  status: { right_degrees: 22, up_degrees: 0.5, width_at_1m: 0.3, height_at_1m: 0.17 },
  attitude: { right_degrees: 0, up_degrees: -4.2, width_at_1m: 0.19, height_at_1m: 0.09 },
  comms: { right_degrees: -21, up_degrees: -7.8, width_at_1m: 0.42, height_at_1m: 0.105 },
  prompts: { right_degrees: 19, up_degrees: -8.2, width_at_1m: 0.36, height_at_1m: 0.075 },
};
/** The six the first handover has (their textures are roverscreens.js TILE_SIZE's own). */
export const BASE_TILES = ['pips_speed_hull', 'waves', 'wheels', 'map', 'aft_camera', 'ship'];
/** The clear part of the glass the conformal markers may use, degrees from the driver's eye (right is +, up is +). */
export const DEFAULT_HUD_AREA = { right_degrees: [-30, 30], up_degrees: [-9.5, 12.5] };

/** The tiles the layout and the defaults make: { name: { right_degrees, up_degrees, width_at_1m, height_at_1m } }, the layout's fields winning. */
export function hudTiles(layout) {
  const given = (layout && layout.readouts && layout.readouts.tiles) || {}, out = {};
  for (const [name, t] of Object.entries(given)) out[name] = { ...(DEFAULT_TILES[name] || {}), ...t };
  for (const [name, t] of Object.entries(DEFAULT_TILES)) if (!out[name]) out[name] = { ...t };
  return out;
}
const range = (a, d) => (Array.isArray(a) && a.length === 2 && a.every(Number.isFinite) ? [Math.min(a[0], a[1]), Math.max(a[0], a[1])] : d);
/** The HUD area's box: { right_degrees: [min, max], up_degrees: [min, max] }, the layout's `readouts.hud_area` (or `hud_area` at the top of the file) over the default. */
export function hudArea(layout) {
  const g = (layout && ((layout.readouts && layout.readouts.hud_area) || layout.hud_area)) || {};
  return { right_degrees: range(g.right_degrees, DEFAULT_HUD_AREA.right_degrees), up_degrees: range(g.up_degrees, DEFAULT_HUD_AREA.up_degrees) };
}
/** A tile's texels (w x h) for the tiles the first handover did not have: a texel to a picture pixel (at least 8 x 8). */
export function tileTexels(t, k = 1) {
  const tp = texelsPerM1(k);
  return [Math.max(8, Math.round((t.width_at_1m || 0.1) * tp)), Math.max(8, Math.round((t.height_at_1m || 0.05) * tp))];
}
/** The HUD's color: the layout's `readouts.hud_color` ('#rrggbb' or [r, g, b]) or the style's (amber for the classic HUD and the console, the others' own ink). */
export function hudColor(layout, style = 'classic') {
  const c = layout && layout.readouts && layout.readouts.hud_color;
  if (Array.isArray(c) && c.length >= 3) return [c[0] | 0, c[1] | 0, c[2] | 0];
  if (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
  return { visor: [150, 215, 255], halo: [170, 235, 220], cluster: [150, 240, 190] }[style] || [240, 200, 120];
}
