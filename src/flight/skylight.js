// Sky light: the light the game's own drawn surroundings throw on ships, stations and models (image-based light, from no
// photo: the stars, the Milky Way's band, the worlds in the sky with their lit and night sides and their air, a world's
// rings, the air's sky round you). The card draws them into a small cube map a few times a second (gpu-skylight.js),
// projects it into nine spherical-harmonic numbers a color (the diffuse light, by a face's normal) and blurs it into a few
// levels (the reflections, sharper on glass and polished metal than on a rough hull); the models' shader reads both
// (gpu-models-glsl.js). The star's own light is not in it: that is the direct light the hulls have always had.
//
// What is here is the processor's half, pure and tested in Node (tests/skylight.test.mjs): the surroundings as the cube's
// shader takes them (skyScene: the disks, the ring, the air), the same radiance worked out per direction (radianceAt, the
// shader's numbers in JS, so the tests can check them against planetshine), the spherical harmonics (the basis, the
// projection, the irradiance) and the uniforms.
//
// Units. A cube texel holds the display radiance D = pi L, relative to the star's light: a Lambertian surface of albedo A
// lit by the star at mu0 shows D = A mu0, so a white hull square to the star (the game's light 1) and a white world's
// subsolar point read the same. The irradiance on a face is then E = (1 / pi) * integral(D cos), added to a face's light
// as planetshine's is (linear light, relative to the star's). Planetshine (planetshine.js) stays the diffuse light of the
// worlds it picks (exact sphere lights, eclipses): each disk carries the share planetshine already gives (ps), and the
// diffuse projection leaves that share out, so nothing is counted twice; the reflections see every disk.
import { albedoAt, albedoOf, flatGrid } from './planetshine.js';

/**
 * The knobs. face: the cube's face (px) by the SKY LIGHT row's level (1 LOW, 2 HIGH); hz: updates a second (and on any
 * change of the surroundings); amb: the light everywhere that is left in space with sky light on (the game's 0.14 was a
 * stand-in for it: deep space is dark on a hull's shadowed side), rockAmb a ring's rock's; bodies: the most disks;
 * levels: the reflection's blurred levels (level k's face is face >> k); cone: each level's blur (rad, half-angle);
 * rough: the roughness a face has by its kind where its material does not say (a hull's paint, glass, a station's
 * plating); shTexels: the face of the cube's level the projection reads (px).
 */
export const SKY = {
  face: { 1: 32, 2: 32 },
  hz: { 1: 2, 2: 4 },
  amb: 0.03, rockAmb: 0.02,
  bodies: 8,
  levels: 4, cone: [0, 0.2, 0.5, 1.0],
  rough: { hull: 0.75, glass: 0.06, station: 0.7, built: 0.6 },
  shTexels: 8,
  // the moved eye that asks for a new cube at once: the share of its distance to the nearest world, the star's turn (cos), the air's strength
  moved: 0.05, turned: 0.9995, airDk: 0.03,
};

// ───────── spherical harmonics (the real basis, bands 0..2) ─────────
/** The nine basis functions at a unit direction (x, y, z), in the order the shader keeps: Y00, Y1-1, Y10, Y11, Y2-2, Y2-1, Y20, Y21, Y22. */
export function shBasis(x, y, z, out = new Float64Array(9)) {
  out[0] = 0.282095;
  out[1] = 0.488603 * y; out[2] = 0.488603 * z; out[3] = 0.488603 * x;
  out[4] = 1.092548 * x * y; out[5] = 1.092548 * y * z; out[6] = 0.315392 * (3 * z * z - 1); out[7] = 1.092548 * x * z; out[8] = 0.546274 * (x * x - y * y);
  return out;
}
/** The convolution with the clamped cosine, a band at a time (Ramamoorthi and Hanrahan): pi, 2pi/3, pi/4. */
export const SH_A = [Math.PI, (2 * Math.PI) / 3, (2 * Math.PI) / 3, (2 * Math.PI) / 3, Math.PI / 4, Math.PI / 4, Math.PI / 4, Math.PI / 4, Math.PI / 4];

