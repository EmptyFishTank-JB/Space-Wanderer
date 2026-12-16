// The chunks of a track, as the card's track store (gpu-track.js) reads them: one list of { id, at (the chunk's middle in the track's own frame, m), rad (m), pose (what the
// session turns into the world pose), levels: [{ to (the reach of this level, m), parts(hand) -> [{ key, polys, out }] }] }, built once and kept on the track.
//   tubeSource     a tube's chunks (src/flight/tubemesh.js): seg_000, seg_000_lod1, seg_000_lod2 and their outsides (_out), the processor's own levels (LODS)
//   builtSource    a built raceway's deck chunks (src/flight/builtmesh.js): near and far, by day and by night
//   blenderSource  a Blender-made tube track (src/tracks/model.js: unpackChunk, chunksOf, trackTexture): its segments' near, light and outside chunks, no session needs to know
//                  them: the polygons are made from the module as the tube's own are (a normal from the winding, the material's color and texture, glass and lamps by role)
// Pure: no WebGL.
import { meshesOf as tubeMeshes, chunkMesh, chunkName, LODS } from './tubemesh.js';
import { meshesOf as builtMeshes } from './builtmesh.js';
import { partName } from './gpu-track.js';
import { unpackChunk, trackTexture } from '../tracks/model.js';

/** A tube's chunks: its three levels (the processor's reach for each) and their parts (the inside; the outside where there is one). */
export function tubeSource(track) {
  if (track.gpuSrc) return track.gpuSrc;
  const M = tubeMeshes(track);
  const chunks = M.chunks.map((ch) => ({
    id: chunkName(ch.k), at: ch.anchor.c, rad: ch.rad, pose: { p: ch.anchor.c, f: ch.anchor.T, r: ch.anchor.R, u: ch.anchor.U },
    levels: LODS.map((L, lod) => ({
      to: L.to,
      parts: () => {
        const m = chunkMesh(track, ch.k, lod), base = chunkName(ch.k, 0);
        return m.outer.length ? [{ key: partName(base, lod), polys: m.inner }, { key: partName(base, lod, true), polys: m.outer, out: true }] : [{ key: partName(base, lod), polys: m.inner }];
      },
    })),
  }));
  return (track.gpuSrc = { kind: 'tube', chunks });
}

/** A built raceway's deck chunks: near (the slab's markings, rails, braces) up to 420 m, far beyond it; each with its night version (the lamps' pools laid on the deck). */
export function builtSource(track) {
  if (track.gpuSrc) return track.gpuSrc;
  const M = builtMeshes(track);
  const chunks = M.chunks.map((c) => ({
    id: `deck${c.id}`, at: [c.ax, c.ay, c.az], rad: c.rad, pose: { ax: c.ax, ay: c.ay, az: c.az, hd: c.hd },
    levels: [
      { to: 420, parts: (h) => [{ key: `deck${c.id}:near${h.night ? ':night' : ''}`, polys: h.night ? c.nearNight : c.near }] },
      { to: Infinity, parts: (h) => [{ key: `deck${c.id}:far${h.night ? ':night' : ''}`, polys: h.night ? c.farNight : c.far }] },
    ],
  }));
  return (track.gpuSrc = { kind: 'built', chunks });
}

/** A polygon's unit normal by Newell's rule (any winding, any number of corners). */
function newell(pts) {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]); }
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/**
 * A Blender chunk (src/tracks/model.js) as the game's model polygons, in a frame of its own: x east, y SOUTH, z up (the frame the lava strips use, so the chunk's anchor takes the
 * pose { f: [1, 0, 0], r: [0, -1, 0], u: [0, 0, 1] }), its middle (chunk.c) the origin. Each face: its corners (a Blender mesh's y is the track's north, so it is turned over: the
 * winding comes out the right way), the normal from the winding, the material's color (its average; lit by the star as any panel), its texture and texels where it has one
 * (the textured material's face carries uv), a glass material as glass, one that glows as a lamp. Walls are seen from inside and out: `noCull`.
 */
export function blenderPolys(track, chunk) {
  const c = chunk.c, out = [];
  for (const f of unpackChunk(track, chunk)) {
    const mat = track.materials[f.material] || {}, pts = f.pts.map((p) => [p[0] - c[0], -(p[1] - c[1]), p[2] - c[2]]);
    if (pts.length < 3) continue;
    const q = { pts, n: newell(pts), c: mat.avg || [128, 128, 132], kind: mat.glow > 0 ? 'lamp' : mat.glass ? 'glass' : 'ext', noCull: true };
    if (f.uv && mat.tex) { q.uv = f.uv; q.tex = trackTexture(track, f.material); }
    if (mat.glass && mat.tint) q.c = mat.tint;
    out.push(q);
  }
  return out;
}

/** The reach of a Blender track's near chunks and the light ones past them (m), as the tube's own LODS are for the procedural kind. */
export const BLENDER_LODS = [LODS[0].to * 1.5, Infinity];

/**
 * A Blender track module's chunks, by segment: the near chunk (and its outside where the module has one) up to BLENDER_LODS[0], the light chunk (and its outside, where there is
 * one) beyond. The segment's sphere is its chunks' own: where the importer put its middle and radius (chunk.c, chunk.r). Segments with no light chunk use the near one for both levels.
 */
export function blenderSource(track) {
  if (track.gpuSrc) return track.gpuSrc;
  const chunks = [];
  for (const e of track.bySeg || []) {
    const C = (i) => (i >= 0 ? track.chunks[i] : null), near = C(e.near), nearOut = C(e.nearOut), lod1 = C(e.lod1), lod1Out = C(e.lod1Out);
    const first = near || lod1;
    if (!first) continue;
    const mk = (a, b, lod) => () => [a, b].filter(Boolean).map((ch) => ({ key: partName(`${track.id}:${ch.name.replace(/_(lod1|out)/g, '')}`, lod, ch.out), polys: () => blenderPolys(track, ch), out: !!ch.out }));
    const members = [near, nearOut, lod1, lod1Out].filter(Boolean), rad = Math.max(...members.map((ch) => ch.r)), at = first.c;
    chunks.push({
      id: `${track.id}:seg_${String(e.seg).padStart(3, '0')}`, at, rad, pose: { p: at, f: [1, 0, 0], r: [0, -1, 0], u: [0, 0, 1] },
      levels: [{ to: BLENDER_LODS[0], parts: mk(near || lod1, nearOut, 0) }, { to: Infinity, parts: mk(lod1 || near, lod1Out, 1) }],
    });
  }
  return (track.gpuSrc = { kind: 'blender', chunks });
}
