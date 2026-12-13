// Reference images, like a CAD program's underlay: a picture (concept art, a blueprint) laid behind (or, faint, in
// front of) the Top, Front or Side view, to model over. A design keeps at most one per view in `design.references`
// ({ top, front, side }); each is { src, aspect, x, y, width, rotation, opacity, flip, visible, locked, front }.
// `src` is { kind: 'data', url (a data: URL), name } for a picture loaded from disk, or { kind: 'path', path (from the
// repository's root, e.g. assets/concepts/ships/<id>.webp), name } for one of the repo's concepts. The picture sits in the
// view's plane, in world units (so panning and zooming leave it where it is): its center at (x, y) meters in the view's
// own axes (Top: X right, Y up; Front: Y right, Z up; Side: X right, Z up), `width` meters across, `aspect` its height
// over its width, turned `rotation` degrees counterclockwise on the screen (after `flip` mirrors it left to right).
// The references travel with the design file (saveDesign writes the whole design) and are never part of Export for the
// game (exportProposal builds its files from the parts alone). Pure: no DOM.

export const REF_VIEWS = ['top', 'front', 'side'];
export const REF_AXES = { top: ['X', 'Y'], front: ['Y', 'Z'], side: ['X', 'Z'] };
/** The most a picture in front is shown at (faint, so the model still reads through it). */
export const FRONT_OPACITY = 0.45;
/** The most a picture loaded from disk may measure along its longer side (larger ones are shrunk before they are kept). */
export const MAX_SIDE = 2048;