/** A cube face's axes, as GL lays them: face k (+x, -x, +y, -y, +z, -z), its texel (s, t in -1..1) at direction fwd + s right + t up. */
export const FACES = [
  { f: [1, 0, 0], r: [0, 0, -1], u: [0, -1, 0] },
  { f: [-1, 0, 0], r: [0, 0, 1], u: [0, -1, 0] },
  { f: [0, 1, 0], r: [1, 0, 0], u: [0, 0, 1] },
  { f: [0, -1, 0], r: [1, 0, 0], u: [0, 0, -1] },
  { f: [0, 0, 1], r: [1, 0, 0], u: [0, -1, 0] },
  { f: [0, 0, -1], r: [-1, 0, 0], u: [0, -1, 0] },
];
/** A texel's solid angle on a face of n x n texels, its middle at (s, t) in -1..1. */
export const texelSolid = (s, t, n) => (4 / (n * n)) / Math.pow(1 + s * s + t * t, 1.5);

/**
 * The nine coefficients a color (out: 27 numbers, r g b a coefficient) of a radiance fn(d) -> [r, g, b, keep] (keep: its
 * share left in, 1 - ps), summed over a cube of n x n faces as the card does (gpu-skylight.js SH_FS).
 */
export function shProject(fn, n = SKY.shTexels, out = new Float64Array(27)) {
  out.fill(0);
  const Y = new Float64Array(9), d = [0, 0, 0];
  for (const F of FACES) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const s = ((i + 0.5) / n) * 2 - 1, t = ((j + 0.5) / n) * 2 - 1;
    for (let a = 0; a < 3; a++) d[a] = F.f[a] + F.r[a] * s + F.u[a] * t;
    const l = Math.hypot(d[0], d[1], d[2]), x = d[0] / l, y = d[1] / l, z = d[2] / l, w = texelSolid(s, t, n), L = fn([x, y, z]);
    const k = w * (L[3] ?? 1);
    if (!(k > 0)) continue;
    shBasis(x, y, z, Y);
    for (let c = 0; c < 9; c++) { out[c * 3] += L[0] * Y[c] * k; out[c * 3 + 1] += L[1] * Y[c] * k; out[c * 3 + 2] += L[2] * Y[c] * k; }
  }
  return out;
}
/** The irradiance on a face of normal n from the coefficients (shProject's of the display radiance D): (1/pi) * integral(D max(0, cos)), per color. */
export function shIrradiance(sh, n) {
  const Y = shBasis(n[0], n[1], n[2]), e = [0, 0, 0];
  for (let c = 0; c < 9; c++) for (let q = 0; q < 3; q++) e[q] += SH_A[c] * sh[c * 3 + q] * Y[c];
  return e.map((v) => Math.max(0, v / Math.PI));
}

// ───────── the surroundings ─────────
const lin = (v) => Math.pow(Math.max(0, v) / 255, 2.2);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** A world's map axes as turned now (render.js: its basis turned by its spin about its axis), for albedoAt. */
function mapAxes(body) {
  const B = body.basis || [[1, 0, 0], [0, 1, 0], [0, 0, 1]], ax = B[2], sp = body.spin || 0, cs = Math.cos(sp), sn = Math.sin(sp);
  const rot = (v) => { const c = [ax[1] * v[2] - ax[2] * v[1], ax[2] * v[0] - ax[0] * v[2], ax[0] * v[1] - ax[1] * v[0]], k = dot(ax, v) * (1 - cs); return [v[0] * cs + c[0] * sn + ax[0] * k, v[1] * cs + c[1] * sn + ax[1] * k, v[2] * cs + c[2] * sn + ax[2] * k]; };
  return [rot(B[0]), rot(B[1]), ax];
}
const means = new WeakMap();
/** A color grid's mean albedo color (linear, by area), as planetshine's albedoAt gives each cell: kept a grid. */
export function meanAlbedo(G, A) {
  let m = means.get(G);
  if (m && m.A === A) return m.c;
  const c = [0, 0, 0], out = [0, 0, 0];
  let w = 0;
  const ny = Math.max(4, G.ny), nx = Math.max(4, G.nx);
  for (let j = 0; j < ny; j++) {
    const lat = ((j + 0.5) / ny - 0.5) * Math.PI, cl = Math.cos(lat);
    for (let i = 0; i < nx; i++) {
      const lon = ((i + 0.5) / nx) * 2 * Math.PI;
      albedoAt(G, A, cl * Math.cos(lon), cl * Math.sin(lon), Math.sin(lat), out);
      c[0] += out[0] * cl; c[1] += out[1] * cl; c[2] += out[2] * cl; w += cl;
    }
  }
  m = { A, c: c.map((v) => v / w) };
  means.set(G, m);
  return m.c;
}

