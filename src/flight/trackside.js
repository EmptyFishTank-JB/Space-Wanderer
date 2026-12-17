// The trackside kit (assets/props/trackside: the user's 186 pieces) as a water course uses it: the placings of a course file, what a racer can hit (footprint boxes), and what the card
// draws each frame (which placings are in view, at which level of detail, grouped by piece and level: ONE instanced draw each). Pure: no DOM, tested in Node. The pieces' own files are
// baked here into vertex buffers (bakePiece) once, fetched lazily when a course that uses them is raced (Kit); the card's side is gpu-props-draw.js.
// Frame: a piece's +X is the way the racers go past it, +Y to their right, +Z up from the ground or the water; a placing's heading turns +X, radians from east, left positive:
//   track (x east, y north) = placing + px * (cos h, sin h) + py * (sin h, -cos h).
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const KIT_URL = 'assets/props/trackside/';
/** What the card draws at most in a frame (triangles): past it the farthest placings go down a level, then out. The handover's worst case is 850,000 round the racer at once. */
export const TRI_CAP = 900000;
/** The level-of-detail distances (m) at a picture height: 0 to 120 m, 1 to 450 m, 2 beyond at 1080p; nearer at smaller pictures, farther at larger. */
export function lodDistances(H) { const k = clamp(H / 1080, 0.5, 1.5); return [120 * k, 450 * k]; }
/** The level of a piece `d` meters off (the distance to its near side). */
export const lodAt = (d, dist) => (d < dist[0] ? 0 : d < dist[1] ? 1 : 2);
export const KINDS = ['gate', 'wall', 'tube', 'dress'];

/** A course file's placings: positions, heading, piece, kind, whether it rides the swell, and each one's bounding sphere (centre, radius). `table`: data/harbor-run-pieces.json. */
export function placingsOf(course, table) {
  const { ids, kinds, place } = course.props, n = place.length, pos = new Float32Array(n * 4), sph = new Float32Array(n * 4), piece = new Uint16Array(n), kind = new Uint8Array(n), float = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const [pi, x, y, z, hd, ki] = place[i], T = table[ids[pi]], b = T.bounds, c = Math.cos(hd), s = Math.sin(hd);
    pos.set([x, y, z, hd], i * 4); piece[i] = pi; kind[i] = ki;
    float[i] = course.props.kinds[ki] !== 'tube' && z > -5 ? 1 : 0; // (the sunk tubes, covers and rings stay put; the rest stands on the sea)
    const cx = (b[0][0] + b[1][0]) / 2, cy = (b[0][1] + b[1][1]) / 2, cz = (b[0][2] + b[1][2]) / 2;
    sph.set([x + cx * c + cy * s, y + cx * s - cy * c, z + cz, Math.hypot(b[1][0] - b[0][0], b[1][1] - b[0][1], b[1][2] - b[0][2]) / 2], i * 4);
  }
  return { n, ids, kinds, pos, sph, piece, kind, float, table, lights: ids.map((id) => (id === 'water_gantry_start' ? 1 : 0)) };
}

/**
 * What a racer can hit: an oriented box per footprint box of a `gate`, `wall` or `tube` placing (the speeder's obstacles: x, y centre, hx, hy half sides, c, s the piece's +X on the
 * track, h the top over the water, r the bounding circle for the index). A piece raced through (`through: { halfWidth }`) is its two sides: a tube is run along its Y (its opening across X),
 * a ring along X (its opening across Y).
 */
export function solidsOf(P) {
  const out = [];
  for (let i = 0; i < P.n; i++) {
    const kind = P.kinds[P.kind[i]];
    if (kind !== 'gate' && kind !== 'wall' && kind !== 'tube') continue;
    const T = P.table[P.ids[P.piece[i]]], [x, y, z, hd] = P.pos.subarray(i * 4, i * 4 + 4), c = Math.cos(hd), s = Math.sin(hd);
    let boxes = T.footprint || [];
    if (T.through) {
      const b = T.bounds, hw = T.through.halfWidth, top = b[1][2];
      boxes = kind === 'tube'
        ? [[hw, b[0][1], b[1][0], b[1][1], top], [b[0][0], b[0][1], -hw, b[1][1], top]]
        : [[b[0][0], hw, b[1][0], b[1][1], top], [b[0][0], b[0][1], b[1][0], -hw, top]];
    }
    for (const [x0, y0, x1, y1, top] of boxes) {
      if (x1 - x0 < 0.05 || y1 - y0 < 0.05) continue;
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hx = (x1 - x0) / 2, hy = (y1 - y0) / 2;
      out.push({ x: x + cx * c + cy * s, y: y + cx * s - cy * c, r: Math.hypot(hx, hy), hx, hy, c, s, h: z + top, kind: 'wall', name: P.ids[P.piece[i]], box: true });
    }
  }
  return out;
}