const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** A new reference of `src` for a view: `aspect` is the picture's height over its width; it's `width` m across at (x, y). */
export function makeReference(src, aspect, { width = 10, x = 0, y = 0 } = {}) {
  if (!src || (src.kind !== 'data' && src.kind !== 'path')) throw new Error('a reference needs a source (data or path)');
  if (src.kind === 'data' && !/^data:image\//.test(String(src.url))) throw new Error('a picture loaded from disk must be an image data: URL');
  if (src.kind === 'path' && !(typeof src.path === 'string' && src.path && !/^[a-z]+:|^\/|\.\.\//i.test(src.path))) throw new Error('a concept path is from the repository\'s root, with no .. or scheme');
  if (!(aspect > 0) || !Number.isFinite(aspect)) throw new Error('the picture has no size');
  return { src: { ...src }, aspect, x, y, width: width > 0 ? width : 10, rotation: 0, opacity: 0.6, flip: false, visible: true, locked: false, front: false };
}

/** One stored reference made whole (missing fields filled, numbers kept in range), or null if it holds no picture. */
export function cleanReference(r) {
  if (!r || typeof r !== 'object' || !r.src || typeof r.src !== 'object') return null;
  const s = r.src;
  let src;
  if (s.kind === 'data' && typeof s.url === 'string' && /^data:image\//.test(s.url)) src = { kind: 'data', url: s.url, name: typeof s.name === 'string' ? s.name : 'picture' };
  else if (s.kind === 'path' && typeof s.path === 'string' && s.path && !/^[a-z]+:|^\/|\.\.\//i.test(s.path)) src = { kind: 'path', path: s.path, name: typeof s.name === 'string' ? s.name : s.path.split('/').pop() };
  else return null;
  const aspect = num(r.aspect, 0.5);
  return {
    src, aspect: aspect > 0 ? aspect : 0.5, x: num(r.x, 0), y: num(r.y, 0), width: num(r.width, 10) > 0 ? num(r.width, 10) : 10,
    rotation: num(r.rotation, 0), opacity: clamp(num(r.opacity, 0.6), 0, 1), flip: !!r.flip, visible: r.visible !== false, locked: !!r.locked, front: !!r.front,
  };
}

/** A design's references as it was loaded: { references, warnings }; views that hold nothing usable dropped (and said). */
export function cleanReferences(raw) {
  const references = {}, warnings = [];
  if (raw === undefined || raw === null) return { references, warnings };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { references, warnings: ['the design\'s reference images are not in a form this editor reads: left out'] };
  for (const [view, r] of Object.entries(raw)) {
    if (!REF_VIEWS.includes(view)) { warnings.push(`a reference image for an unknown view (${view}) was left out`); continue; }
    const c = cleanReference(r);
    if (c) references[view] = c; else warnings.push(`the ${view} view's reference image could not be read: left out`);
  }
  return { references, warnings };
}

/** The picture's points to the view's plane: a point (nx, ny) of the picture (0..1 across from its left, 0..1 down from its top) as [u, v] meters. */
export function pictureToView(r, nx, ny) {
  const lx = (r.flip ? -1 : 1) * (nx - 0.5) * r.width, ly = -(ny - 0.5) * r.width * r.aspect, a = (r.rotation * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [r.x + lx * c - ly * s, r.y + lx * s + ly * c];
}
/** The view's plane (u, v meters) to the picture: [nx, ny], 0..1 inside it. */
export function viewToPicture(r, u, v) {
  const dx = u - r.x, dy = v - r.y, a = (r.rotation * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const lx = dx * c + dy * s, ly = -dx * s + dy * c;
  return [(r.flip ? -1 : 1) * (lx / r.width) + 0.5, 0.5 - ly / (r.width * r.aspect)];
}
/** Whether a point of the view's plane lies on the picture. */
export function covers(r, u, v) {
  const [nx, ny] = viewToPicture(r, u, v);
  return nx >= 0 && nx <= 1 && ny >= 0 && ny <= 1;
}
/** The picture's four corners in the view's plane (top left, top right, bottom right, bottom left). */
export const corners = (r) => [[0, 0], [1, 0], [1, 1], [0, 1]].map(([nx, ny]) => pictureToView(r, nx, ny));

/**
 * The set-scale helper: two points picked on the picture (each [nx, ny]) are really `meters` apart. The picture is
 * scaled about the middle between the two points (which stays where it is in the view). Returns the factor applied.
 */
export function setScaleFromPoints(r, p, q, meters) {
  if (!(meters > 0) || !Number.isFinite(meters)) throw new Error('the distance must be more than zero meters');
  const a = pictureToView(r, p[0], p[1]), b = pictureToView(r, q[0], q[1]), d = Math.hypot(a[0] - b[0], a[1] - b[1]);
  if (d < 1e-9) throw new Error('the two points are the same: pick two apart');
  const f = meters / d, mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  r.x = mid[0] + (r.x - mid[0]) * f; r.y = mid[1] + (r.y - mid[1]) * f;
  r.width *= f;
  return f;
}

/** Changes a reference's fields (only the known ones), kept in range. */
export function updateReference(r, patch) {
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'x' || k === 'y' || k === 'rotation') { if (Number.isFinite(v)) r[k] = v; }
    else if (k === 'width') { if (Number.isFinite(v) && v > 0) r.width = v; }
    else if (k === 'opacity') { if (Number.isFinite(v)) r.opacity = clamp(v, 0, 1); }
    else if (k === 'flip' || k === 'visible' || k === 'locked' || k === 'front') r[k] = !!v;
  }
  return r;
}

/** A reference's opacity as drawn: in front it is faint (at most FRONT_OPACITY). */
export const shownOpacity = (r) => (r.front ? Math.min(r.opacity, FRONT_OPACITY) : r.opacity);
/** Where a reference's picture is fetched from (a page in `editor/`: repository paths are one level up). */
export const sourceUrl = (r, base = '../') => (r.src.kind === 'data' ? r.src.url : base + r.src.path);

/** The size a picture is shrunk to so its longer side is at most MAX_SIDE: [w, h] (the same when it already fits). */
export function fitSize(w, h, max = MAX_SIDE) {
  const k = Math.min(1, max / Math.max(w, h));
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}
