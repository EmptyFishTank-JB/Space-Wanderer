// A character drawn from a SPRITE SET rendered in Blender (tools/blender/render_sprites.py; assets/models/CHARACTERS.md): a
// manifest and sheet PNGs holding every action from several yaws (the figure turned to the eye) and several elevation bands
// (the eye above or below it), all one size and all with the same anchor at the feet. This is the second way to draw a
// person; the first, src/aliens/sprite.js's eight views of a body built from parts, is unchanged and used wherever a character
// has no sprite set.
//
// Frames are chosen by the viewer-relative yaw (the figure's facing against the direction to the eye, positive toward the
// figure's own right hand: 0 is face to face, a quarter is its right side, a half its back) and the viewer-relative
// elevation (the eye's height angle seen from the figure's middle), each the nearest of the set's, with hysteresis so the
// frame does not flicker on a boundary. A card is stood on the anchor, turned to the eye and tilted to the viewing ray, and
// drawn through the walk's raster with its depth test and alpha test. A frame is mirrored only when the manifest declares
// the figure symmetric and rendered half the yaws; otherwise never.
//
// Pure: no DOM until a set is loaded in a browser (loadSpriteSet).

export const MANIFEST_FORMAT = 'space-wanderer-sprite-char';
const TAU = Math.PI * 2;

