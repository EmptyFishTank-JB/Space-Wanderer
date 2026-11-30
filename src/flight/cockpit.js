// The cockpits of the shipyard's ships (the Kestrel's, the Courser's, the Linnet's), in 3D round the pilot's eye (m: x
// fore, y starboard, z up, from the eye): a canopy of several panes held by
// struts, and a console under it with its screens, side walls and sills. Not a
// picture over the view but part of the ship, so it turns with it and stays
// put when you look round. Each member is a square tube between two points;
// the console's surfaces are quads. Lit by the star in the renderer; the
// screens glow on their own. Pure: no DOM.

import { hullOf } from '../ships/index.js';

/** A square tube from a to b, t thick: its four long faces (the ends are never seen). */
function tube(out, a, b, t, c, kind = 'frame') {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d) || 1, u = d.map((v) => v / L);
  const s1 = Math.abs(u[0]) < 0.9 ? [0, -u[2], u[1]] : [-u[1], u[0], 0], l1 = Math.hypot(...s1);
  const v1 = s1.map((v) => (v / l1) * (t / 2)), v2 = [u[1] * v1[2] - u[2] * v1[1], u[2] * v1[0] - u[0] * v1[2], u[0] * v1[1] - u[1] * v1[0]];
  const P = (p, s, q) => [p[0] + s * v1[0] + q * v2[0], p[1] + s * v1[1] + q * v2[1], p[2] + s * v1[2] + q * v2[2]];
  const sq = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  for (let i = 0; i < 4; i++) {
    const [s, q] = sq[i], [s2, q2] = sq[(i + 1) % 4];
    const n = [s * v1[0] + q * v2[0] + s2 * v1[0] + q2 * v2[0], s * v1[1] + q * v2[1] + s2 * v1[1] + q2 * v2[1], s * v1[2] + q * v2[2] + s2 * v1[2] + q2 * v2[2]];
    const nl = Math.hypot(...n) || 1;
    out.push({ pts: [P(a, s, q), P(a, s2, q2), P(b, s2, q2), P(b, s, q)], n: n.map((v) => v / nl), c, kind });
  }
}
const quad = (out, pts, c, kind = 'panel', n = null) => out.push({ pts, c, kind, n });
/** A point at view angles (y/x, z/x) and distance x ahead. */
const at = (sy, sz, x) => [x, sy * x, sz * x];

/** A screen on the console: a glowing rectangle in a quad's plane, with lines of readout on it. */
function screen(out, corners, glow, rows = 4, seed = 1) {
  const [a, b, c, d] = corners; // a top-left, b top-right, c bottom-right, d bottom-left (as you look at it)
  quad(out, corners, [12, 18, 24], 'screen');
  const lerp = (p, q, k) => p.map((v, i) => v + (q[i] - v) * k);
  for (let r = 0; r < rows; r++) {
    const k0 = 0.18 + (r / rows) * 0.7, k1 = k0 + 0.07, len = 0.35 + (((seed * 7 + r * 13) % 10) / 10) * 0.5;
    const L0 = lerp(a, d, k0), L1 = lerp(a, d, k1), R0 = lerp(b, c, k0), R1 = lerp(b, c, k1);
    quad(out, [lerp(L0, R0, 0.1), lerp(L0, R0, 0.1 + 0.8 * len), lerp(L1, R1, 0.1 + 0.8 * len), lerp(L1, R1, 0.1)], glow, 'glow');
  }
}

/** A screen standing up at y0..y1 (scaled by distance), from a top edge [x, z] to a bottom edge, leaning back toward you. */
const standing = (out, y0, y1, top, bot, glow, rows, seed) => screen(out, [[top[0], y0 * top[0], top[1]], [top[0], y1 * top[0], top[1]], [bot[0], y1 * bot[0], bot[1]], [bot[0], y0 * bot[0], bot[1]]], glow, rows, seed);
/**
 * The cockpit round the seat, behind its glass: the floor, the walls sloping in toward the roof as the hull's section
 * does, the roof back to a bulkhead behind you with its hatch, side consoles at your elbows with screens angled up at
 * you, an overhead panel, and the seat. o: { fx (where the walls start, fore), bx (the bulkhead), wf (half width at
 * the floor), ws (at the shoulder), wr (at the roof), zf (floor), zs (shoulder), zr (roof), wall, dark, trim, glow }.
 */
