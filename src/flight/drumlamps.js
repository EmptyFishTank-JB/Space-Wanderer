// The drum's lights and lanes, from the station's numbers (world3d.js STATION, PADS): what the game drives (render.js lampColor, gpu-models-glsl.js
// station mode) and the corridors its traffic flies (assets/models/STATIONS.md 4.2 and 4.3). The Blender model carries the housings, the game draws the
// lamps, so the same lights light the hand-coded mesh and the built one. Pure: no DOM.
//
//   slotL / slotR    the slot's green (+Y) and red (-Y) lamps, trading on sin(4 t)
//   chase            the tunnel's walls: ten lamps a wall, a bright one running in (6 steps a second)
//   approach         twelve rings of four, every 250 m out to 3 km from the slot: green +Y, red -Y, white-blue above and below, a light running in
//   beacon           the mast tips and the aft mast: red, blinking
//   (steady)         the name strip over the slot, the hangar's wall rings (16 a wall), the tunnel's ring frames' lamps
//   guidance         NEW: each hangar face's lane of small cyan lamps either side of the pads' line, running in from the tunnel (the chase pattern)
import { STATION, PADS, FACES } from './world3d.js';

const GREEN = [90, 255, 140], RED = [255, 90, 80], WHITE_BLUE = [200, 230, 255], CYAN = [120, 220, 255], LANE = [90, 190, 230], WARM = [255, 236, 200], BEACON = [255, 80, 70];
const quad = (c, du, dv, u, v, n) => [[c[0] + u[0] * -du + v[0] * -dv, c[1] + u[1] * -du + v[1] * -dv, c[2] + u[2] * -du + v[2] * -dv], [c[0] + u[0] * du + v[0] * -dv, c[1] + u[1] * du + v[1] * -dv, c[2] + u[2] * du + v[2] * -dv],
  [c[0] + u[0] * du + v[0] * dv, c[1] + u[1] * du + v[1] * dv, c[2] + u[2] * du + v[2] * dv], [c[0] + u[0] * -du + v[0] * dv, c[1] + u[1] * -du + v[1] * dv, c[2] + u[2] * -du + v[2] * dv]];
const lamp = (pts, n, c, tag, i) => { const f = { pts, n, c, kind: 'lamp' }; if (tag) f.tag = tag; if (i != null) f.i = i; return f; };

/** The approach corridor's rings: 12, every 250 m from the front plate: [{ k (1..12), x, lamps: [{ y, z, color, side }] }]. */
export function approachRings() {
  const xf = STATION.L / 2, hw = STATION.slotW / 2, hh = STATION.slotH / 2, out = [];
  for (let k = 1; k <= 12; k++) out.push({ k, x: xf + 250 * k, s: 6 + k * 0.4, lamps: [{ y: hw + 10, z: 0, color: GREEN, side: 'port' }, { y: -hw - 10, z: 0, color: RED, side: 'starboard' }, { y: 0, z: hh + 14, color: WHITE_BLUE, side: 'above' }, { y: 0, z: -hh - 14, color: WHITE_BLUE, side: 'below' }] });
  return out;
}

/**
 * Every lamp of the drum as polygons of the models pass: the slot, the tunnel, the approach corridor, the beacons (beacons: [[x, y, z]] the mast tips; the built
 * model gives its own, else the hand-coded masts'), the name strip, the hangar's wall rings and the guidance lanes. In the station's frame.
 */
