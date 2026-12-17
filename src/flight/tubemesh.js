// The look of a tube track (src/flight/tubetrack.js), in the game's model format (flat panels, meters; x ahead, y to starboard, z up), built procedurally, in the spirit of the user's
// own tube kits (assets/concepts/racing/tube/): pale paneled hulls with cyan light strips and orange chevrons, ring frames and a ring gate with cyan lights, T and H pylons.
// Three LOOKS, one for each piece of the line (a closed tube changes look at a ring frame):
//   CLEAR   clear glass: a faint tint (the lattice of kind 'shield': a screen-door of dots and a panel grid that the alpha test leaves clear, drawn from either side, so the world
//           shows through), a few longitudinal edge lines and thin ring frames.
//   FRAMED  framed glass: ring frames every 12 m, eight longitudinal rails, the glass tint, the road strip on the floor line and the light strips.
//   OPAQUE  solid paneled walls (inside and out), light strips, ring frames, the half-pipe's rim; cheaper to draw.
// Both CPU and GPU paths draw these as they draw any model: a model is { mesh: 'built', poly } and its polygons are plain ({ pts, n, c, kind, tag, uv, tex }).
// The line is cut into CHUNKS of 60 m, each a model in its own frame (its anchor: the line's point at its middle, T, R, U there); a chunk has three levels of detail, picked by
// the distance (LODS), so only what is near is drawn in detail: the session hands out the chunks in front of the camera within 1.5 km.
// Also here: the ring gates (by state), the power-up crystal, and the guide chevrons along the racing line.
import { TUBE, wallAt, PYLON } from './tubetrack.js';
import { pack } from '../walk/raster.js';

export const CHUNK = 50; // m of line in a chunk
/** The levels of detail: spacing of the rings (m), sides round a closed tube, and the distance (m) up to which it is used. */
export const LODS = [{ dr: 5, n: 24, to: 160 }, { dr: 12.5, n: 12, to: 600 }, { dr: 25, n: 6, to: 1400 }];
/** The budgets (triangles, inside and outside together) the tests hold the meshes to: the nearest chunks may be up to about 3000, the rest 300 to 800. */
export const BUDGET = { chunk: [3000, 800, 450], gate: 700, crystal: 80 };
/** A chunk's name (the track's own parts: seg_000, its lighter versions seg_000_lod1, seg_000_lod2; the outside parts add _out). */
export const chunkName = (k, lod = 0) => `seg_${String(k).padStart(3, '0')}${lod ? `_lod${lod}` : ''}`;
const FRAME_EVERY = { opaque: 24, framed: 12, clear: 36 }; // (all multiples of 12)

const C = {
  panel: [[200, 205, 212], [184, 190, 198]], road: [92, 98, 108], dark: [66, 72, 84], white: [232, 235, 240], outer: [214, 218, 224], cyan: [90, 228, 255], orange: [246, 150, 48], rail: [92, 98, 110], edge: [160, 212, 232],
  pylon: [112, 118, 128], pylonDark: [78, 84, 96], tint: [130, 182, 210],
};
const GATE_COLORS = { next: [90, 235, 255], done: [70, 170, 110], far: [255, 185, 80], start: [255, 255, 255] };

// ───────── the glass: a lattice with the alpha test (kind 'shield': render.js, gpu-models.js) ─────────
const glassCache = {};
/** The glass tint's texture: texels of 0.5 m; the panel grid (one line every 16 texels, 8 m) and a screen-door of dots; the rest clear. density: 0..1 of the dots. */
export function glassTexture(density = 1) {
  const key = density >= 1 ? 'full' : 'light';
  if (glassCache[key]) return glassCache[key];
  const w = 16, h = 16, data = new Uint32Array(w * h), line = pack(C.edge, 255), dot = pack(C.tint, 255), none = pack([0, 0, 0], 0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const on = (x & 1) === 0 && (y & 1) === 0 && ((x >> 1) + (y >> 1)) % (density >= 1 ? 2 : 4) === 0;
    data[y * w + x] = x === 0 || y === 0 ? line : on ? dot : none;
  }
  return (glassCache[key] = { w, h, data, wrap: true });
}
const TX = 0.5; // m a texel

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const mulc = (c, k) => c.map((v) => Math.max(0, Math.min(255, Math.round(v * k))));

