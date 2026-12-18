// The speeder's visual cues, drawn into the frame the way the flight's dust and burns are: streaks of the air and of the ground
// going by, and the dust the speeder kicks up behind it. The flight builds them each frame as plain data in world space
// (o.speedCues: { lines: [{ a, b, c, w }] (world km, an RGB, a weight), puffs: [{ p, r (m), c, a }] }; src/flight/racesession.js),
// and this only projects and paints them: added into the picture where nothing nearer stands (depth-tested, as the plumes
// are), or recorded for the card's frame to lay in (BL) where the GPU frame is on.

/**
 * Paint o.speedCues. env: { R (the raster: color and depth), BL (the card's blend list, or null), W, H, FOCAL (this frame's pixels and lens),
 * pack (RGB to the raster's color) }. Returns how many lines and puffs were drawn (for the tests and the page's counters).
 */
export function drawSpeedCues(o, env) {
  const C = o.speedCues, { R, BL, FX, W, H, FOCAL, pack } = env;
  if (!C) return { lines: 0, puffs: 0 };
  const { cam } = o, f = cam.f, r = cam.r, u = cam.u, col = R.color, dep = R.depth;
  const view = (P) => { const dx = (P[0] - cam.p[0]) * 1000, dy = (P[1] - cam.p[1]) * 1000, dz = (P[2] - cam.p[2]) * 1000; return [dx * r[0] + dy * r[1] + dz * r[2], dx * u[0] + dy * u[1] + dz * u[2], dx * f[0] + dy * f[1] + dz * f[2]]; };
  const add = (k, c, w) => { const p = col[k]; col[k] = pack([(p & 255) + c[0] * w, ((p >>> 8) & 255) + c[1] * w, ((p >>> 16) & 255) + c[2] * w]); };
  let nl = 0, np = 0;
  if (FX) {
    // (the card projects and draws them: gpu-fx.js FxList, from the camera's axes: nothing of the picture's size here)
    for (const L of C.lines || []) { FX.line(L.a, L.b, L.c, L.w, L.fade !== false, 0.5); nl++; }
    FX.sun = C.sun || null;
    FX.setLamps(o.lamps); // (the racers' headlamp and underglow light the smoke too: gpu-fx-glsl.js SMOKE_FS)
    // (a puff with a smoke state is the card's smoke: lit, alpha-blended, sorted; one without is the old additive disc)
    for (const Q of C.puffs || []) { if (Q.sm && o.post && o.post.raceFx && !o.post.smokeOld) FX.smoke(Q.sm.p, Q.sm.r, Q.sm.c, Q.sm.dens, Q.sm.seed, Q.sm.k, Q.sm.hot, Q.sm.wet); else if (Q.a) FX.disc(Q.p, Q.r, Q.c, Q.a, 0.6, 60, 0.7, 1.4); np++; }
    return { lines: nl, puffs: np };
  }
  for (const L of C.lines || []) {
    let A = view(L.a), B = view(L.b);
    if (A[2] < 0.5 && B[2] < 0.5) continue;
    if (A[2] < 0.5 || B[2] < 0.5) { const s = (0.5 - A[2]) / (B[2] - A[2]), X = [A[0] + (B[0] - A[0]) * s, A[1] + (B[1] - A[1]) * s, 0.5]; if (A[2] < 0.5) A = X; else B = X; }
    const ax = W / 2 + (FOCAL * A[0]) / A[2], ay = H / 2 - (FOCAL * A[1]) / A[2], bx = W / 2 + (FOCAL * B[0]) / B[2], by = H / 2 - (FOCAL * B[1]) / B[2];
    if ((ax < 0 && bx < 0) || (ay < 0 && by < 0) || (ax >= W && bx >= W) || (ay >= H && by >= H)) continue;
    const n = Math.min(80, Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))))), izA = 1 / A[2], izB = 1 / B[2];
    nl++;
    for (let s = 0; s <= n; s++) {
      const t = s / n, x = Math.floor(ax + (bx - ax) * t), y = Math.floor(ay + (by - ay) * t);
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const k = y * W + x, iz = izA + (izB - izA) * t, w = L.w * (L.fade === false ? 1 : 1 - t * 0.75); // (a streak fades toward its tail)
      if (BL) { BL.add(x, y, iz, L.c, w); continue; }
      if (dep[k] > iz) continue;
      add(k, L.c, w);
    }
  }
  for (const Q of C.puffs || []) {
    if (Q.sm && !Q.a) continue; // (the card's smoke only)
    const P = view(Q.p), z = P[2];
    if (z < 0.6) continue;
    const sx = W / 2 + (FOCAL * P[0]) / z, sy = H / 2 - (FOCAL * P[1]) / z, pr = Math.min(60, (FOCAL * Q.r) / z);
    if (sx < -pr || sy < -pr || sx > W + pr || sy > H + pr) continue;
    const rr = Math.max(0.7, pr), amp = pr < 0.7 ? Q.a * pr * 1.4 : Q.a, iz = 1 / z;
    np++;
    if (BL) { BL.disc(sx, sy, rr, iz, amp, Q.c); continue; }
    const x0 = Math.max(0, Math.floor(sx - rr)), x1 = Math.min(W - 1, Math.ceil(sx + rr)), y0 = Math.max(0, Math.floor(sy - rr)), y1 = Math.min(H - 1, Math.ceil(sy + rr));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const q = ((x + 0.5 - sx) ** 2 + (y + 0.5 - sy) ** 2) / (rr * rr);
      if (q > 1) continue;
      const k = y * W + x;
      if (dep[k] > iz) continue;
      add(k, Q.c, amp * (1 - q));
    }
  }
  return { lines: nl, puffs: np };
}
