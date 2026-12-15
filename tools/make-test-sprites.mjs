// A procedural TEST CHARACTER for the sprite-set pipeline (src/render/spritechar.js), standing in for a Blender render
// (tools/blender/render_sprites.py): a simple figure drawn by a small orthographic ray caster from every yaw and every
// elevation band, a few frames of idle and walk, written in the exact manifest format the Blender script writes.
//
//   node tools/make-test-sprites.mjs                 write assets/sprites/test-figure/ (manifest.json and sheet-N.png)
//   node tools/make-test-sprites.mjs --out DIR       elsewhere
//
// The figure has a clear facing marker: a yellow visor on the front of its head, a red pack on its back, a blue left arm and
// an orange right arm, so the yaw and the sides can be read in any frame; its feet are on the anchor. Character space is the
// game's: x fore, y to its right, z up, meters; the camera at yaw a (positive toward its right hand) and elevation e (above) looks
// from the direction (cos e cos a, cos e sin a, sin e).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from './png.mjs';

export const PPM = 32, HEIGHT = 1.76, YAWS = 8, ELEVATIONS = [-25, 0, 30, 60, 85];
const SKIN = [226, 180, 150], SHIRT = [70, 110, 160], ARM_L = [60, 120, 220], ARM_R = [235, 140, 50], PANTS = [58, 58, 78], BOOT = [34, 30, 30], PACK = [190, 50, 50], VISOR = [255, 226, 70], HAIR = [60, 44, 36];

/** The figure's parts at a pose: ellipsoids { c: [x, y, z], r: [rx, ry, rz], col }. pose: { name, k (0..1 of its cycle) }. */
export function figure(name, k) {
  const parts = [], E = (c, r, col) => parts.push({ c, r, col });
  const chain = (a, b, ra, rb, n, col) => { for (let i = 0; i <= n; i++) { const t = i / n, r = ra + (rb - ra) * t; E([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], [r, r, r], col); } };
  const ph = Math.PI * 2 * k, walk = name === 'walk';
  const swing = walk ? Math.sin(ph) : 0, bob = walk ? Math.abs(Math.cos(ph)) * 0.025 : Math.sin(ph) * 0.008;
  const legX = (side) => swing * 0.3 * side, lift = (side) => (walk ? Math.max(0, Math.cos(ph) * side) * 0.08 : 0);
  for (const side of [-1, 1]) { // -1: left (y < 0 would be the left in a right-hand frame; here +y is its right, so left is -y)
    const y = side * 0.1, fx = legX(side);
    chain([0, y, 0.92 + bob], [fx * 0.6, y, 0.5 + lift(side) * 0.5], 0.085, 0.065, 12, PANTS);
    chain([fx * 0.6, y, 0.5 + lift(side) * 0.5], [fx, y, 0.1 + lift(side)], 0.065, 0.055, 10, PANTS);
    E([fx + 0.06, y, 0.05 + lift(side)], [0.13, 0.065, 0.05], BOOT);
    const ax = -fx * 0.9, ay = side * 0.27;
    chain([0, side * 0.23, 1.42 + bob], [ax * 0.5, ay + side * 0.02, 1.15 + bob], 0.055, 0.05, 9, side < 0 ? ARM_L : ARM_R);
    chain([ax * 0.5, ay + side * 0.02, 1.15 + bob], [ax + 0.08, ay + side * 0.02, 0.9 + bob], 0.05, 0.045, 9, side < 0 ? ARM_L : ARM_R);
    E([ax + 0.09, ay + side * 0.02, 0.86 + bob], [0.05, 0.04, 0.05], SKIN);
  }
  E([0, 0, 1.0 + bob], [0.13, 0.17, 0.1], PANTS); // hips
  E([0, 0, 1.28 + bob * 1.4], [0.15, 0.22, 0.24], SHIRT); // chest
  E([0, 0, 1.5 + bob * 1.4], [0.08, 0.1, 0.06], SKIN); // neck
  E([0, 0, 1.62 + bob * 1.4], [0.115, 0.1, 0.125], SKIN); // head
  E([-0.015, 0, 1.68 + bob * 1.4], [0.115, 0.1, 0.09], HAIR);
  E([0.1, 0, 1.64 + bob * 1.4], [0.045, 0.09, 0.03], VISOR); // the visor: the front
  E([-0.2, 0, 1.3 + bob * 1.4], [0.09, 0.15, 0.2], PACK); // the pack: the back
  return parts;
}