/** The chunk's anchor and a rough radius (m), without its mesh. */
export function chunkInfo(track, k) {
  const M = meshesOf(track);
  return M.chunks[k];
}
export const chunkCount = (track) => meshesOf(track).chunks.length;

/** The chunks of a track, built once (cheap: just their frames; the meshes are made when first wanted): [{ k, s0, s1, sm, anchor: { c, T, R, U }, rad, pylons }]. */
export function meshesOf(track) {
  if (track.meshes) return track.meshes;
  const tube = track.tube, n = Math.ceil(tube.L / CHUNK), chunks = [];
  for (let k = 0; k < n; k++) {
    const s0 = (k * tube.L) / n, s1 = ((k + 1) * tube.L) / n, sm = (s0 + s1) / 2, q = tube.tubeAt(sm), pyl = track.pylons.filter((p) => p.s >= s0 && p.s < s1);
    let rad = 0;
    for (let s = s0; s <= s1 + 1e-6; s += (s1 - s0) / 6) { const a = tube.tubeAt(s); rad = Math.max(rad, Math.hypot(a.center[0] - q.center[0], a.center[1] - q.center[1], a.center[2] - q.center[2]) + a.radius + 6); }
    for (const p of pyl) for (const g of p.legs) rad = Math.max(rad, Math.hypot(g.x - q.center[0], g.y - q.center[1], g.gz - q.center[2]) + 8 + Math.max(0, (g.wf || 0) - 3.6) * 0.75); // (a tall column's wide foot reaches out too)
    chunks.push({ k, s0, s1, sm, anchor: { c: q.center, T: q.tangent, R: q.binormal, U: q.normal }, rad, pylons: pyl, lods: [null, null, null] });
  }
  track.meshes = { chunks, gates: new Map(), crystals: new Map() };
  return track.meshes;
}

/** A chunk's polygons at a level of detail (0 near .. 2 far), cached: { name, inner, outer } (arrays of { pts, n, c, kind, tag, uv, tex }) in the chunk's frame. The outside (the opaque skin's outer face, the frames' outer faces) is its own part, left out while the player is in a closed tube. */
export function chunkMesh(track, k, lod = 0) {
  const ch = chunkInfo(track, k);
  if (ch.lods[lod]) return ch.lods[lod];
  return (ch.lods[lod] = buildChunk(track, ch, lod));
}