const fail = (m) => { throw new Error(`sprite manifest: ${m}`); };
const isInt = (v) => Number.isInteger(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * A manifest (JSON text or an object) checked and filled in:
 * { format, version, id, name, height, eye, ppm, frame: { w, h }, anchor: { x, y }, yaws, yawsRendered, symmetric,
 *   elevations: [deg, ascending], sheets: [{ w, h, color, normal?, depth? }],
 *   actions: { name: { frames, fps, loop, rects: [[sheet, x, y] ...] } } }
 * A frame's rect is at rects[(elevationIndex * yawsRendered + yaw) * frames + frame]. Throws on anything off.
 */
export function parseManifest(src) {
  const m = typeof src === 'string' ? JSON.parse(src) : src;
  if (!m || typeof m !== 'object') fail('not an object');
  if (m.format !== MANIFEST_FORMAT) fail(`format must be "${MANIFEST_FORMAT}"`);
  if (m.version !== 1) fail('version must be 1');
  if (!m.id || typeof m.id !== 'string') fail('an id');
  if (!isNum(m.ppm) || m.ppm <= 0) fail('ppm (pixels per meter) must be positive');
  if (!isNum(m.height) || m.height <= 0) fail('height (meters) must be positive');
  const eye = isNum(m.eye) ? m.eye : m.height * 0.93;
  if (!m.frame || !isInt(m.frame.w) || !isInt(m.frame.h) || m.frame.w < 1 || m.frame.h < 1) fail('frame { w, h } in whole pixels');
  if (!m.anchor || !isNum(m.anchor.x) || !isNum(m.anchor.y)) fail('anchor { x, y }: the feet, in pixels of a frame');
  if (m.anchor.x < 0 || m.anchor.x > m.frame.w || m.anchor.y < 0 || m.anchor.y > m.frame.h) fail('the anchor is outside the frame');
  if (m.facing !== undefined && m.facing !== '+x') fail('facing must be "+x" (the figure faces its own +X)');
  if (!isInt(m.yaws) || m.yaws < 4) fail('yaws: a whole number, 4 or more');
  const symmetric = m.symmetric === true;
  const yawsRendered = m.yawsRendered === undefined ? m.yaws : m.yawsRendered;
  if (!isInt(yawsRendered) || yawsRendered < 1 || yawsRendered > m.yaws) fail('yawsRendered out of range');
  if (yawsRendered < m.yaws) {
    // only half the yaws drawn: the rest are mirrored, which a figure may do only if it says it is symmetric
    if (!symmetric) fail('only some of the yaws are rendered, but the figure is not declared symmetric');
    if (m.yaws % 2 || yawsRendered !== m.yaws / 2 + 1) fail('a symmetric set renders yaws 0..yaws/2');
  }
  if (!Array.isArray(m.elevations) || !m.elevations.length || !m.elevations.every(isNum) || m.elevations.some((e, i) => i && e <= m.elevations[i - 1])) fail('elevations: degrees, ascending');
  if (!Array.isArray(m.sheets) || !m.sheets.length) fail('sheets');
  for (const s of m.sheets) if (!s || typeof s.color !== 'string' || !isInt(s.w) || !isInt(s.h)) fail('each sheet { color, w, h }');
  if (!m.actions || typeof m.actions !== 'object' || !Object.keys(m.actions).length) fail('actions');
  const actions = {};
  for (const [name, a] of Object.entries(m.actions)) {
    if (!a || !isInt(a.frames) || a.frames < 1) fail(`action ${name}: frames`);
    if (!isNum(a.fps) || a.fps <= 0) fail(`action ${name}: fps`);
    if (typeof a.loop !== 'boolean') fail(`action ${name}: loop (true or false)`);
    const want = m.elevations.length * yawsRendered * a.frames;
    if (!Array.isArray(a.rects) || a.rects.length !== want) fail(`action ${name}: ${want} rects (elevations x yaws rendered x frames), got ${a.rects ? a.rects.length : 0}`);
    for (const r of a.rects) {
      const s = m.sheets[r[0]];
      if (!s || r.length !== 3 || r[1] < 0 || r[2] < 0 || r[1] + m.frame.w > s.w || r[2] + m.frame.h > s.h) fail(`action ${name}: a rect off its sheet`);
    }
    actions[name] = { frames: a.frames, fps: a.fps, loop: a.loop, rects: a.rects };
  }
  return { format: m.format, version: 1, id: m.id, name: m.name || m.id, height: m.height, eye, ppm: m.ppm, frame: { w: m.frame.w, h: m.frame.h }, anchor: { x: m.anchor.x, y: m.anchor.y },
    facing: '+x', yaws: m.yaws, yawsRendered, symmetric, elevations: m.elevations.slice(), sheets: m.sheets, actions, hysteresis: m.hysteresis || null };
}

/** The circular distance between two positions on a ring of n. */
const ringDist = (a, b, n) => { const t = Math.abs(a - b) % n; return Math.min(t, n - t); };

/**
 * Which yaw (0..yaws-1) shows a viewer at rel radians from the figure's facing (positive toward its right hand), the
 * nearest; prev (the one drawn last time) is kept until the angle is closer to another by more than hyst steps.
 */
export function yawIndex(rel, yaws, prev = null, hyst = 0.12) {
  const x = (((rel / TAU) * yaws) % yaws + yaws) % yaws, near = Math.round(x) % yaws;
  if (prev == null || prev === near || prev < 0 || prev >= yaws) return near;
  return ringDist(x, prev, yaws) - ringDist(x, near, yaws) > hyst ? near : prev;
}

/** Which elevation band (an index into the ascending degrees) is nearest an angle; prev is kept until another is nearer by more than hyst degrees. The ends hold for angles past them. */
export function elevIndex(deg, bands, prev = null, hyst = 4) {
  let near = 0;
  for (let i = 1; i < bands.length; i++) if (Math.abs(deg - bands[i]) < Math.abs(deg - bands[near])) near = i;
  if (prev == null || prev === near || prev < 0 || prev >= bands.length) return near;
  return Math.abs(deg - bands[prev]) - Math.abs(deg - bands[near]) > hyst ? near : prev;
}

/** The viewer's angle round a figure at `at` facing `facing` (the walk's yaw: + toward starboard), eye at `eye`: 0 front, + toward the figure's right. */
export const relativeYaw = (facing, at, eye) => Math.atan2(eye[1] - at[1], eye[0] - at[0]) - facing;
/** The eye's height angle (degrees; + above) seen from the middle of a figure `height` m tall standing at `at`. */
export const relativeElevation = (at, eye, height) => Math.atan2(eye[2] - (at[2] + height * 0.5), Math.hypot(eye[0] - at[0], eye[1] - at[1]) || 1e-6) * 180 / Math.PI;

/** Which frame of an action at time t (s since it began): a loop wraps, anything else holds its last. */
export function frameAt(action, t) {
  const k = Math.floor(Math.max(0, t) * action.fps + 1e-9);
  return action.loop ? k % action.frames : Math.min(action.frames - 1, k);
}

/** A loaded sprite set: the manifest and its sheets as textures ({ w, h, data: Uint32Array of ABGR, as the raster wants them }). */
export class SpriteSet {
  constructor(manifest, sheets) {
    this.m = manifest.format ? manifest : parseManifest(manifest);
    this.sheets = sheets;
    this.id = this.m.id;
    this.cache = new Map();
  }

  has(action) { return !!this.m.actions[action]; }

  /** The action to use for a wanted name: it, else idle, else the first the set has. */
  resolve(action) { return this.m.actions[action] ? action : this.m.actions.idle ? 'idle' : Object.keys(this.m.actions)[0]; }

  /** Whether a yaw is drawn by flipping another: only for a symmetric set that rendered half. */
  mirrored(yaw) { return this.m.symmetric && yaw >= this.m.yawsRendered; }

  /** A frame's picture ({ w, h, data, wrap: false }, cropped from its sheet once), for the yaw, elevation index and frame asked; { tex, mirror }. */
  frame(action, elev, yaw, f) {
    const A = this.m.actions[action], mirror = this.mirrored(yaw), src = mirror ? this.m.yaws - yaw : yaw;
    if (!A || elev < 0 || elev >= this.m.elevations.length || src < 0 || src >= this.m.yawsRendered || f < 0 || f >= A.frames) throw new Error(`sprite set ${this.id}: no frame ${action}/${elev}/${yaw}/${f}`);
    const i = (elev * this.m.yawsRendered + src) * A.frames + f, key = `${action}:${i}`;
    let tex = this.cache.get(key);
    if (!tex) {
      const [si, x0, y0] = A.rects[i], S = this.sheets[si], { w, h } = this.m.frame, data = new Uint32Array(w * h);
      for (let y = 0; y < h; y++) data.set(S.data.subarray((y0 + y) * S.w + x0, (y0 + y) * S.w + x0 + w), y * w);
      tex = { w, h, data, wrap: false };
      this.cache.set(key, tex);
    }
    return { tex, mirror };
  }
}

/**
 * The frame to draw: { action, elev, yaw, frame, mirror, tex }. o: { action, t (s into it), facing (the walk's yaw), at, eye: [x, y, z],
 * state: { yaw, elev } kept between calls for the hysteresis (updated here) }. A frame for the viewer's own angle, from the band and yaw nearest.
 */
export function pickFrame(set, o) {
  const m = set.m, action = set.resolve(o.action), A = m.actions[action], st = o.state || {};
  const rel = relativeYaw(o.facing, o.at, o.eye), deg = relativeElevation(o.at, o.eye, m.height);
  const yaw = yawIndex(rel, m.yaws, st.yaw ?? null, m.hysteresis ? m.hysteresis.yaw : undefined), elev = elevIndex(deg, m.elevations, st.elev ?? null, m.hysteresis ? m.hysteresis.elev : undefined);
  st.yaw = yaw; st.elev = elev;
  const f = frameAt(A, o.t), { tex, mirror } = set.frame(action, elev, yaw, f);
  return { action, elev, yaw, frame: f, mirror, tex, deg, rel };
}

/**
 * The card's four corners (bottom left, bottom right, top right, top left, in the raster's order), standing on `at` with the
 * frame's anchor (its feet) exactly there. right: the screen's right in the world (a horizontal unit [x, y]); toEye: the
 * horizontal unit from the figure to the eye; elevDeg: the viewing ray's height angle (the card is tilted square to it, so
 * the picture, already foreshortened by its band, is not foreshortened twice).
 */
export function cardCorners(m, at, right, toEye, elevDeg, mirror = false) {
  const e = Math.max(-85, Math.min(85, elevDeg)) * Math.PI / 180, ce = Math.cos(e), se = Math.sin(e);
  const up = [-toEye[0] * se, -toEye[1] * se, ce]; // the screen's up: raised toward the zenith by cos, tilted away from the eye by sin
  const ax = mirror ? m.frame.w - m.anchor.x : m.anchor.x, k = 1 / m.ppm;
  const x0 = -ax * k, x1 = (m.frame.w - ax) * k, y0 = -(m.frame.h - m.anchor.y) * k, y1 = m.anchor.y * k;
  const P = (x, y) => [at[0] + right[0] * x + up[0] * y, at[1] + right[1] * x + up[1] * y, at[2] + up[2] * y];
  return [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)];
}