function shell(out, o) {
  const { fx, bx, wf, ws, wr, zf, zs, zr, wall, dark, trim, glow } = o, rc = zr + 0.06;
  const sec = (x) => [[x, -wf, zf], [x, -ws, zs], [x, -wr, zr], [x, 0, rc], [x, wr, zr], [x, ws, zs], [x, wf, zf]];
  const A = sec(fx), B = sec(bx);
  // the walls and roof, panel by panel, and the floor
  for (let k = 0; k + 1 < A.length; k++) quad(out, [A[k], A[k + 1], B[k + 1], B[k]], k === 2 || k === 3 ? mul(wall, 0.92) : wall, 'panel');
  quad(out, [[fx + 0.4, -wf, zf], [fx + 0.4, wf, zf], [bx, wf, zf], [bx, -wf, zf]], dark, 'panel');
  // the footwell, under the console, so looking down there's floor and not space
  const fw = o.foot || fx + 1.0, ft = o.footTop ?? -0.45, fy = wf * 0.7;
  quad(out, [[fx + 0.4, -fy, zf], [fw, -fy, zf], [fw, fy, zf], [fx + 0.4, fy, zf]], dark, 'panel');
  quad(out, [[fw, -fy, zf], [fw, -fy, ft], [fw, fy, ft], [fw, fy, zf]], mul(wall, 0.6), 'panel');
  for (const s of [-1, 1]) quad(out, [[fx + 0.4, s * fy, zf], [fw, s * fy, zf], [fw, s * fy, ft], [fx + 0.4, s * fy, ft]], mul(wall, 0.7), 'panel');
  quad(out, [[fx + 0.4, -fy, ft], [fw, -fy, ft], [fw, fy, ft], [fx + 0.4, fy, ft]], mul(wall, 0.5), 'panel');
  for (const s of [-1, 1]) quad(out, [[fx + 0.4, s * fy, zf], [fx + 0.4, s * wf, zf], [fx + 0.4, s * wf, zs], [fx + 0.4, s * fy, ft]], mul(wall, 0.75), 'panel');
  // frames across the roof and down the walls, every 0.5 m
  for (let x = fx - 0.25; x > bx + 0.1; x -= 0.5) { const S = sec(x); for (let k = 0; k + 1 < S.length; k++) tube(out, S[k], S[k + 1], 0.04, mul(wall, 0.7)); }
  // the bulkhead behind you, its hatch and a light over it
  const back = sec(bx + 0.01);
  for (let k = 0; k + 1 < back.length; k++) out.push({ pts: [[bx + 0.01, 0, (zf + zs) / 2], back[k], back[k + 1]], c: mul(wall, 0.85), kind: 'panel' });
  const hw = Math.min(0.34, wf * 0.45), ht = Math.min(zs + 0.32, zr - 0.08);
  quad(out, [[bx + 0.02, -hw, zf], [bx + 0.02, hw, zf], [bx + 0.02, hw, ht], [bx + 0.02, -hw, ht]], dark, 'panel');
  for (const [a, b] of [[[bx + 0.03, -hw, zf], [bx + 0.03, -hw, ht]], [[bx + 0.03, hw, zf], [bx + 0.03, hw, ht]], [[bx + 0.03, -hw, ht], [bx + 0.03, hw, ht]]]) tube(out, a, b, 0.05, trim);
  quad(out, [[bx + 0.04, -0.07, ht + 0.06], [bx + 0.04, 0.07, ht + 0.06], [bx + 0.04, 0.07, ht + 0.1], [bx + 0.04, -0.07, ht + 0.1]], [255, 200, 120], 'glow');
  // side consoles at your elbows: a top sloping up to the wall, a screen on each angled up at you
  for (const s of [-1, 1]) {
    const yi = s * (ws - 0.22), yo = s * (ws - 0.02), zt = zs - 0.22;
    quad(out, [[fx + 0.05, yi, zt], [fx + 0.05, yo, zt + 0.08], [fx - 0.75, yo, zt + 0.08], [fx - 0.75, yi, zt]], mul(wall, 0.8), 'panel');
    quad(out, [[fx + 0.05, yi, zt], [fx - 0.75, yi, zt], [fx - 0.75, yi, zf], [fx + 0.05, yi, zf]], mul(wall, 0.7), 'panel');
    const g = [[fx - 0.05, yi + s * 0.02, zt + 0.02], [fx - 0.05, yo - s * 0.02, zt + 0.1], [fx - 0.4, yo - s * 0.02, zt + 0.1], [fx - 0.4, yi + s * 0.02, zt + 0.02]];
    screen(out, s > 0 ? [g[1], g[0], g[3], g[2]] : g, s > 0 ? glow[1] : glow[0], 3, s > 0 ? 9 : 4);
  }
  // overhead: a panel of switches
  quad(out, [[fx - 0.05, -0.22, rc - 0.03], [fx - 0.05, 0.22, rc - 0.03], [fx - 0.45, 0.22, rc - 0.03], [fx - 0.45, -0.22, rc - 0.03]], mul(wall, 0.6), 'panel');
  for (let i = 0; i < 6; i++) { const y = -0.16 + i * 0.064; quad(out, [[fx - 0.15, y, rc - 0.04], [fx - 0.15, y + 0.03, rc - 0.04], [fx - 0.19, y + 0.03, rc - 0.04], [fx - 0.19, y, rc - 0.04]], i % 3 ? [120, 230, 150] : [255, 180, 90], 'glow'); }
  // the seat under you: its pan and bolsters, and its arms either side
  quad(out, [[0.3, -0.26, zf + 0.42], [0.3, 0.26, zf + 0.42], [-0.25, 0.26, zf + 0.46], [-0.25, -0.26, zf + 0.46]], [40, 40, 44], 'panel');
  for (const s of [-1, 1]) quad(out, [[0.3, s * 0.27, zf + 0.42], [-0.25, s * 0.27, zf + 0.46], [-0.25, s * 0.29, zf + 0.6], [0.25, s * 0.29, zf + 0.55]], [52, 52, 58], 'panel');
}
const mul = (c, k) => c.map((v) => v * k);