/**
 * The surroundings at the eye P (km, the scene's frame: the star at the origin), as the cube's shader takes them. scene: {
 * bodies, star }; opts: { gridOf(b), albedo(b)?, tintOf(b)? ({ c, k }: the air's color, as planetshine has it), rimOf(b)?
 * ([r, g, b] bytes: its air's rim, or null), airDepthOf(b)? (km), ringOf(b)? ({ ring, kAt, tint }), ps? (planetshine's
 * frame: { lights: [{ id }] }), psFade(b)? (the share planetshine gives of a world it picks: its fade into the air), air?
 * (render.js skyFill: { up, L, c, k, fs } or null), dim? (the stars' share: drawSky's), n (the most disks) }.
 * Returns { bodies: [{ id, dir, s, d, Ls, alb, nad, nadK, rim, rimW, ps }], ring, air, dim } (the nearest disk first).
 */
export function skyScene(scene, P, opts = {}) {
  const bodies = scene.bodies || [], n = opts.n ?? SKY.bodies, cand = [];
  const psIds = new Set(((opts.ps && opts.ps.lights) || []).map((L) => L.id));
  for (const b of bodies) {
    if (b.kind === 'star' || !(b.R > 0)) continue;
    const v = [b.c[0] - P[0], b.c[1] - P[1], b.c[2] - P[2]], d = Math.hypot(v[0], v[1], v[2]);
    if (!(d > b.R * 1.000001)) continue;
    const s = b.R / d, lc = Math.hypot(b.c[0], b.c[1], b.c[2]) || 1;
    const A = opts.albedo ? opts.albedo(b) : albedoOf(b.b);
    // (how much it shows: its solid angle, its brightness, the share of it lit as seen from here; rings make a world bigger in the sky)
    const cosA = -dot(v, b.c) / (d * lc), est = (A + 0.02) * s * s * (0.1 + (1 + cosA) / 2) * (b.rings ? 4 : 1);
    cand.push({ b, v, d, s, A, est, Ls: [-b.c[0] / lc, -b.c[1] / lc, -b.c[2] / lc] });
  }
  cand.sort((x, y) => y.est - x.est);
  const pick = cand.slice(0, n).filter((x) => x.est > 1e-9);
  pick.sort((x, y) => x.d - y.d);
  const d0 = pick.length ? pick[0].d : 1, out = [];
  let ring = null;
  for (const { b, v, d, s, A, Ls } of pick) {
    const G = opts.gridOf ? opts.gridOf(b) : flatGrid([160, 160, 160]), dir = [v[0] / d, v[1] / d, v[2] / d];
    const tint = opts.tintOf ? opts.tintOf(b) : null, mix = (c) => { if (!tint || !(tint.k > 0)) return c; const L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; return c.map((x, q) => x + (L * tint.c[q] - x) * tint.k); };
    const alb = mix(meanAlbedo(G, A));
    // (the color right under the eye, for a world that fills much of the sky: the ocean under a low orbit is not the world's mean)
    const T = mapAxes(b), m = [-dir[0], -dir[1], -dir[2]], nad = mix(albedoAt(G, A, dot(m, T[0]), dot(m, T[1]), dot(m, T[2]), [0, 0, 0]).slice());
    const rc = opts.rimOf ? opts.rimOf(b) : null, depth = opts.airDepthOf ? opts.airDepthOf(b) : 0;
    const rim = rc && depth > 0 ? rc.map(lin) : [0, 0, 0], rimW = rc && depth > 0 ? Math.min(0.12, Math.max(0.015, (depth / b.R) * 1.5)) : 0;
    const ps = psIds.has(b.id) ? (opts.psFade ? opts.psFade(b) : 1) : 0;
    const k = out.length;
    out.push({ id: b.id, dir, s, d: d / d0, Ls, alb, nad, nadK: Math.min(1, Math.max(0, (s - 0.3) / 0.6)), rim, rimW, ps });
    if (!ring && b.rings && opts.ringOf) {
      const RG = opts.ringOf(b);
      if (RG) {
        const ax = (b.basis || [[1, 0, 0], [0, 1, 0], [0, 0, 1]])[2], prof = [];
        for (let i = 0; i < 8; i++) prof.push(Math.max(0, Math.min(1, RG.kAt(RG.ring.inner + ((i + 0.5) / 8) * (RG.ring.outer - RG.ring.inner)))));
        ring = { body: k, ax, inner: RG.ring.inner, outer: RG.ring.outer, mu0: dot(ax, Ls), tint: RG.tint.slice(), prof, ps: psIds.has(`${b.id}:rings`) ? 1 : 0 };
      }
    }
  }
  const air = opts.air && opts.air.k > 0.02 ? { up: opts.air.up, L: opts.air.L, c: opts.air.c, k: opts.air.k } : null;
  const dim = opts.dim ?? (air ? Math.max(0, Math.min(1, 1 - air.k * 1.8)) : 1);
  return { bodies: out, ring, air, dim };
}