/**
 * Draw a character into a walk raster (src/walk/raster.js): its card with the depth test and the alpha test. o: pickFrame's, and
 * camR (the camera's right, [x, y]), tag (the hit id the crosshair reports), shade (default 0.95). Returns pickFrame's result, or null if the figure is at the eye.
 */
export function drawSpriteChar(R, set, o) {
  const dx = o.eye[0] - o.at[0], dy = o.eye[1] - o.at[1], d = Math.hypot(dx, dy);
  if (d < 0.05) return null;
  const pick = pickFrame(set, o), toEye = [dx / d, dy / d];
  const pts = cardCorners(set.m, o.at, o.camR, toEye, pick.deg, pick.mirror), { w, h } = pick.tex;
  R.poly(pts, pick.mirror ? [[w, h], [0, h], [0, 0], [w, 0]] : [[0, h], [w, h], [w, 0], [0, 0]], { tex: pick.tex, shade: o.shade ?? 0.95 }, o.tag ?? null);
  return pick;
}

// ───────── loading, in a browser ─────────
/** Where sets are kept: assets/sprites/<id>/manifest.json and the sheets it names, relative to the page's root. */
export const SPRITE_ROOT = new URL('../../assets/sprites/', import.meta.url).href;
const registry = new Map(); // id → SpriteSet | 'loading' | 'failed'