/** The Kestrel's cockpit: a wraparound canopy with a center rib and a high transom, a deep console with three screens. */
function kestrel() {
  const out = [], frame = [96, 100, 110], dash = [60, 63, 72], wall = [74, 77, 86], trim = [150, 56, 50];
  const X = 1.0;
  // the console: its top edge curving up at the sides, its face falling away below
  const edge = [[-0.66, -0.1], [-0.42, -0.17], [-0.15, -0.205], [0.15, -0.205], [0.42, -0.17], [0.66, -0.1]];
  for (let i = 0; i + 1 < edge.length; i++) {
    const [y0, z0] = edge[i], [y1, z1] = edge[i + 1];
    quad(out, [at(y0, z0, X * 0.9), at(y1, z1, X * 0.9), at(y1, z1 - 0.14, X * 0.62), at(y0, z0 - 0.14, X * 0.62)], dash, 'panel'); // its top, sloping toward you
    quad(out, [at(y0, z0 - 0.14, X * 0.62), at(y1, z1 - 0.14, X * 0.62), at(y1, -0.9, X * 0.5), at(y0, -0.9, X * 0.5)], [36, 38, 44], 'panel'); // its face, down to your knees
    tube(out, at(y0, z0, X * 0.9), at(y1, z1, X * 0.9), 0.03, trim); // the sill under the glass
  }
  // screens on the console top: target and ship on the left, the scanner plate in the middle, comms and power on the right
  const sTop = (y0, y1, zT, zB, x0, x1) => [at(y0, zT, x0), at(y1, zT, x0), at(y1, zB, x1), at(y0, zB, x1)];
  standing(out, -0.6, -0.24, [0.82, -0.02], [0.74, -0.17], [255, 170, 90], 4, 2); // target and ship, standing up toward you over the console
  standing(out, 0.24, 0.6, [0.82, -0.02], [0.74, -0.17], [120, 200, 255], 4, 5); // comms and power
  quad(out, sTop(-0.17, 0.17, -0.215, -0.31, 0.86, 0.7), [16, 30, 26], 'screen');
  // the canopy: side pillars up from the console's ends, a center rib down from the top, a transom across
  const pillar = (s) => [at(0.66 * s, -0.1, 0.9), at(0.4 * s, 0.6, 0.62)];
  for (const s of [-1, 1]) { const [a, b] = pillar(s); tube(out, a, b, 0.05, frame); }
  tube(out, at(0, 0.6, 0.62), at(0, 0.26, 1.15), 0.04, frame); // the center rib
  tube(out, at(-0.52, 0.24, 0.8), at(0, 0.26, 1.15), 0.035, frame); // the transom, in two halves meeting the rib
  tube(out, at(0, 0.26, 1.15), at(0.52, 0.24, 0.8), 0.035, frame);
  // the side walls and sills, seen when you look round
  for (const s of [-1, 1]) {
    quad(out, [at(0.66 * s, -0.1, 0.9), [0.2, 0.82 * s, -0.1], [0.2, 0.82 * s, -0.7], at(0.66 * s, -0.9, 0.6)], wall, 'panel');
    tube(out, [0.2, 0.8 * s, -0.08], at(0.66 * s, -0.1, 0.9), 0.06, frame);
    tube(out, [0.1, 0.78 * s, 0.55], [0.2, 0.8 * s, -0.08], 0.06, frame);
  }
  shell(out, { fx: 0.18, bx: -1.35, wf: 0.84, ws: 0.84, wr: 0.56, zf: -1.0, zs: -0.08, zr: 0.5, wall, dark: [34, 36, 40], trim, glow: [[255, 170, 90], [120, 200, 255]] });
  return out;
}

