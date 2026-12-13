// The galaxy map's movement-mode arrows round the sight: four lying on the grid (the move stick moves the sight over the
// plane) or two up and down (the stick moves it vertically). Shown when the map opens and when the mode toggles, held,
// then faded out. Pure: the timing, the arrow count by mode, and their shapes through the map's projection.

/** How long the arrows are held at full strength (s), then how long they take to fade out (s). */
export const ARROW_HOLD = 2.5;
export const ARROW_FADE = 0.8;

/** How much shows (0..1), `age` seconds after the arrows were last called up: full while held, then eased out. */
export function arrowFade(age) {
  if (!(age >= 0)) return 1;
  if (age < ARROW_HOLD) return 1;
  const t = (age - ARROW_HOLD) / ARROW_FADE;
  if (t >= 1) return 0;
  return 1 - t * t * (3 - 2 * t);
}

/**
 * The arrows' state from frame to frame (kept on the map's panel): called up when the map first draws and whenever the mode
 * (vert: the stick moves the sight up and down) changes. now: ms. Returns how much shows.
 */
export function arrowStep(st, vert, now) {
  if (st.t0 == null || st.vert !== !!vert) { st.t0 = now; st.vert = !!vert; }
  return arrowFade((now - st.t0) / 1000);
}

/** How many arrows the mode shows: four over the plane, two up and down. */
export const arrowCount = (vert) => (vert ? 2 : 4);

/**
 * The arrows' directions over the plane: the world's +X, -X, +Y and -Y (unit, on the grid, [x, y]). They are the grid's own,
 * so once projected they turn with the grid as the camera orbits.
 */
export function planeDirs() {
  return [['+x', [1, 0]], ['-x', [-1, 0]], ['+y', [0, 1]], ['-y', [0, -1]]];
}

/**
 * The arrows' shapes, each { name, base, tip, wings: [a, b] } (points on the screen), round the sight at P (ly, on the
 * grid). proj: the map's projection ({x, y} or null); S: the sight's brackets' half-size (ly), so the arrows are sized with
 * it at every zoom; px: the sight's size on the screen per ly at its depth. Plane arrows lie on the grid along the world's
 * X and Y, so they foreshorten and turn with it, head and all; the two vertical ones run along the world's Z as projected
 * (up and down), their length per px (the projected Z may be a point when the camera looks straight down).
 */
export function arrowShapes(proj, P, vert, S, px) {
  const r0 = S * 1.5, len = S * 1.1, hl = len * 0.35, hw = len * 0.18, out = [];
  if (!vert) {
    for (const [name, d] of planeDirs()) {
      const n = [-d[1], d[0]], at = (a, b) => proj([P[0] + d[0] * a + n[0] * b, P[1] + d[1] * a + n[1] * b, P[2]]);
      const base = at(r0, 0), tip = at(r0 + len, 0), w1 = at(r0 + len - hl, hw), w2 = at(r0 + len - hl, -hw);
      if (base && tip && w1 && w2) out.push({ name, base, tip, wings: [w1, w2] });
    }
    return out;
  }
  const c = proj(P), up = proj([P[0], P[1], P[2] + 1]);
  if (!c) return out;
  let dx = up ? up.x - c.x : 0, dy = up ? up.y - c.y : -1;
  const l = Math.hypot(dx, dy);
  if (l < 1e-6) { dx = 0; dy = -1; } else { dx /= l; dy /= l; } // (straight down the view, the projected Z is a point: up the screen)
  const a = px * r0, b = px * (r0 + len), h = px * hl, w = px * hw;
  for (const [name, s] of [['+z', 1], ['-z', -1]]) {
    const ux = dx * s, uy = dy * s, pt = (t, o) => ({ x: c.x + ux * t - uy * o, y: c.y + uy * t + ux * o });
    out.push({ name, base: pt(a, 0), tip: pt(b, 0), wings: [pt(b - h, w), pt(b - h, -w)] });
  }
  return out;
}

/**
 * An arrow's shaft in pieces [x0, y0, x1, y1, alpha], base (by the sight) to tip: the alpha rises from 0 at the base to 1 at
 * the tip, so the inner end fades out and the head end stays bright. n pieces (a few, by its length on the screen).
 */
export function arrowShaft(ar, n = 0) {
  const dx = ar.tip.x - ar.base.x, dy = ar.tip.y - ar.base.y, m = n || Math.max(2, Math.min(6, Math.round(Math.hypot(dx, dy) / 3))), out = [];
  for (let i = 0; i < m; i++) out.push([ar.base.x + (dx * i) / m, ar.base.y + (dy * i) / m, ar.base.x + (dx * (i + 1)) / m, ar.base.y + (dy * (i + 1)) / m, (i + 1) / m]);
  return out;
}

/** Whether an arrow's pixels (its box, a pixel round) touch a box [x, y, w, h]: a name's, to keep clear of it. */
export function arrowHits(a, box) {
  const xs = [a.base.x, a.tip.x, a.wings[0].x, a.wings[1].x], ys = [a.base.y, a.tip.y, a.wings[0].y, a.wings[1].y];
  const x0 = Math.min(...xs) - 1, x1 = Math.max(...xs) + 1, y0 = Math.min(...ys) - 1, y1 = Math.max(...ys) + 1;
  return x0 < box[0] + box[2] && x1 > box[0] && y0 < box[1] + box[3] && y1 > box[1];
}

/** The +X arrow's color (light green) and the +Y arrow's (light red); the others keep the sight's. The map's axes are the data's own: +X toward Sagittarius A*, +Y toward galactic longitude 90°, +Z toward galactic north. */
export const ARROW_X_C = [150, 240, 150], ARROW_Y_C = [255, 140, 140]; // (+X light green, +Y light red)
/** An arrow's color by its name: +X light green, +Y light red, -X, -Y and both Z the sight's (`base`, [r, g, b]). The shaft's fade and the overall fade apply on top, as alphas. */
export const arrowColor = (name, base) => (name === '+x' ? ARROW_X_C : name === '+y' ? ARROW_Y_C : base);