function buildChunk(track, ch, lod) {
  const tube = track.tube, { c: C0, T: T0, R: R0, U: U0 } = ch.anchor, LD = LODS[lod], inner = [], outer = [];
  const L = (p) => { const d = sub(p, C0); return [dot(d, T0), dot(d, R0), dot(d, U0)]; };
  const Ld = (v) => [dot(v, T0), dot(v, R0), dot(v, U0)];
  const quad = (pts, n, col, kind = 'ext', tag, extra, out = inner) => { const o = { pts, n, c: col, kind }; if (tag) o.tag = tag; if (extra) Object.assign(o, extra); out.push(o); };
  const nr = Math.max(1, Math.round((ch.s1 - ch.s0) / LD.dr)), dr = (ch.s1 - ch.s0) / nr, rings = [];
  for (let i = 0; i <= nr; i++) { const s = ch.s0 + i * dr, q = tube.tubeAt(s); rings.push({ s, q, h: Math.min(Math.PI, q.span.half), look: q.span.look, kind: q.span.kind, W: new Map() }); }
  // (the wall of ring i at angle th: cached; a point off m inside (+) or outside (-) it, in the chunk's frame; the unit inward normal, likewise)
  const wl = (i, th) => { const R = rings[i], key = Math.round(th * 1e6); let w = R.W.get(key); if (!w) R.W.set(key, (w = wallAt(R.q, th))); return w; };
  const at = (i, th, off = 0) => { const R = rings[i], w = wl(i, th); return L([R.q.center[0] + w.off[0] + w.n[0] * off, R.q.center[1] + w.off[1] + w.n[1] * off, R.q.center[2] + w.off[2] + w.n[2] * off]); };
  const inn = (i, th) => Ld(wl(i, th).n), outv = (i, th) => inn(i, th).map((v) => -v);
  const nSide = LD.n;
  const thetaOf = (i, j, n = nSide) => { const h = rings[i].h; return -h + (2 * h * j) / n; };
  for (let i = 0; i < nr; i++) {
    const look = rings[i].look, ra = rings[i], rb = rings[i + 1], open = ra.q.span.open || rb.q.span.open;
    // ── the walls
    for (let j = 0; j < nSide; j++) {
      const a0 = thetaOf(i, j), a1 = thetaOf(i, j + 1), b0 = thetaOf(i + 1, j), b1 = thetaOf(i + 1, j + 1), mid = (a0 + a1 + b0 + b1) / 4;
      const pts = [at(i, a0), at(i, a1), at(i + 1, b1), at(i + 1, b0)], nin = inn(i, mid);
      if (look === 'opaque') {
        const floor = Math.abs(mid) < Math.PI / nSide + 0.12;
        quad(pts, nin, floor ? C.road : C.panel[(i + j) & 1], 'ext');
        if (lod < 2) quad([at(i, a0, -0.55), at(i, a1, -0.55), at(i + 1, b1, -0.55), at(i + 1, b0, -0.55)], outv(i, mid), C.outer, 'ext', undefined, undefined, outer);
      } else {
        const tex = glassTexture(look === 'framed' ? 1 : 0.5), uv = (s, th, q) => [((th + Math.PI) * q.radius) / TX, s / TX];
        quad(pts, null, C.tint, 'shield', undefined, { tex, uv: [uv(ra.s, a0, ra.q), uv(ra.s, a1, ra.q), uv(rb.s, b1, rb.q), uv(rb.s, b0, rb.q)] });
      }
    }
    if (look === 'framed' && lod === 0) quad([at(i, -0.3, 0.03), at(i, 0.3, 0.03), at(i + 1, 0.3, 0.03), at(i + 1, -0.3, 0.03)], inn(i, 0), C.road, 'ext'); // (the road strip under the line)
    // ── the light strips, the chevrons and the rails (near and middle)
    if (lod < 2) {
      const mark = (th0, th1, off, col, kind = 'lamp') => quad([at(i, th0, off), at(i, th1, off), at(i + 1, th1, off), at(i + 1, th0, off)], inn(i, (th0 + th1) / 2), col, kind);
      const strips = look === 'clear' ? [] : open ? [-1.1, 1.1] : [-1.1, 1.1, -2.2, 2.2];
      for (const a of strips) if (Math.abs(a) <= Math.min(ra.h, rb.h) - 0.2) mark(a - 0.03, a + 0.03, 0.06, C.cyan);
      if (look === 'framed' && lod === 0) for (let m = 0; m < 8; m++) { const a = -Math.PI + (m + 0.5) * (Math.PI / 4); if (Math.abs(a) <= Math.min(ra.h, rb.h) - 0.1) mark(a - 0.012, a + 0.012, -0.05, C.rail, 'ext'); }
      if (look === 'clear' && lod === 0) for (let m = 0; m < 6; m++) { const a = -Math.PI + (m + 0.5) * (Math.PI / 3); if (Math.abs(a) <= Math.min(ra.h, rb.h) - 0.1) mark(a - 0.01, a + 0.01, -0.03, C.edge, 'ext'); }
    }
    // ── the rim of an open section: an orange lip on the wall and a white face to the outside
    if (open) for (const sg of [-1, 1]) {
      const ha = ra.h, hb = rb.h;
      if (ha < Math.PI - 0.02 || hb < Math.PI - 0.02) {
        const ta = sg * ha, tb = sg * hb;
        quad([at(i, ta - sg * 0.08, 0.04), at(i, ta, 0.04), at(i + 1, tb, 0.04), at(i + 1, tb - sg * 0.08, 0.04)], inn(i, ta), C.orange, 'lamp');
        const na = Ld(wl(i, ta).t).map((v) => v * sg);
        quad([at(i, ta, 0.0), at(i, ta, -0.55), at(i + 1, tb, -0.55), at(i + 1, tb, 0.0)], na, C.white, 'ext');
      }
    }
    // ── the chevrons along the racing line
    if (lod < 2 && i % (lod === 0 ? 4 : 1) === 0 && look !== 'clear') {
      const s0 = ra.s + dr * 0.15;
      const P = (s, th) => { const q = tube.tubeAt(s), w = wallAt(q, th); return L([q.center[0] + w.off[0] + w.n[0] * 0.07, q.center[1] + w.off[1] + w.n[1] * 0.07, q.center[2] + w.off[2] + w.n[2] * 0.07]); };
      const nn = inn(i, 0), col = (Math.floor(ra.s / 60) % 2) ? C.orange : C.cyan;
      for (const sg of [-1, 1]) quad([P(s0 - 3.2, sg * 0.16), P(s0 - 1.5, sg * 0.16), P(s0 + 3.2, 0), P(s0 + 1.5, 0)], nn, col, 'lamp');
    }
  }
  // ── the ring frames: at multiples of the look's spacing (every other one in the far level)
  for (let s = Math.ceil(ch.s0 / 12) * 12; s < ch.s1; s += 12) {
    const q = tube.tubeAt(s), ev = FRAME_EVERY[q.span.look], m = Math.round(s / ev);
    if (Math.abs(m * ev - s) > 1e-6 || (lod === 2 && m % 2)) continue;
    frame(inner, outer, L, Ld, q, q.span.look, lod === 0 ? 16 : 10);
  }
  // ── the pylons
  if (lod < 2) for (const p of ch.pylons) pylon(inner, L, p);
  return { name: chunkName(ch.k, lod), inner, outer };
}

