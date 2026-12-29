// The axes a .glb is read in, turned into the game's: meters, +X fore, +Y starboard (right), +Z up (assets/stations/SPIRE_HANDOVER.md 1). Blender is
// right-handed (+Z up; with the model's fore on +X its starboard is -Y), so the game's frame is Blender's turned over in Y: game = (bx, -by, bz)
// (tools/blender/hdlib.py does the same). What the file holds depends on the exporter's "+Y up" switch:
//   'y'    glTF's own convention and Blender's default export (+Y up on): the file's (X, Y, Z) is Blender's (bx, bz, -by), so game = (X, Z, Y);
//   'z'    "+Y up" off: the file holds Blender's own axes, so game = (X, -Y, Z);
//   'game' the file is already in the game's axes (identity).
// Which one: an override (the loader's option, or the folder's manifest.json `up`), else the file's own word (the scene's or the asset's custom
// property `up` / `sw_up`: "Y" or "Z", which the Blender session sets on the scene), else 'y' (glTF's rule). A yaw (degrees about +Z, the
// manifest's `yawDeg`) turns a model whose fore was built on another axis. Both of the turnovers have a determinant of -1, so a face's outward
// normal is the matrix times the file's own (counterclockwise) cross product (bake.js), never the cross product of the converted points.

/** The 3 x 3 matrices (rows) from the file's axes to the game's. */
export const AXES = {
  y: [[1, 0, 0], [0, 0, 1], [0, 1, 0]],
  z: [[1, 0, 0], [0, -1, 0], [0, 0, 1]],
  game: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
};

/** Which up a document was exported with: the override, the file's own `up` / `sw_up` (scene or asset extras), else 'y'. */
export function upOf(doc, override = 'auto') {
  if (override && override !== 'auto') { const k = String(override).toLowerCase().replace(/^\+/, ''); if (AXES[k]) return k; throw new Error(`unknown up axis "${override}" (y, z or game)`); }
  const ex = (doc && doc.extras) || {}, v = ex.sw_up ?? ex.up;
  if (v != null) { const k = String(v).toLowerCase().replace(/^\+/, ''); if (AXES[k]) return k; }
  return 'y';
}

/** The matrix for an up and a yaw (degrees about the game's +Z, applied after the turnover), as rows. */
export function axisMatrix(up = 'y', yawDeg = 0) {
  const A = AXES[up];
  if (!A) throw new Error(`unknown up axis "${up}"`);
  if (!yawDeg) return A.map((r) => r.slice());
  const a = (yawDeg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), Z = [[c, -s, 0], [s, c, 0], [0, 0, 1]];
  return Z.map((r) => [0, 1, 2].map((j) => r[0] * A[0][j] + r[1] * A[1][j] + r[2] * A[2][j]));
}

/** A file-axes vector in the game's. */
export const toGame = (A, v) => [A[0][0] * v[0] + A[0][1] * v[1] + A[0][2] * v[2], A[1][0] * v[0] + A[1][1] * v[1] + A[1][2] * v[2], A[2][0] * v[0] + A[2][1] * v[1] + A[2][2] * v[2]];

/** Which local axis of an exported node is the Blender object's own up (an empty's): +Y in a 'y' file (the exporter turns local axes too), +Z otherwise. */
export const localUp = (up) => (up === 'y' ? [0, 1, 0] : [0, 0, 1]);