/** RING's numbers, planetshine's: the particles' albedo, the light through the sheet to its unlit face. */
const RING_ALB = 0.5, RING_THROUGH = 0.25;

/**
 * The display radiance from direction w (unit) and the share of it planetshine already gives, as the cube's shader works
 * it out (gpu-skylight.js CUBE_FS): the air's sky (or the dark), the stars (star(w): [r, g, b], display linear), the
 * worlds' disks lit and dark with their air's rim, the ring over or under its world. Returns [r, g, b, ps].
 */
export function radianceAt(S, w, star = null) {
  let col = [0, 0, 0], ps = 0;
  if (S.air) {
    const a = S.air, zu = dot(w, a.up), sc = dot(w, a.L), h = 1 - Math.max(zu, 0), s = Math.max(sc, 0), s4 = s * s * s * s;
    const kk = a.k * (0.4 + 0.6 * h * h) + a.k * 0.8 * s4 * s4 * s4;
    col = [lin(3 + a.c[0] * kk), lin(4 + a.c[1] * kk), lin(9 + a.c[2] * kk)];
  } else col = [lin(2), lin(3), lin(8)];
  if (star) { const st = star(w); for (let q = 0; q < 3; q++) col[q] += st[q] * S.dim; }
  // the nearest disk the ray meets (distances in the nearest world's distance: each disk's own t times its d)
  let hit = -1, tBest = Infinity, nrm = null;
  S.bodies.forEach((B, i) => {
    const c = dot(w, B.dir), disc = c * c - (1 - B.s * B.s);
    if (c > 0 && disc > 0) {
      const t = (c - Math.sqrt(disc)) * B.d;
      if (t < tBest) { tBest = t; hit = i; const tt = t / B.d; nrm = [(w[0] * tt - B.dir[0]) / B.s, (w[1] * tt - B.dir[1]) / B.s, (w[2] * tt - B.dir[2]) / B.s]; }
    }
  });
  // the air's rims: a glow round a world's limb, against the sky behind it (not over a nearer world)
  S.bodies.forEach((B, i) => {
    if (!(B.rimW > 0) || i === hit) return;
    const c = dot(w, B.dir);
    if (c <= 0 || (hit >= 0 && c * B.d > tBest)) return;
    const dm = Math.sqrt(Math.max(0, 1 - c * c)), h = (dm - B.s) / B.s;
    if (h < 0 || h > B.rimW) return;
    const ln = norm([w[0] * c - B.dir[0], w[1] * c - B.dir[1], w[2] * c - B.dir[2]]), lit = Math.max(0, dot(ln, B.Ls) + 0.25) / 1.25, f = (1 - h / B.rimW) ** 2;
    for (let q = 0; q < 3; q++) col[q] += B.rim[q] * f * lit * 0.35;
  });
  if (hit >= 0) {
    const B = S.bodies[hit], mu0 = Math.max(0, dot(nrm, B.Ls)), k = B.nadK * smooth(0.6, 0.97, -dot(nrm, B.dir));
    col = [0, 1, 2].map((q) => (B.alb[q] + (B.nad[q] - B.alb[q]) * k) * mu0);
    if (B.rimW > 0) { const e = Math.pow(1 - Math.max(0, -dot(nrm, w)), 3), lit = Math.max(0, dot(nrm, B.Ls) + 0.2) / 1.2; for (let q = 0; q < 3; q++) col[q] += B.rim[q] * e * lit * 0.5; }
    ps = B.ps;
  }
  const R = S.ring;
  if (R) {
    const B = S.bodies[R.body], wa = dot(w, R.ax);
    if (Math.abs(wa) > 1e-6) {
      const tt = dot(B.dir, R.ax) / wa;
      if (tt > 0) {
        const p = [w[0] * tt - B.dir[0], w[1] * tt - B.dir[1], w[2] * tt - B.dir[2]], r = Math.hypot(p[0], p[1], p[2]) / B.s;
        if (r >= R.inner && r <= R.outer && (hit < 0 || tt * B.d < tBest)) {
          const i = Math.min(7, Math.floor(((r - R.inner) / (R.outer - R.inner)) * 8)), kr = R.prof[i];
          const eyeSide = -dot(B.dir, R.ax), lit = eyeSide * R.mu0 > 0, pl = dot(p, B.Ls), sh = pl < 0 && dot(p, p) - pl * pl < B.s * B.s ? 0 : 1;
          const L0 = RING_ALB * kr * Math.abs(R.mu0) * (lit ? 1 : RING_THROUGH * (1 - kr)) * sh;
          col = col.map((x, q) => x * (1 - kr) + R.tint[q] * L0);
          ps = ps * (1 - kr) + R.ps * kr;
        }
      }
    }
  }
  return [col[0], col[1], col[2], ps];
}
function smooth(a, b, x) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