/** A ring frame: a chunky band round the wall (the wall's span only): its inner lip a little in from the wall and its sides in the inside part, its outer face in the outside part. */
function frame(inner, outer, L, Ld, q, look, n) {
  const h = Math.min(Math.PI, q.span.half), w = look === 'opaque' ? 1.0 : look === 'framed' ? 0.8 : 0.4, lip = look === 'opaque' ? 0.8 : look === 'framed' ? 0.55 : 0.28, col = look === 'clear' ? C.edge : C.dark, col2 = look === 'opaque' ? C.white : C.rail;
  const T = q.tangent, P = (a, d, dx) => { const W = wallAt(q, a); return L([q.center[0] + W.off[0] - W.n[0] * d + T[0] * dx, q.center[1] + W.off[1] - W.n[1] * d + T[1] * dx, q.center[2] + W.off[2] - W.n[2] * d + T[2] * dx]); }; // (d: out from the wall)
  const ro = 1.0, ri = -lip, tn = Ld(T);
  for (let j = 0; j < n; j++) {
    const a0 = -h + (2 * h * j) / n, a1 = -h + (2 * h * (j + 1)) / n, m = (a0 + a1) / 2, nin = Ld(wallAt(q, m).n), nout = nin.map((v) => -v);
    inner.push({ pts: [P(a0, ri, -w), P(a1, ri, -w), P(a1, ri, w), P(a0, ri, w)], n: nin, c: col, kind: 'ext' });
    outer.push({ pts: [P(a0, ro, -w), P(a1, ro, -w), P(a1, ro, w), P(a0, ro, w)], n: nout, c: col2, kind: 'ext' });
    inner.push({ pts: [P(a0, ri, w), P(a1, ri, w), P(a1, 0, w), P(a0, 0, w)], n: tn, c: col, kind: 'ext' });
    inner.push({ pts: [P(a0, ri, -w), P(a0, 0, -w), P(a1, 0, -w), P(a1, ri, -w)], n: tn.map((v) => -v), c: col, kind: 'ext' });
    outer.push({ pts: [P(a0, 0, w), P(a1, 0, w), P(a1, ro, w), P(a0, ro, w)], n: tn, c: col, kind: 'ext' });
    outer.push({ pts: [P(a0, 0, -w), P(a0, ro, -w), P(a1, ro, -w), P(a1, 0, -w)], n: tn.map((v) => -v), c: col, kind: 'ext' });
  }
}