/** A sprite set by manifest URL: fetched, its sheets decoded into textures. (Browser only.) */
export async function loadSpriteSet(url) {
  const manifest = parseManifest(await (await fetch(url)).text());
  const sheets = await Promise.all(manifest.sheets.map(async (s) => {
    const blob = await (await fetch(new URL(s.color, url))).blob(), bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bmp.width, bmp.height) : Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(bmp, 0, 0);
    const img = g.getImageData(0, 0, bmp.width, bmp.height);
    return { w: bmp.width, h: bmp.height, data: new Uint32Array(img.data.buffer.slice(0)) };
  }));
  return new SpriteSet(manifest, sheets);
}

/** A set by id, or null while it is loading (it starts loading on the first ask) or if it could not be: the caller draws its old way meanwhile. */
export function spriteSetOf(id) {
  const r = registry.get(id);
  if (r instanceof SpriteSet) return r;
  if (r) return null;
  registry.set(id, 'loading');
  if (typeof fetch === 'function' && typeof createImageBitmap === 'function') loadSpriteSet(`${SPRITE_ROOT}${id}/manifest.json`).then((s) => registry.set(id, s), () => registry.set(id, 'failed'));
  else registry.set(id, 'failed');
  return null;
}
/** Put a set in the registry by hand (a dev page that loaded it itself, or a test). */
export function registerSpriteSet(set) { registry.set(set.id, set); }