/** The camera's frame for yaw a and elevation e (radians): d toward the eye, r the screen's right, u its up (character space). */
export function camera(a, e) {
  const d = [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)];
  return { d, r: [Math.sin(a), -Math.cos(a), 0], u: [-Math.sin(e) * Math.cos(a), -Math.sin(e) * Math.sin(a), Math.cos(e)] };
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The extent of every part along an axis. */
const reach = (p, ax) => Math.hypot(p.r[0] * ax[0], p.r[1] * ax[1], p.r[2] * ax[2]);

/** One picture (RGBA bytes, w × h) of parts from a camera, the anchor (0, 0, 0) at pixel (ax, ay). Flat tones, outlined, alpha all or nothing. */
export function drawFrame(parts, cam, w, h, ax, ay) {
  const depth = new Float32Array(w * h).fill(-Infinity), col = new Array(w * h), nrm = new Array(w * h);
  const L = norm3([cam.d[0] * 0.5 - cam.r[0] * 0.45 + cam.u[0] * 0.7, cam.d[1] * 0.5 - cam.r[1] * 0.45 + cam.u[1] * 0.7, cam.d[2] * 0.5 - cam.r[2] * 0.45 + cam.u[2] * 0.7]);
  for (const p of parts) {
    const cu = dot(p.c, cam.r), cv = dot(p.c, cam.u), er = reach(p, cam.r), ev = reach(p, cam.u);
    const x0 = Math.max(0, Math.floor(ax + (cu - er) * PPM - 1)), x1 = Math.min(w - 1, Math.ceil(ax + (cu + er) * PPM + 1));
    const y0 = Math.max(0, Math.floor(ay - (cv + ev) * PPM - 1)), y1 = Math.min(h - 1, Math.ceil(ay - (cv - ev) * PPM + 1));
    for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
      const sx = (px + 0.5 - ax) / PPM, sy = (ay - py - 0.5) / PPM;
      // the ray: from o along -d, in the ellipsoid's own scaled frame
      const o = [cam.r[0] * sx + cam.u[0] * sy + cam.d[0] * 4 - p.c[0], cam.r[1] * sx + cam.u[1] * sy + cam.d[1] * 4 - p.c[1], cam.r[2] * sx + cam.u[2] * sy + cam.d[2] * 4 - p.c[2]];
      const q = [o[0] / p.r[0], o[1] / p.r[1], o[2] / p.r[2]], e = [-cam.d[0] / p.r[0], -cam.d[1] / p.r[1], -cam.d[2] / p.r[2]];
      const A = dot(e, e), B = 2 * dot(q, e), C = dot(q, q) - 1, D = B * B - 4 * A * C;
      if (D < 0) continue;
      const t = (-B - Math.sqrt(D)) / (2 * A), z = 4 - t; // larger z = nearer the eye
      const k = py * w + px;
      if (z <= depth[k]) continue;
      const n = norm3([(q[0] + e[0] * t) / p.r[0], (q[1] + e[1] * t) / p.r[1], (q[2] + e[2] * t) / p.r[2]]);
      depth[k] = z; col[k] = p.col; nrm[k] = n;
    }
  }
  const out = new Uint8Array(w * h * 4);
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const k = py * w + px, c = col[k];
    if (!c) continue;
    const lam = Math.max(0, dot(nrm[k], L)), tone = [0.55, 0.72, 0.88, 1.02][Math.min(3, Math.floor((0.15 + lam * 0.9) * 4))];
    let edge = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = px + dx, y = py + dy; if (x < 0 || y < 0 || x >= w || y >= h || !col[y * w + x]) { edge = true; break; } }
    const s = edge ? tone * 0.5 : tone;
    out[k * 4] = Math.min(255, c[0] * s); out[k * 4 + 1] = Math.min(255, c[1] * s); out[k * 4 + 2] = Math.min(255, c[2] * s); out[k * 4 + 3] = 255;
  }
  return out;
}
const norm3 = (v) => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/** The set's actions: name → { frames, fps, loop }. */
export const ACTIONS = { idle: { frames: 4, fps: 3, loop: true }, walk: { frames: 6, fps: 8, loop: true } };