/** A pylon (tubetrack.js pylonsOf): its cap lying along the wall, a box column to the ground with a plinth (or two, and the beam across between them where another stretch of the tube is below). */
function pylon(out, L, p) {
  const w = p.w, K = PYLON.cap, t = [Math.cos(p.hd), Math.sin(p.hd), 0], r = [Math.sin(p.hd), -Math.cos(p.hd), 0], up = [0, 0, 1], o0 = L([0, 0, 0]), Ld = (v) => { const a = L(v); return [a[0] - o0[0], a[1] - o0[1], a[2] - o0[2]]; };
  // (a box about c: half lengths a, b, h along the unit vectors e, f, g; its six faces, or the five that show of one that stands on the ground)
  const box = (c, e, f, g, a, b, h, col, bottom = true) => {
    const P = (u, v, z) => L([0, 1, 2].map((k) => c[k] + e[k] * a * u + f[k] * b * v + g[k] * h * z)), face = (pts, n) => out.push({ pts, n: Ld(n), c: col, kind: 'ext' }), neg = (v) => v.map((x) => -x);
    for (const [u, n] of [[1, e], [-1, neg(e)]]) face([P(u, -1, -1), P(u, 1, -1), P(u, 1, 1), P(u, -1, 1)], n);
    for (const [v, n] of [[1, f], [-1, neg(f)]]) face([P(-1, v, -1), P(1, v, -1), P(1, v, 1), P(-1, v, 1)], n);
    face([P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1)], g);
    if (bottom) face([P(-1, -1, -1), P(1, -1, -1), P(1, 1, -1), P(-1, 1, -1)], neg(g));
  };
  // (a tall column: a square frustum, wf wide at the foot z0 and w at the top z1: four faces, as many as the box's)
  const taper = (c, z0, z1, wf, wt, col) => {
    const P = (u, v, top) => L([c[0] + (t[0] * u + r[0] * v) * (top ? wt : wf) / 2, c[1] + (t[1] * u + r[1] * v) * (top ? wt : wf) / 2, top ? z1 : z0]);
    const k = (wf - wt) / 2 / (z1 - z0);
    for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = [t[0] * u + r[0] * v, t[1] * u + r[1] * v, k], q = u ? [[u, -1], [u, 1]] : [[-1, v], [1, v]];
      out.push({ pts: [P(q[0][0], q[0][1], 0), P(q[1][0], q[1][1], 0), P(q[1][0], q[1][1], 1), P(q[0][0], q[0][1], 1)], n: Ld(n), c: col, kind: 'ext' });
    }
  };
  const C1 = p.cap, mid = [0, 1, 2].map((k) => C1.p[k] - C1.n[k] * K.h / 2);
  box(mid, C1.t, C1.r, C1.n, K.along, K.across, K.h / 2, C.pylonDark);
  for (const g of p.legs) {
    const wf = g.wf || w;
    if (wf > w * 1.001) taper([g.x, g.y], g.gz - 0.5, g.top, wf, w, C.pylon); else box([g.x, g.y, (g.gz - 0.5 + g.top) / 2], t, r, up, w / 2, w / 2, (g.top - g.gz + 0.5) / 2, C.pylon, false);
    box([g.x, g.y, g.gz + 0.3], t, r, up, wf * 1.3, wf * 1.3, 0.8, C.pylonDark, false); // (the plinth)
  }
  if (p.beam) { const [a, b] = p.beam, m = [0, 1, 2].map((k) => (a[k] + b[k]) / 2); box(m, t, r, up, w * 0.55, Math.hypot(b[0] - a[0], b[1] - a[1]) / 2 + w * 0.7, PYLON.beam / 2, C.pylonDark); }
}