/** Floats a disk takes in the cube's uniforms (five vec4s), the ring's (five). */
export const BODY_V4 = 5, RING_V4 = 5;
/**
 * The cube's uniforms: { bodies: Float32Array(SKY.bodies * BODY_V4 * 4), nb, ring: Float32Array(RING_V4 * 4), air: [up.xyz, k, L.xyz, on, c.rgb, dim] }.
 * A disk: dir, s; Ls, ps; alb, nadK; nad, rimW; rim, d. The ring: ax, its disk; inner, outer, mu0, 1 + ps (0: none); tint x albedo, through; the profile's eight.
 */
export function skyUniforms(S, out = { bodies: new Float32Array(SKY.bodies * BODY_V4 * 4), nb: 0, ring: new Float32Array(RING_V4 * 4), air: new Float32Array(12) }) {
  out.bodies.fill(0); out.ring.fill(0); out.air.fill(0);
  const nb = Math.min(SKY.bodies, S.bodies.length);
  for (let i = 0; i < nb; i++) {
    const B = S.bodies[i], o = i * BODY_V4 * 4;
    out.bodies.set([B.dir[0], B.dir[1], B.dir[2], B.s, B.Ls[0], B.Ls[1], B.Ls[2], B.ps, B.alb[0], B.alb[1], B.alb[2], B.nadK, B.nad[0], B.nad[1], B.nad[2], B.rimW, B.rim[0], B.rim[1], B.rim[2], B.d], o);
  }
  out.nb = nb;
  const R = S.ring;
  if (R && R.body < nb) out.ring.set([R.ax[0], R.ax[1], R.ax[2], R.body, R.inner, R.outer, R.mu0, 1 + R.ps, R.tint[0] * RING_ALB, R.tint[1] * RING_ALB, R.tint[2] * RING_ALB, RING_THROUGH, ...R.prof.slice(0, 8)]);
  if (S.air) out.air.set([S.air.up[0], S.air.up[1], S.air.up[2], S.air.k, S.air.L[0], S.air.L[1], S.air.L[2], 1, S.air.c[0], S.air.c[1], S.air.c[2], S.dim]);
  else out.air[11] = S.dim;
  return out;
}

/**
 * Whether the surroundings moved enough since the last cube to draw a new one before its time: a different set of disks,
 * the eye moved a share of its distance to the nearest, a disk's light turned, the air come or gone or changed. prev and
 * next: skyScene's.
 */
export function skyChanged(prev, next) {
  if (!prev) return true;
  if (prev.bodies.length !== next.bodies.length || !!prev.air !== !!next.air || !!prev.ring !== !!next.ring) return true;
  for (let i = 0; i < next.bodies.length; i++) {
    const a = prev.bodies[i], b = next.bodies[i];
    if (a.id !== b.id || Math.abs(a.ps - b.ps) > 0.05) return true;
    if (dot(a.dir, b.dir) < Math.cos(Math.max(1e-4, SKY.moved * b.s)) || Math.abs(a.s - b.s) > SKY.moved * b.s) return true;
    if (dot(a.Ls, b.Ls) < SKY.turned) return true;
  }
  if (next.air && (Math.abs(prev.air.k - next.air.k) > SKY.airDk || dot(prev.air.up, next.air.up) < SKY.turned || dot(prev.air.L, next.air.L) < SKY.turned)) return true;
  return false;
}

/** A face's roughness by its kind and material (gpu-models-glsl.js reads the same: a .glb's material's own, else these), for the tests and the docs. */
export function roughOf(kind, material = null) {
  if (material && material.roughness != null) return Math.max(0.02, Math.min(1, material.roughness));
  return kind === 'glass' ? SKY.rough.glass : SKY.rough.hull;
}
/** Schlick's Fresnel with the roughness's cap (the reflection's weight): F0 at normal incidence (0.04 a dielectric's, a metal's its color), nv the cosine to the eye. */
export function fresnel(F0, nv, rough) {
  const m = Math.pow(1 - Math.max(0, Math.min(1, nv)), 5);
  return F0 + (Math.max(1 - rough, F0) - F0) * m;
}