/** The Courser's cockpit: a broad three-pane windscreen (two mullions), a low transom, a wide flat console. */
function courser() {
  const out = [], frame = [170, 164, 146], dash = [74, 77, 86], wall = [118, 114, 104], trim = [74, 116, 170];
  const X = 1.0;
  const edge = [[-0.7, -0.05], [-0.4, -0.15], [0, -0.17], [0.4, -0.15], [0.7, -0.05]];
  for (let i = 0; i + 1 < edge.length; i++) {
    const [y0, z0] = edge[i], [y1, z1] = edge[i + 1];
    quad(out, [at(y0, z0, X * 0.95), at(y1, z1, X * 0.95), at(y1, z1 - 0.1, X * 0.66), at(y0, z0 - 0.1, X * 0.66)], dash, 'panel');
    quad(out, [at(y0, z0 - 0.1, X * 0.66), at(y1, z1 - 0.1, X * 0.66), at(y1, -0.9, X * 0.5), at(y0, -0.9, X * 0.5)], [44, 46, 52], 'panel');
    tube(out, at(y0, z0, X * 0.95), at(y1, z1, X * 0.95), 0.028, trim);
  }
  const sTop = (y0, y1, zT, zB, x0, x1) => [at(y0, zT, x0), at(y1, zT, x0), at(y1, zB, x1), at(y0, zB, x1)];
  standing(out, -0.64, -0.28, [0.88, 0.0], [0.78, -0.13], [255, 200, 120], 3, 3);
  standing(out, 0.28, 0.64, [0.88, 0.0], [0.78, -0.13], [140, 230, 180], 3, 7);
  quad(out, sTop(-0.2, 0.2, -0.18, -0.26, 0.92, 0.74), [16, 30, 26], 'screen');
  // the windscreen: outer pillars, two mullions making three panes, the transom over them
  for (const s of [-1, 1]) {
    tube(out, at(0.7 * s, -0.05, 0.95), at(0.6 * s, 0.42, 0.85), 0.05, frame); // the pillars
    tube(out, at(0.24 * s, -0.16, 0.97), at(0.22 * s, 0.4, 0.9), 0.02, frame); // the mullions
  }
  tube(out, at(-0.6, 0.42, 0.85), at(0.6, 0.42, 0.85), 0.045, frame); // the transom, and the roof back from it
  quad(out, [at(-0.6, 0.42, 0.85), at(0.6, 0.42, 0.85), [0.1, 0.62, 0.62], [0.1, -0.62, 0.62]], wall, 'panel');
  for (const s of [-1, 1]) {
    quad(out, [at(0.7 * s, -0.05, 0.95), [0.15, 0.86 * s, -0.02], [0.15, 0.86 * s, -0.7], at(0.7 * s, -0.9, 0.62)], wall, 'panel');
    tube(out, [0.15, 0.84 * s, 0], at(0.7 * s, -0.05, 0.95), 0.06, frame);
    tube(out, [0.1, 0.8 * s, 0.6], [0.15, 0.84 * s, 0], 0.06, frame);
  }
  shell(out, { fx: 0.12, bx: -1.6, wf: 0.86, ws: 0.88, wr: 0.62, zf: -1.0, zs: 0.0, zr: 0.6, wall, dark: [40, 40, 44], trim, glow: [[255, 200, 120], [140, 230, 180]] });
  return out;
}