// ───────── the ring gates ─────────
/** A ring gate's polygons in its own frame (x ahead along the line, y to the right, z up from the floor to the axis) at the tube's radius r, by state ('next', 'done', 'far', 'start') and start lights (lit 0..4). */
export function gateMesh(track, k, state = 'far', lit = 0) {
  const M = meshesOf(track), key = `${k}:${state}:${lit | 0}`;
  let m = M.gates.get(key);
  if (m) return m;
  const g = track.gates[k], q = track.tube.tubeAt(g.s), out = [], N = 28, col = GATE_COLORS[state] || GATE_COLORS.far, glow = state === 'next' ? 'glow' : undefined, w = 1.4;
  // (a point at the wall's angle a, d out from it (the true normal), x along: in the gate's frame x ahead, y right, z up)
  const P = (a, d, x) => gp(wallAt(q, a), a, d, x);
  const gp = (W, a, d, x) => { const nx = -(W.n[0] * q.binormal[0] + W.n[1] * q.binormal[1] + W.n[2] * q.binormal[2]), ny = -(W.n[0] * q.normal[0] + W.n[1] * q.normal[1] + W.n[2] * q.normal[2]); return [x, W.X + nx * d, W.Y + ny * d]; };
  const nOf = (a, sg = 1) => { const W = wallAt(q, a); return [0, -(W.n[0] * q.binormal[0] + W.n[1] * q.binormal[1] + W.n[2] * q.binormal[2]) * sg, -(W.n[0] * q.normal[0] + W.n[1] * q.normal[1] + W.n[2] * q.normal[2]) * sg]; };
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2 - Math.PI, a1 = ((i + 1) / N) * Math.PI * 2 - Math.PI, am = (a0 + a1) / 2, nrm = nOf(am), inw = nOf(am, -1), ro = 3.8, ri = -0.9;
    out.push({ pts: [P(a0, ro, -w), P(a1, ro, -w), P(a1, ro, w), P(a0, ro, w)], n: nrm, c: i % 2 ? C.panel[0] : C.panel[1], kind: 'ext' });
    out.push({ pts: [P(a0, ri, -w), P(a1, ri, -w), P(a1, ri, w), P(a0, ri, w)], n: inw, c: C.dark, kind: 'ext' });
    for (const sg of [-1, 1]) out.push({ pts: [P(a0, ri, sg * w), P(a1, ri, sg * w), P(a1, ro, sg * w), P(a0, ro, sg * w)], n: [sg, 0, 0], c: i % 2 ? C.panel[0] : C.dark, kind: 'ext' });
    const on = state === 'start' ? (lit >= 4 ? [80, 255, 120] : i < lit * (N / 3) ? [255, 60, 50] : [70, 30, 30]) : col;
    if (i % 2 === 0) out.push({ pts: [P(a0 + 0.03, ri + 0.03, -0.6), P(a1 - 0.03, ri + 0.03, -0.6), P(a1 - 0.03, ri + 0.03, 0.6), P(a0 + 0.03, ri + 0.03, 0.6)], n: inw, c: on, kind: 'lamp', tag: glow && i % 4 === 0 ? glow : undefined });
    else for (const sg of [-1, 1]) out.push({ pts: [P(a0 + 0.04, ro - 0.5, sg * (w + 0.02)), P(a1 - 0.04, ro - 0.5, sg * (w + 0.02)), P(a1 - 0.04, ro - 1.8, sg * (w + 0.02)), P(a0 + 0.04, ro - 1.8, sg * (w + 0.02))], n: [sg, 0, 0], c: C.orange, kind: 'lamp' });
  }
  M.gates.set(key, out);
  return out;
}

// ───────── the power-up crystal ─────────
/** A glowing faceted crystal (a long hexagonal bipyramid with a short waist) in its own frame (z along the wall's normal, away from the wall), colored by type ('boost' orange, 'over' violet); its facets carry a spin about z. */
const crystals = new Map();
export function crystalMesh(kind = 'boost') {
  if (crystals.has(kind)) return crystals.get(kind); // (one array a kind: the graphics card keeps its mesh for the race, by the array)
  const col = kind === 'over' ? [190, 96, 255] : [255, 156, 52], hi = kind === 'over' ? [236, 190, 255] : [255, 226, 150], out = [], n = 6, R = 1.15, Z = 2.3, W = 0.75;
  const ring = (z, k) => Array.from({ length: n }, (_, i) => [Math.cos(((i + k) / n) * Math.PI * 2) * R, Math.sin(((i + k) / n) * Math.PI * 2) * R, z]);
  const A = ring(W, 0), B = ring(-W, 0), top = [0, 0, Z], bot = [0, 0, -Z], spin = { c: [0, 0, 0], ax: [0, 0, 1], w: 1.9 };
  const shade = (i, base) => mulc(base, 0.62 + 0.38 * (((i * 5) % 6) / 5));
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, mid = [(A[i][0] + A[j][0]) / 2, (A[i][1] + A[j][1]) / 2, 0];
    out.push({ pts: [top, A[i], A[j]], n: unit([mid[0], mid[1], 0.7]), c: shade(i, hi), kind: 'lamp', tag: 'glow', i, spin });
    out.push({ pts: [A[i], A[j], B[j], B[i]], n: unit([mid[0], mid[1], 0]), c: shade(i + 2, col), kind: 'lamp', i, spin });
    out.push({ pts: [bot, B[j], B[i]], n: unit([mid[0], mid[1], -0.7]), c: shade(i + 4, col), kind: 'lamp', i, spin });
  }
  crystals.set(kind, out);
  return out;
}

