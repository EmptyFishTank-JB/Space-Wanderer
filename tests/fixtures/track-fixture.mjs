// A small synthetic tube track in the handover format (track.json, geometry.json, materials.json, textures/), for the importer's tests:
// a banked, rolling circle of 60 m radius, a point every 3 m, in four segments, with the markers and the three sections. The tube's
// walls are a superellipse ring of quads with a texture on them; the light chunks are coarser, the outside parts a rail with a light
// strip. `make(overrides)` returns the files in memory; `write(dir, files)` puts them on disk; run it directly to write a folder:
//   node tests/fixtures/track-fixture.mjs <dir>        (the folder's name must be the track's id: "fixture-loop")
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from '../../tools/png.mjs';

export const ID = 'fixture-loop';
const R = 60, N = 120, SEGS = 4, SIDES = 16, D2R = Math.PI / 180;
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sgnpow = (v, e) => Math.sign(v) * Math.abs(v) ** e;

/** The ride line: the circle's points, starting at the origin heading +X, turning to starboard (+Y), a gentle rise and fall. */
function line() {
  const P = [], at = (k) => { const a = (2 * Math.PI * k) / N; return [R * Math.sin(a), R * (1 - Math.cos(a)), 3 * Math.sin(2 * a)]; };
  for (let k = 0; k < N; k++) P.push(at(k));
  return P.map((p, k) => {
    const t = unit(sub(P[(k + 1) % N], P[(k + N - 1) % N])), z = [0, 0, 1], up = unit(sub(z, t.map((v) => v * dot(z, t))));
    const q = k / N, section = q < 0.5 ? 'tube' : q < 0.75 ? 'half' : 'trough';
    return { x: r4(p[0]), y: r4(p[1]), z: r4(p[2]), up: up.map((v) => r4(v)), tilt: r4(8 * Math.sin(2 * Math.PI * q)), section, hw: 30 + (section === 'tube' ? 0 : 4), hh: 24, n: 2 + (section === 'tube' ? 0 : 1), ...(k % 10 === 0 ? { cage: true } : {}) };
  });
}
const frameOf = (p, next, prev) => { const t = unit(sub(next, prev)), up = p.up, side = unit(cross(up, t)); return { c: [p.x, p.y, p.z], side, up, t }; };

/** The geometry: per segment a near chunk (the walls, a floor guide, a ring frame at its start, glass lamps), a light chunk and an outside one. */
function geometry(pts) {
  const exterior = [], parts = [], per = N / SEGS;
  const ring = (k, sides) => {
    const p = pts[k % N], F = frameOf(p, [pts[(k + 1) % N].x, pts[(k + 1) % N].y, pts[(k + 1) % N].z], [pts[(k + N - 1) % N].x, pts[(k + N - 1) % N].y, pts[(k + N - 1) % N].z]);
    return Array.from({ length: sides }, (_, i) => {
      const a = (2 * Math.PI * i) / sides, x = p.hw * sgnpow(Math.cos(a), 2 / p.n), y = p.hh * sgnpow(Math.sin(a), 2 / p.n);
      return F.c.map((c, j) => r4(c + F.side[j] * x + F.up[j] * y));
    });
  };
  let id = 0;
  const face = (material, vertices, uv) => { const f = { id: `f${id++}`, material, vertices, ...(uv ? { uv } : {}) }; exterior.push(f); return f.id; };
  for (let s = 0; s < SEGS; s++) {
    for (const [suffix, sides, step] of [['', SIDES, 3], ['_lod1', 8, 10]]) {
      const ids = [];
      for (let k = s * per; k < (s + 1) * per; k += step) {
        const a = ring(k, sides), b = ring(k + step, sides);
        for (let i = 0; i < sides; i++) {
          const j = (i + 1) % sides, u0 = i / sides * 4, u1 = (i + 1) / sides * 4, v0 = (k - s * per) / 6, v1 = (k + step - s * per) / 6;
          // (wound inward: the walls are seen from inside the tube)
          ids.push(face(i % 8 === 0 && !suffix ? 'floor_guide' : 'wall', [a[i], b[i], b[j], a[j]], [[u0, v0], [u0, v1], [u1, v1], [u1, v0]]));
        }
      }
      if (!suffix) {
        // the ring frame at the segment's start: a quad strip on the wall's inside edge; and glass lamps
        const a = ring(s * per, SIDES), c = pts[s * per];
        for (let i = 0; i < SIDES; i += 4) ids.push(face('frame', [a[i], a[(i + 1) % SIDES], a[(i + 1) % SIDES].map((v, j) => r4(v + 0.4 * (c['xyz'[j]] - v) / 30)), a[i].map((v, j) => r4(v + 0.4 * (c['xyz'[j]] - v) / 30))]));
        ids.push(face('glass', [a[2], a[3], a[3].map((v) => r4(v + 0.1)), a[2].map((v) => r4(v + 0.1))]));
      }
      parts.push({ name: `seg_${String(s).padStart(3, '0')}${suffix}`, list: 'exterior', faces: ids });
    }
    const out = [], a = ring(s * per + per / 2, SIDES), t = (v, d) => v.map((x) => r4(x + d));
    out.push(face('rail', [a[0], t(a[0], 0.3), t(a[1], 0.3), a[1]]), face('light_strip', [a[1], t(a[1], 0.1), t(a[2], 0.1), a[2]]));
    parts.push({ name: `seg_${String(s).padStart(3, '0')}_out`, list: 'exterior', faces: out });
  }
  return { schema: 1, assetType: 'track', track: { id: ID, name: 'Fixture loop', units: 'meters', axes: { x: 'fore', y: 'starboard', z: 'up' } }, exterior, parts };
}

