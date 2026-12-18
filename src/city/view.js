// What of a city is drawn this frame: which tiles, at which level of detail (gen.js tiles), from the eye's place in the port's frame. Pure.
// Near tiles are drawn whole (every building, sign and beacon); far ones as merged blocks and the tall towers; past FAR nothing (a city seen from orbit
// is the lights' job, later). Tiles behind the eye or off the sides of the view are culled. The windows' lighting by the star is the shader's (gpu-city-draw.js);
// `sunLit` here is the same rule for the tests: how many of a city's windows are on for a star's height over the horizon (sine of its elevation).
export const NEAR_LOD = 1400, FAR = 20000;
/** A tile's draw: { tile, level (0 whole, 1 merged), off, n }. cam: { e: [x, y, z] (m, port frame), f, r, u (port frame unit vectors) }; view: { W, H, focal }. */
export function drawList(plan, cam, view, opts = {}) {
  const near = opts.near ?? NEAR_LOD, far = opts.far ?? FAR, tx = view.W / (2 * view.focal) + 0.1, ty = view.H / (2 * view.focal) + 0.1, out = [];
  let culled = 0;
  for (const t of plan.tiles) {
    const dx = t.cx - cam.e[0], dy = t.cy - cam.e[1], dz = 120 - cam.e[2], dist = Math.hypot(dx, dy), R = t.r + 160; // (a tile and the towers over it: a sphere)
    if (dist - R > far) { culled++; continue; }
    const zf = dx * cam.f[0] + dy * cam.f[1] + dz * cam.f[2], xr = dx * cam.r[0] + dy * cam.r[1] + dz * cam.r[2], yu = dx * cam.u[0] + dy * cam.u[1] + dz * cam.u[2];
    if (zf < -R || Math.abs(xr) > zf * tx + R * 1.5 || Math.abs(yu) > zf * ty + R * 1.5) { culled++; continue; }
    const level = dist - t.r < near ? 0 : 1;
    out.push({ tile: t, level, off: level ? t.o1 : t.o0, n: level ? t.n1 : t.n0 });
  }
  return { list: out, culled, instances: out.reduce((a, d) => a + d.n, 0) };
}
/** The share of windows lit for the star's elevation (sine, -1..1) and a window's draw h (0..1): the shader's rule (an early one is on at dusk, a late one stays on into the morning; occ: the district's occupancy). */
export function sunLit(sinEl, h, occ = 0.55, late = false) {
  const dusk = Math.min(1, Math.max(0, ((late ? 0.2 : 0.1) - sinEl) / 0.22));
  return h < occ * dusk;
}