/**
 * The lava under a tube on a volcanic or hot world (track.hazardKind 'lava'): where the line runs high over the ground, a glowing channel along the ground under it (the picture of a lava river,
 * as the built raceway's hazards are: the terrain itself is not carved): [{ id, anchor: [x, y, z] (local m), rad, poly (in a frame of its own: x east, y south, z up) }], each up to 300 m of the line.
 */
export function lavaStrips(track) {
  const M = meshesOf(track);
  if (M.lava) return M.lava;
  const tube = track.tube, step = 20, hw = 38, out = [], rim = [78, 40, 26], core = [255, 112, 26], inner = [255, 196, 70];
  const runs = []; let cur = null;
  for (let s = 0; s < tube.L; s += step) {
    const q = tube.tubeAt(s), g = track.ground(q.center[0], q.center[1]), high = q.center[2] - g > q.hh + 30 && Math.hypot(q.tangent[0], q.tangent[1]) > 0.3;
    if (high) { if (!cur) runs.push((cur = [])); cur.push({ x: q.center[0], y: q.center[1], hd: Math.atan2(q.tangent[1], q.tangent[0]) }); } else cur = null;
  }
  for (const run of runs) for (let i0 = 0; i0 + 3 < run.length; i0 += 15) {
    const seg = run.slice(i0, i0 + 16), mid = seg[Math.floor(seg.length / 2)], gz = track.ground(mid.x, mid.y), poly = [];
    const L = (x, y) => [x - mid.x, -(y - mid.y), track.ground(x, y) + 0.4 - gz], G = (p, lat) => L(p.x - Math.sin(p.hd) * lat, p.y + Math.cos(p.hd) * lat);
    const levels = [-hw, -hw + 8, -hw * 0.35, hw * 0.35, hw - 8, hw], cols = [rim, core, inner, core, rim];
    for (let q = 0; q + 1 < seg.length; q++) for (let j = 0; j < 5; j++) {
      const lamp = j >= 1 && j <= 3, c = cols[j];
      poly.push({ pts: [G(seg[q], levels[j]), G(seg[q], levels[j + 1]), G(seg[q + 1], levels[j + 1]), G(seg[q + 1], levels[j])], n: [0, 0, 1], c, kind: lamp ? 'lamp' : 'ext', ...(lamp && j === 2 ? { tag: 'glow' } : {}) });
    }
    out.push({ id: `lava${out.length}`, anchor: [mid.x, mid.y, gz], rad: seg.length * step * 0.55 + hw, poly });
  }
  return (M.lava = out);
}

/** The numbers a test or the dev page wants of a mesh: polygons, triangles (a fan each), and whether every one is sound. */
export function meshStats(poly) {
  let tris = 0, bad = 0;
  for (const p of poly) {
    tris += Math.max(0, p.pts.length - 2);
    const okPts = p.pts.length >= 3 && p.pts.every((v) => v.length === 3 && v.every(Number.isFinite)), okN = p.n == null || (p.n.every(Number.isFinite) && Math.abs(Math.hypot(...p.n) - 1) < 1e-3), okC = p.c.length === 3 && p.c.every((v) => v >= 0 && v <= 255);
    if (!okPts || !okN || !okC) bad++;
  }
  return { polys: poly.length, tris, bad };
}
export { TUBE };
