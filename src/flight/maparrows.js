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
 * The directions the stick moves the sight over the plane at the camera's yaw (as the map's camera steps: forward, back,
 * left, right; unit, on the grid, [x, y]). They turn with the camera, so forward is always up the screen.
 */
export function planeDirs(yaw) {
  const fw = [-Math.sin(yaw), Math.cos(yaw)], rt = [Math.cos(yaw), Math.sin(yaw)];
  return [['up', fw], ['down', [-fw[0], -fw[1]]], ['left', [-rt[0], -rt[1]]], ['right', rt]];
}

/**
 * The arrows' shapes, each { name, base, tip, wings: [a, b] } (points on the screen), round the sight at P (ly, on the
 * grid). proj: the map's projection ({x, y} or null); S: the sight's brackets' half-size (ly), so the arrows are sized with
 * it at every zoom; yaw: the camera's; px: the sight's size on the screen per ly at its depth. Plane arrows are laid on the
 * grid, so they foreshorten with it, head and all; the vertical ones are along the stem's direction on the screen.
 */
export function arrowShapes(proj, P, vert, yaw, S, px) {
  const r0 = S * 1.5, len = S * 1.1, hl = len * 0.5, hw = len * 0.4, out = [];
  if (!vert) {
    for (const [name, d] of planeDirs(yaw)) {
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
  if (l < 1e-6) { dx = 0; dy = -1; } else { dx /= l; dy /= l; }
  if (dy > 0) { dx = -dx; dy = -dy; } // (up is up the screen, whatever way the camera's tilted)
  const a = px * r0, b = px * (r0 + len), h = px * hl, w = px * hw;
  for (const [name, s] of [['up', 1], ['down', -1]]) {
    const ux = dx * s, uy = dy * s, pt = (t, o) => ({ x: c.x + ux * t - uy * o, y: c.y + uy * t + ux * o });
    out.push({ name, base: pt(a, 0), tip: pt(b, 0), wings: [pt(b - h, w), pt(b - h, -w)] });
  }
  return out;
}

/** Whether an arrow's pixels (its box, a pixel round) touch a box [x, y, w, h]: a name's, to keep clear of it. */
export function arrowHits(a, box) {
  const xs = [a.base.x, a.tip.x, a.wings[0].x, a.wings[1].x], ys = [a.base.y, a.tip.y, a.wings[0].y, a.wings[1].y];
  const x0 = Math.min(...xs) - 1, x1 = Math.max(...xs) + 1, y0 = Math.min(...ys) - 1, y1 = Math.max(...ys) + 1;
  return x0 < box[0] + box[2] && x1 > box[0] && y0 < box[1] + box[3] && y1 > box[1];
}