/** The countdown's lights on the start gantries: 0 dark, 1..5 the lamps lit (one every fifth of the count), 6 green once the race is on (for a few seconds). */
export function startLights(phase, t, countdown) {
  if (phase === 'grid') return clamp(Math.ceil(((t + countdown) / countdown) * 5 - 1e-9), 0, 5);
  return t < 3 ? 6 : 0;
}

/**
 * What is drawn this frame. view: { eye [x, y, z] (track frame, m), f, r, u (the camera's axes in it), W, H, focal, lit (the start's lights), arm, sea (h(x, y) -> the swell's height, m) }.
 * Returns { groups: [{ id, level, count, tris, inst }], tris, draws, placed, culled, byLevel } where inst is 8 floats an instance (x, y, z, heading; lit, arm, 0, 0).
 * A placing is out if its bounding sphere is behind the eye, outside the view's pyramid or too small for its distance; the rest take their level from the distance to their near side,
 * and past `cap` triangles the farthest are lowered a level, then dropped.
 */
export function planProps(P, view, o = {}) {
  const { eye, f, r, u, W, H, focal } = view, dist = o.dist || lodDistances(H), cap = o.cap ?? TRI_CAP, tanX = W / (2 * focal), tanY = H / (2 * focal), nx = Math.sqrt(1 + tanX * tanX), ny = Math.sqrt(1 + tanY * tanY);
  const sel = [], by = [0, 0, 0];
  let tris = 0, culled = 0;
  for (let i = 0; i < P.n; i++) {
    const q = P.sph, rad = q[i * 4 + 3], dx = q[i * 4] - eye[0], dy = q[i * 4 + 1] - eye[1], dz = q[i * 4 + 2] - eye[2];
    const z = dx * f[0] + dy * f[1] + dz * f[2], d = Math.hypot(dx, dy, dz);
    if (z < -rad || Math.abs(dx * r[0] + dy * r[1] + dz * r[2]) > z * tanX + rad * nx || Math.abs(dx * u[0] + dy * u[1] + dz * u[2]) > z * tanY + rad * ny || d - rad > 1500 + 60 * rad) { culled++; continue; }
    const lv = lodAt(Math.max(0, d - rad), dist), T = P.table[P.ids[P.piece[i]]].tris;
    sel.push({ i, d: d - rad, lv, tris: T[lv] });
    tris += T[lv];
  }
  if (tris > cap) {
    sel.sort((a, b) => b.d - a.d); // (the farthest first)
    for (const s of sel) {
      if (tris <= cap) break;
      const T = P.table[P.ids[P.piece[s.i]]].tris;
      while (s.lv < 2 && tris > cap) { tris -= T[s.lv] - T[s.lv + 1]; s.lv++; s.tris = T[s.lv]; }
      if (tris > cap) { tris -= s.tris; s.tris = 0; s.lv = -1; }
    }
  }
  const groups = new Map();
  tris = 0;
  for (const s of sel) {
    if (s.lv < 0) { culled++; continue; }
    const k = P.piece[s.i] * 3 + s.lv;
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { id: P.ids[P.piece[s.i]], level: s.lv, items: [], tris: 0 }));
    g.items.push(s.i); g.tris += s.tris; tris += s.tris; by[s.lv]++;
  }
  const out = [];
  for (const g of groups.values()) {
    const inst = new Float32Array(g.items.length * 8);
    g.items.forEach((i, j) => {
      const o8 = j * 8, z = P.pos[i * 4 + 2] + (P.float[i] && view.sea ? view.sea(P.pos[i * 4], P.pos[i * 4 + 1]) : 0);
      inst[o8] = P.pos[i * 4]; inst[o8 + 1] = P.pos[i * 4 + 1]; inst[o8 + 2] = z; inst[o8 + 3] = P.pos[i * 4 + 3];
      inst[o8 + 4] = P.lights[P.piece[i]] ? view.lit || 0 : 0; inst[o8 + 5] = view.arm || 0;
    });
    out.push({ id: g.id, level: g.level, count: g.items.length, tris: g.tris, inst });
  }
  return { groups: out, tris, draws: out.length, placed: by[0] + by[1] + by[2], culled, byLevel: by };
}