/** The Linnet's cockpit: a narrow tub under a bubble canopy (clear ahead, one rib over your head to a hoop behind it), a small console with one screen and two dials. */
function linnet() {
  const out = [], frame = [150, 134, 96], dash = [58, 58, 56], wall = [92, 86, 72], trim = [60, 120, 92];
  const X = 1.0;
  // the console: short and close, its top sloping toward you, its face falling to your knees
  const edge = [[-0.5, -0.12], [-0.26, -0.2], [0, -0.225], [0.26, -0.2], [0.5, -0.12]];
  for (let i = 0; i + 1 < edge.length; i++) {
    const [y0, z0] = edge[i], [y1, z1] = edge[i + 1];
    quad(out, [at(y0, z0, X * 0.8), at(y1, z1, X * 0.8), at(y1, z1 - 0.12, X * 0.58), at(y0, z0 - 0.12, X * 0.58)], dash, 'panel');
    quad(out, [at(y0, z0 - 0.12, X * 0.58), at(y1, z1 - 0.12, X * 0.58), at(y1, -0.9, X * 0.46), at(y0, -0.9, X * 0.46)], [40, 40, 40], 'panel');
    tube(out, at(y0, z0, X * 0.8), at(y1, z1, X * 0.8), 0.026, trim);
  }
  const sTop = (y0, y1, zT, zB, x0, x1) => [at(y0, zT, x0), at(y1, zT, x0), at(y1, zB, x1), at(y0, zB, x1)];
  standing(out, -0.16, 0.16, [0.72, -0.06], [0.64, -0.18], [150, 230, 170], 3, 4); // the one screen, in the middle, standing up at you over the console
  // two round dials either side of it: a dark face, a glowing needle
  for (const s of [-1, 1]) {
    const c = at(0.3 * s, -0.24, 0.7), r = 0.045, ring = Array.from({ length: 8 }, (_, k) => { const a = (k / 8) * Math.PI * 2; return [c[0] - Math.sin(a) * r * 0.5, c[1] + Math.cos(a) * r, c[2] + Math.sin(a) * r]; });
    for (let k = 0; k < 8; k++) out.push({ pts: [c, ring[k], ring[(k + 1) % 8]], c: [18, 22, 20], kind: 'screen' });
    const tip = [c[0] - 0.012, c[1] + r * 0.8 * s, c[2] + r * 0.5];
    out.push({ pts: [[c[0] + 0.002, c[1] - 0.004, c[2]], tip, [c[0] + 0.002, c[1] + 0.004, c[2] + 0.004]], c: s < 0 ? [255, 190, 90] : [140, 230, 255], kind: 'glow' });
  }
  // the bubble: clear glass ahead, one rib from over your head back to a hoop behind you, the sills either side
  const rib = Array.from({ length: 6 }, (_, k) => { const t = 1.15 + (k / 5) * (Math.PI / 2 + 0.35 - 1.15); return [0.82 * Math.cos(t), 0, -0.2 + 0.56 * Math.sin(t)]; });
  for (let k = 0; k + 1 < rib.length; k++) tube(out, rib[k], rib[k + 1], 0.026, frame);
  const hoop = Array.from({ length: 9 }, (_, k) => { const u = (k / 8) * Math.PI; return [-0.2, 0.56 * Math.cos(u), -0.12 + 0.48 * Math.sin(u)]; });
  for (let k = 0; k + 1 < hoop.length; k++) tube(out, hoop[k], hoop[k + 1], 0.035, frame);
  for (const s of [-1, 1]) {
    tube(out, at(0.5 * s, -0.12, 0.8), [-0.2, 0.56 * s, -0.12], 0.05, frame); // the sill, back to the hoop
    quad(out, [at(0.5 * s, -0.12, 0.8), [-0.2, 0.58 * s, -0.14], [-0.2, 0.58 * s, -0.75], at(0.5 * s, -0.9, 0.5)], wall, 'panel');
  }
  // behind the hoop: the tub's own walls, its roof and a hatch (the bubble's clear only ahead of it)
  shell(out, { fx: -0.2, bx: -1.2, wf: 0.6, ws: 0.6, wr: 0.42, zf: -0.95, zs: -0.12, zr: 0.36, wall, dark: [36, 36, 34], trim, glow: [[150, 230, 170], [255, 190, 90]] });
  return out;
}

const cache = new Map();
/** A cockpit by its ship type's cockpit id: [{ pts (m, from the eye), c, kind ('frame' | 'panel' | 'screen' | 'glow'), n? }]. */
export function cockpitMesh(id) {
  if (!cache.has(id)) cache.set(id, hullOf(id) ? hullOf(id).cockpitMesh() : id === 'kestrel' ? kestrel() : id === 'courser' ? courser() : id === 'linnet' ? linnet() : []);
  return cache.get(id);
}