export function drumLamps(beacons = null, part = 'all') {
  const { L, slotW, slotH, hangar: hg, tunnel } = STATION, xf = L / 2, hw = slotW / 2, hh = slotH / 2, fw = 14, xo = xf + 0.6, out = [];
  const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
  const outside = part !== 'inside', inside = part !== 'outside';
  // the slot's lights: five a side on the frame, green to port (+Y) of the way in, red to starboard
  if (outside) for (let i = 0; i < 5; i++) {
    const z = -hh + 6 + i * ((slotH - 12) / 4);
    for (const [y, tag] of [[hw + fw / 2, 'slotL'], [-hw - fw / 2, 'slotR']]) out.push(lamp(quad([xo + 0.4, y, z], 3, 2.5, Y, Z), X, tag === 'slotL' ? GREEN : RED, tag));
  }
  // the approach corridor
  if (outside) for (const R of approachRings()) for (const l of R.lamps) { const s = R.s; out.push(lamp(quad([R.x, l.y, l.z], s, s, Y, Z), X, l.color, 'approach', R.k)); }
  // the name strip over the slot
  if (outside) for (let i = -6; i <= 6; i++) out.push(lamp(quad([xo + 0.4, i * 30, hh + fw + 43], 8, 3, Y, Z), X, WHITE_BLUE));
  // the tunnel's chase lights, running inward
  const xt = xf - tunnel;
  if (inside) for (let i = 0; i < 10; i++) {
    const x = xf - 8 - i * ((tunnel - 16) / 9);
    for (const y of [-hw + 0.5, hw - 0.5]) out.push(lamp(quad([x, y, 0], 3, 2, X, Z), [0, -Math.sign(y), 0], CYAN, 'chase', i));
    for (const z of [-hh + 0.5, hh - 0.5]) out.push(lamp(quad([x, 0, z], 3, 4, X, Y), [0, 0, -Math.sign(z)], CYAN, 'chase', i));
  }
  // the hangar's wall rings
  if (inside) for (const [x, nx] of [[hg.x[0] + 0.5, 1], [hg.x[1] - 0.5, -1]]) for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2, r = hg.A * 0.82, y = r * Math.cos(a), z = r * Math.sin(a);
    out.push(lamp(quad([x, y, z], 6, 6, Y, Z), [nx, 0, 0], k % 4 ? WARM : CYAN));
  }
  // the beacons: red, on the mast tips and the aft mast
  const tips = beacons || defaultBeacons();
  if (outside) for (const p of tips) out.push(lamp(quad(p, 4, 4, Y, Z), [0, 0, 1], BEACON, 'beacon'));
  // the guidance lanes inside the hangar (new): two rows of small lamps on each face, either side of the pads' line, in from the tunnel's end
  if (inside) for (const lane of guidanceLamps()) out.push(lamp(lane.pts, lane.n, LANE, 'chase', lane.i));
  return out;
}

/** The hand-coded drum's mast tips (one on each side), when the built model gives none. */
export function defaultBeacons() {
  const out = [];
  for (let k = 0; k < 8; k++) { const d = FACES[k], r = STATION.apothem + 84, t = [0, -d[2], d[1]]; out.push([-300 + (k * 137) % 600, d[1] * r + t[1] * 40, d[2] * r + t[2] * 40]); }
  out.push([-STATION.L / 2 - 335, 0, 0]);
  return out;
}

/** The guidance lamps of the hangar: [{ pts, n, i }], two rows a face at 70 m off the face's middle (outside the widest pad and its coaming), one every 30 m from the tunnel's end back. */
export function guidanceLamps() {
  const { hangar: hg } = STATION, out = [], A = hg.A, step = 30, off = 72;
  for (let k = 0; k < 8; k++) {
    const d = FACES[k], t = [0, -d[2], d[1]], n = [0, -d[1], -d[2]];
    let i = 0;
    for (let x = hg.x[1] - 24; x > hg.x[0] + 24; x -= step, i++) for (const s of [-1, 1]) {
      const c = [x, d[1] * (A - 0.5) + t[1] * off * s, d[2] * (A - 0.5) + t[2] * off * s];
      out.push({ pts: quad(c, 1.6, 1.6, [1, 0, 0], t), n, i });
    }
  }
  return out;
}

/**
 * The traffic lanes (STATIONS.md 4.3), polylines in the station's frame: an inbound lane for each pad from the approach corridor's far end, through the slot
 * and the tunnel, to the point 100 m over its pad; the outbound is the reverse; a holding loop beyond the corridor. [{ id, kind, width, speed, pad, points }].
 */
export function drumLanes() {
  const { L, slotW, hangar: hg } = STATION, xf = L / 2, far = xf + 250 * 12 + 250, out = [];
  for (const p of PADS) {
    const over = (h) => [p.c[0] + p.up[0] * h, p.c[1] + p.up[1] * h, p.c[2] + p.up[2] * h];
    const inb = [[far, 0, 0], [xf, 0, 0], [hg.x[1], 0, 0], [Math.min(p.c[0] + 60, hg.x[1] - 60), over(180)[1], over(180)[2]], over(100), over(p.size === 'L' ? 24 : p.size === 'M' ? 14 : 9)];
    out.push({ id: `inbound_${p.n}`, kind: 'inbound', width: slotW * 0.6, speed: 70, pad: p.n, points: inb });
    out.push({ id: `outbound_${p.n}`, kind: 'outbound', width: slotW * 0.6, speed: 70, pad: p.n, points: inb.slice().reverse() });
  }
  const R = 1400, hold = [];
  for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; hold.push([far + 600, R * Math.cos(a), R * Math.sin(a)]); }
  out.push({ id: 'holding', kind: 'holding', width: 400, speed: 120, pad: null, points: hold });
  return out;
}