// ───────── a piece's file, baked for the card ─────────
export const STRIDE = 24; // bytes a vertex: position (3 floats), normal (4 signed bytes), color and alpha (4 unsigned), part and flags (4 unsigned)
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
/** The part number the shader moves or lights: 0 the body, n a start gantry's `light_n`, 6 a checkpoint's `arm`. */
export const partOf = (name) => { const m = /^light_(\d)$/.exec(name); return m ? +m[1] : name === 'arm' ? 6 : 0; };
export const FLAGS = { emissive: 1, lens: 2 };
/**
 * A piece's three levels as vertex data: { levels: [{ buf: ArrayBuffer, nOpaque, nClear }] } (triangles fanned from the convex faces; the clear ones (alpha under 1) last, drawn after).
 * J: the piece's file; MAT: materials.json.
 */
export function bakePiece(J, MAT) {
  const mats = J.materials.map((n) => MAT.materials[n] || { color: '#ff00ff' });
  const levels = J.lods.map((L) => {
    const V = L.vertices, sc = 1 / L.scale, solid = [], clear = [];
    for (const part of L.parts) {
      const pn = partOf(part.name), lamp = pn >= 1 && pn <= 5;
      for (const F of part.faces) {
        const m = mats[F[0]], names = J.materials[F[0]], idx = F.slice(1), rgb = hex(m.color), a = Math.round((m.alpha ?? 1) * 255);
        // (the face's normal by Newell's sum: the winding is outward as the numbers read)
        let nx = 0, ny = 0, nz = 0;
        for (let k = 0; k < idx.length; k++) {
          const p = idx[k] * 3, q = idx[(k + 1) % idx.length] * 3;
          nx += (V[p + 1] - V[q + 1]) * (V[p + 2] + V[q + 2]); ny += (V[p + 2] - V[q + 2]) * (V[p] + V[q]); nz += (V[p] - V[q]) * (V[p + 1] + V[q + 1]);
        }
        const nl = Math.hypot(nx, ny, nz) || 1, flags = (m.emissive ? FLAGS.emissive : 0) | (lamp && names === 'UnlitLens' ? FLAGS.lens : 0);
        const face = { idx, n: [nx / nl, ny / nl, nz / nl], rgb, a, part: pn, flags };
        (a < 255 ? clear : solid).push(face);
      }
    }
    const tri = (l) => l.reduce((s, f) => s + f.idx.length - 2, 0), nS = tri(solid), nC = tri(clear), buf = new ArrayBuffer((nS + nC) * 3 * STRIDE);
    const f32 = new Float32Array(buf), i8 = new Int8Array(buf), u8 = new Uint8Array(buf);
    let v = 0;
    const put = (F, k) => {
      const w = v * (STRIDE / 4), b = v * STRIDE, p = k * 3;
      f32[w] = V[p] * sc; f32[w + 1] = V[p + 1] * sc; f32[w + 2] = V[p + 2] * sc;
      i8[b + 12] = Math.round(F.n[0] * 127); i8[b + 13] = Math.round(F.n[1] * 127); i8[b + 14] = Math.round(F.n[2] * 127);
      u8[b + 16] = F.rgb[0]; u8[b + 17] = F.rgb[1]; u8[b + 18] = F.rgb[2]; u8[b + 19] = F.a; u8[b + 20] = F.part; u8[b + 21] = F.flags;
      v++;
    };
    for (const list of [solid, clear]) for (const F of list) for (let k = 1; k + 1 < F.idx.length; k++) { put(F, F.idx[0]); put(F, F.idx[k]); put(F, F.idx[k + 1]); }
    return { buf, nOpaque: nS * 3, nClear: nC * 3 };
  });
  return { id: J.id, levels, pivots: J.pivots || {} };
}

/** The kit's pieces a course uses, fetched when first wanted (a course that uses them is raced) and baked: ready() once every one is in. fetchJson(url) -> the parsed file. */
export class Kit {
  constructor(ids, fetchJson, base = KIT_URL) { this.ids = ids; this.fetchJson = fetchJson; this.base = base; this.pieces = new Map(); this.state = 'idle'; this.error = null; this.bytes = 0; }
  ready() { return this.state === 'ready'; }
  /** Begin the fetch (once). Resolves with the kit. */
  start() {
    if (this.promise) return this.promise;
    this.state = 'loading';
    this.promise = (async () => {
      const MAT = await this.fetchJson(`${this.base}materials.json`);
      await Promise.all(this.ids.map(async (id) => { const p = bakePiece(await this.fetchJson(`${this.base}${id}.json`), MAT); this.pieces.set(id, p); for (const L of p.levels) this.bytes += L.buf.byteLength; }));
      this.state = 'ready'; return this;
    })().catch((e) => { this.state = 'failed'; this.error = e; console.warn('The trackside kit would not load:', e); return this; });
    return this.promise;
  }
}