/** The whole set: { manifest, sheets: [{ w, h, data }] }, the sheets at most maxSheet pixels a side. */
export function renderTestSet({ maxSheet = 1024 } = {}) {
  // the frame: the same size for every picture, found by projecting every part of every pose from every view
  let rMax = 0, top = 0, bottom = 0;
  for (const [name, A] of Object.entries(ACTIONS)) for (let f = 0; f < A.frames; f++) for (const p of figure(name, f / A.frames)) for (let yi = 0; yi < YAWS; yi++) for (const ed of ELEVATIONS) {
    const cam = camera((yi * Math.PI * 2) / YAWS, (ed * Math.PI) / 180), cu = dot(p.c, cam.r), cv = dot(p.c, cam.u);
    rMax = Math.max(rMax, Math.abs(cu) + reach(p, cam.r)); top = Math.max(top, cv + reach(p, cam.u)); bottom = Math.min(bottom, cv - reach(p, cam.u));
  }
  const w = Math.ceil(rMax * PPM) * 2 + 4, ax = w / 2, ay = Math.ceil(top * PPM) + 2, h = ay + Math.ceil(-bottom * PPM) + 2;
  const cols = Math.floor(maxSheet / w), rowsPer = Math.floor(maxSheet / h), per = cols * rowsPer;
  const sheets = [], rectsOf = {};
  let n = 0;
  const place = (rgba) => {
    const si = Math.floor(n / per), cell = n % per, x = (cell % cols) * w, y = Math.floor(cell / cols) * h;
    if (!sheets[si]) sheets[si] = { w: cols * w, h: rowsPer * h, data: new Uint8Array(cols * w * rowsPer * h * 4) };
    const S = sheets[si];
    for (let r = 0; r < h; r++) S.data.set(rgba.subarray(r * w * 4, (r + 1) * w * 4), ((y + r) * S.w + x) * 4);
    n++;
    return [si, x, y];
  };
  for (const [name, A] of Object.entries(ACTIONS)) {
    const rects = [];
    for (let ei = 0; ei < ELEVATIONS.length; ei++) for (let yi = 0; yi < YAWS; yi++) for (let f = 0; f < A.frames; f++) {
      const cam = camera((yi * Math.PI * 2) / YAWS, (ELEVATIONS[ei] * Math.PI) / 180);
      rects.push(place(drawFrame(figure(name, f / A.frames), cam, w, h, ax, ay)));
    }
    rectsOf[name] = rects;
  }
  // (the last sheet is trimmed to the rows it uses)
  const used = Math.ceil((n - (sheets.length - 1) * per) / cols) * h, last = sheets[sheets.length - 1];
  if (used < last.h) { last.data = last.data.slice(0, last.w * used * 4); last.h = used; }
  const manifest = {
    format: 'space-wanderer-sprite-char', version: 1, id: 'test-figure', name: 'Test figure', generator: 'tools/make-test-sprites.mjs',
    height: HEIGHT, eye: 1.64, ppm: PPM, facing: '+x',
    frame: { w, h }, anchor: { x: ax, y: ay },
    yaws: YAWS, yawsRendered: YAWS, symmetric: false, yawZero: 'front', yawDirection: 'right',
    elevations: ELEVATIONS, sheets: sheets.map((s, i) => ({ color: `sheet-${i}.png`, w: s.w, h: s.h })),
    actions: Object.fromEntries(Object.entries(ACTIONS).map(([k, A]) => [k, { ...A, rects: rectsOf[k] }])),
  };
  return { manifest, sheets };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--out'), out = path.resolve(i >= 0 ? process.argv[i + 1] : path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'sprites', 'test-figure'));
  const { manifest, sheets } = renderTestSet();
  fs.mkdirSync(out, { recursive: true });
  sheets.forEach((s, k) => fs.writeFileSync(path.join(out, `sheet-${k}.png`), encodePng(s)));
  fs.writeFileSync(path.join(out, 'manifest.json'), `${JSON.stringify(manifest)}\n`);
  console.log(`wrote ${out}: ${sheets.length} sheet(s), frame ${manifest.frame.w}x${manifest.frame.h}, anchor (${manifest.anchor.x}, ${manifest.anchor.y}), ${Object.entries(manifest.actions).map(([k, a]) => `${k} x${a.frames}`).join(', ')}`);
}