/** The files of a good track (what overrides change: a function that gets { track, geometry, materials, textures } to edit). */
export function make(edit = null) {
  const points = line(), at = (k) => [points[k].x, points[k].y, points[k].z];
  const markers = { start: at(0), check_1: at(30), check_2: at(60), check_3: at(90), pickup_boost_a: at(15), pickup_boost_b: at(75), pickup_overcharge_a: at(45) };
  for (let i = 1; i <= 8; i++) markers[`grid_${i}`] = at(N - i);
  const tile = { w: 8, h: 8, data: new Uint8Array(8 * 8 * 4) };
  for (let i = 0; i < 64; i++) { const c = (i % 8 < 4) === ((i >> 3) < 4) ? [120, 124, 132] : [92, 96, 106]; tile.data.set([...c, 255], i * 4); }
  const files = {
    track: { schema: 1, assetType: 'track', id: ID, name: 'Fixture loop', units: 'meters', axes: { x: 'fore', y: 'starboard', z: 'up' }, closed: true, points, markers },
    geometry: geometry(points),
    materials: { format: `${ID}-materials`, version: 1, materials: {
      wall: { label: 'Tube wall', color: '#787c84', texture: 'wall.png' }, floor_guide: { label: 'Floor guide', color: '#e0a030' }, frame: { label: 'Ring frame', color: '#505660' },
      glass: { label: 'Lamp glass', color: '#6fb0c8', transparent: true, tint: '#4a879b', alpha: 0.4 }, rail: { label: 'Rail', color: '#b0b4bc' }, light_strip: { label: 'Light strip', color: '#9ff0ff', emissive: true },
    } },
    textures: { 'wall.png': encodePng(tile) },
  };
  if (edit) edit(files);
  return files;
}
/** Files on disk as a track folder: dir/track.json, geometry.json, materials.json, textures/*.png. */
export function write(dir, files = make()) {
  fs.mkdirSync(path.join(dir, 'textures'), { recursive: true });
  for (const f of ['track', 'geometry', 'materials']) fs.writeFileSync(path.join(dir, `${f}.json`), JSON.stringify(files[f]));
  for (const [n, b] of Object.entries(files.textures)) fs.writeFileSync(path.join(dir, 'textures', n), b);
  return dir;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { if (!process.argv[2]) { console.log('usage: node tests/fixtures/track-fixture.mjs <dir>'); process.exit(1); } console.log(write(path.resolve(process.argv[2]))); }
