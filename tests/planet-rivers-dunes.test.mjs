// The planet generator (terrain version 4, docs/terrain/planet/README.md "Fixed"): rivers from orbit and the deserts' ruled stripes.
// - Rivers: a map asked for whole while the drainage is still being worked out in slices (a tool's textureNow, the game's coarse stand-in having started it) waited for nothing and kept no rivers;
//   version 4's drainage waits on the climate, so it lost them more often. The map now finishes the drainage first. A wet world's rivers are on its v4 map and in its far raster.
// - Stripes: the ground materials' coarser scales blow a tile up 256 to 65,536 times; sand's tile is a ruled ripple, so it came back as evenly spaced stripes hundreds of meters apart across every
//   desert on version 4 (whose deserts are sand from the map's colors). The card's scale stack (gpu-terrain-materials.js matEval) is modeled here on the processor with sand's ripple tile, and the
//   stripes' regularity is measured by the autocorrelation of the color along the ground, as the card would sample it from a desert view's camera.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemScene, terrainOf } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import * as V from '../src/flight/terrain-version.js';
import { riverAt, riversState, terrainUnit } from '../src/flight/terrain.js';
import { climateOf, climateHere } from '../src/flight/planet-climate.js';
import { bodyTexture, textureNow, setLazyTextures, TEX_W, TEX_H } from '../src/render/celestial.js';
import { MAT_SIZE, MAT_STYLE, MAT_RULED, coarseScales } from '../src/flight/gpu-terrain-materials.js';
import { dryOf } from '../src/flight/terrain3.js';
import { geologyOf } from '../src/flight/geology.js';
import { dryLand, packRegions, DRY_KIND, DUNE, WINDWARD, SLIP } from '../src/flight/drylands.js';

const scene = (sys, v) => { V.setDefaultVersion(v); try { return systemScene(MW1_SEED, sys, data.space, 0); } finally { V.setDefaultVersion(null); } };
const WET = 'mw1:0.-6.-2.3'; // (earth5: a temperate living world, 300 K)

/** Land texels of a map painted river blue (celestial.js: [64, 112, 158] over the land's color): blue well over red. */
const blueLand = (t) => { let n = 0; for (let k = 0; k < TEX_W * TEX_H; k++) if (!t.sea[k] && t.data[k * 3 + 2] - t.data[k * 3] > 40) n++; return n; };

test('version 4: a map asked for whole while the drainage is under way waits for it and keeps the rivers', () => {
  const b = scene(WET, 4).byId.p2, P = terrainOf(b);
  assert.ok(P.pg && P.living);
  V.setDefaultVersion(4);
  try {
    setLazyTextures(true);
    const coarse = bodyTexture(b.b, b.texSeed); // (the game's stand-in: it starts the drainage as a job, P.riv null until it lands)
    assert.ok(coarse && P.riv === null && P.rivJob, 'the stand-in started the drainage job');
    assert.equal(riversState(P), 'building');
    const t = textureNow(b.b, b.texSeed);
    assert.ok(P.riv && P.riv.r, 'the drainage was finished for the map');
    const blue = blueLand(t);
    // (every land texel on a river's middle, warm enough to flow, is blue on the map)
    let want = 0, got = 0;
    for (let j = 0; j < TEX_H; j++) {
      const lat = (j / (TEX_H - 1) - 0.5) * Math.PI;
      for (let i = 0; i < TEX_W; i++) {
        const k = j * TEX_W + i, lon = (i / TEX_W) * Math.PI * 2;
        if (t.sea[k] || t.clim.tc[k] < -6 || riverAt(P, [Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)]) < 0.8) continue; // (a river's middle: painted at least 82% river blue)
        want++; if (t.data[k * 3 + 2] - t.data[k * 3] > 25) got++;
      }
    }
    assert.ok(want > 50 && got / want > 0.95, `rivers painted on the map: ${got} of ${want} river texels (${blue} blue land texels)`);
  } finally { setLazyTextures(false); V.setDefaultVersion(null); }
});

test('version 4: a wet world\'s rivers are in its far raster where the rain feeds them, as many as version 3 draws', () => {
  const b4 = scene(WET, 4).byId.p2, b3 = scene(WET, 3).byId.p2, P4 = terrainOf(b4), P3 = terrainOf(b3), C = climateOf(P4, b4.b);
  riverAt(P4, [1, 0, 0]); riverAt(P3, [1, 0, 0]);
  const RW = 1024, RH = 512, count = (P) => { let n = 0; for (const v of P.riv.r) if (v > 64) n++; return n; };
  const n3 = count(P3), n4 = count(P4);
  assert.ok(n4 > 0.7 * n3, `version 4 draws ${n4} river texels, version 3 ${n3}`);
  // (where they run: the rain over the cells their texels lie in; wet country carries most of them, a desert's are few)
  // (on the wet land (over 700 mm a year by version 4's climate) the rivers lace it as densely as version 3's do: the biomes give the flow, they do not take it away where it rains)
  const n = { v4: 0, v3: 0, land: 0 };
  for (let y = 0; y < RH; y += 2) for (let x = 0; x < RW; x += 2) {
    const lat = ((y + 0.5) / RH - 0.5) * Math.PI, lon = ((x + 0.5) / RW) * Math.PI * 2, d = [Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)];
    if (Math.abs(lat) > 1.3 || terrainUnit(P4, d, false) <= 0 || climateHere(C, d, 0).rain < 700) continue;
    n.land++; if (P4.riv.r[y * RW + x] > 64) n.v4++; if (P3.riv.r[y * RW + x] > 64) n.v3++;
  }
  assert.ok(n.land > 2000 && n.v4 > 100 && n.v4 > 0.8 * n.v3, `river texels on the wet land (${n.land} sampled): version 4 ${n.v4}, version 3 ${n.v3}`);
});

test('version 4 transverse dune fields: the spacing wanders along the wind and the crests break (version 3\'s are one spacing over and over)', () => {
  const b4 = scene(WET, 4).byId.p2, b3 = scene(WET, 3).byId.p2, Rm = b4.R * 1000, G = geologyOf(b4);
  const fields = dryOf(b4).list.filter((g) => g.kind === DRY_KIND.erg && g.sub === DUNE.transverse);
  assert.ok(fields.length >= 1 && fields.every((g) => g.vary === 1), 'version 4\'s transverse fields vary');
  assert.ok(dryOf(b3).list.every((g) => !g.vary), 'version 3\'s do not (their ground unchanged)');
  const out = {};
  for (const g of fields) {
    // (the same field packed alone, with and without vary: the dunes' own height along the wind through its middle, every 10 m over 14 km)
    const one = (vary) => { const list = [{ ...g, vary }]; return { count: 1, data: packRegions(list, Rm) }; };
    const tw = [g.n[1] * g.d[2] - g.n[2] * g.d[1], g.n[2] * g.d[0] - g.n[0] * g.d[2], g.n[0] * g.d[1] - g.n[1] * g.d[0]]; // (across the wind)
    const prof = (regs, sp = 2, y = 0) => { const h = []; for (let i = 0; i < 1400; i++) { const s = (i - 700) * 10, n = [0, 1, 2].map((c) => g.n[c] + (g.d[c] * s + tw[c] * y) / Rm), l = Math.hypot(...n); dryLand(regs, G, (n[0] / l) * Rm, (n[1] / l) * Rm, (n[2] / l) * Rm, sp, 1, out); h.push(out.own); } return h; };
    const ruled = regularity(prof(one(0))), varied = prof(one(1)), r = regularity(varied);
    assert.ok(ruled.r > 0.9, `without vary the field is ruled: ${ruled.r.toFixed(2)}`);
    assert.ok(r.r < 0.75 && r.sd > 0.5, `with vary it is not: ${r.r.toFixed(2)} (sd ${r.sd.toFixed(2)} m), lam ${g.lam.toFixed(0)} m`);
    // (every face keeps its angle: no step steeper than the slip face, give or take the 2 m grid's own widening)
    const steep = (h) => { let w = 0; for (let i = 1; i < h.length; i++) w = Math.max(w, Math.abs(h[i] - h[i - 1]) / 10); return w; }, worst = steep(varied);
    assert.ok(worst <= SLIP * 1.02 && worst > WINDWARD, `the steepest step ${worst.toFixed(3)}`);
    // (a grid too coarse for the crests carries their mean, widened as every profile's band limit widens it; with the breaks (drylands.js BREAK_MEAN) the coarse grid stands over the fine one as it
    // does without them, so the field does not rise or sink as the ground's detail changes)
    const avg = (v, sp) => { let t = 0; for (const y of [-6000, -3000, 0, 3000, 6000]) t += prof(one(v), sp, y).reduce((p, q) => p + q, 0); return t; }, k0 = avg(0, g.lam / 4) / avg(0, 2), k1 = avg(1, g.lam / 4) / avg(1, 2); // (five transects, 3 km apart: the breaks' share is a mean over many crests)
    assert.ok(Math.abs(k1 / k0 - 1) < 0.25, `the coarse grid's mean over the fine one's: ${k1.toFixed(2)} with the breaks, ${k0.toFixed(2)} without`);
  }
});

// ───────── the stripes: the card's scale stack on the processor ─────────
// sand's tile (gen/terrain-materials-glsl.js mat_sand): a ripple, a Blender wave along the tile turned 0.4 rad, its phase pushed about by a noise; the grain (a fine fbm) averages out at the scales here
const hash = (i, j) => { let h = (i * 374761393 + j * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const vnoise = (x, y, P) => { const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), w = (a, b) => hash(((a % P) + P) % P, ((b % P) + P) % P);
  return (w(i, j) * (1 - sx) + w(i + 1, j) * sx) * (1 - sy) + (w(i, j + 1) * (1 - sx) + w(i + 1, j + 1) * sx) * sy; };
function sandTile() {
  const N = MAT_SIZE, T = new Float32Array(N * N), c = Math.cos(0.4), s = Math.sin(0.4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, px = u * 2, py = v * 2, rx = c * px - s * py; // (TILE 2 m, the wave along the turned x)
    const fb = 0.65 * vnoise(u * 12, v * 12, 12) + 0.35 * vnoise(u * 24, v * 24, 24); // (the distortion's noise, periodic over the tile as the bake makes it)
    T[y * N + x] = 0.25 + 0.5 * (0.5 + 0.5 * Math.sin(rx * 48 + 3 * (fb * 2 - 1) - Math.PI / 2));
  }
  return T;
}
/** The tile's mips (box), sampled as textureLod does: bilinear in a level, linear between levels, wrapping. */
function mips(T) { const out = [{ n: MAT_SIZE, a: T }]; for (let n = MAT_SIZE >> 1; n >= 1; n >>= 1) { const p = out[out.length - 1].a, m = n * 2, a = new Float32Array(n * n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) a[y * n + x] = 0.25 * (p[2 * y * m + 2 * x] + p[2 * y * m + 2 * x + 1] + p[(2 * y + 1) * m + 2 * x] + p[(2 * y + 1) * m + 2 * x + 1]); out.push({ n, a }); } return out; }
function lodAt(M, u, v, lod) {
  const L = Math.max(0, Math.min(M.length - 1, lod)), l0 = Math.floor(L), l1 = Math.min(M.length - 1, l0 + 1), f = L - l0;
  const at = ({ n, a }) => { const x = u * n - 0.5, y = v * n - 0.5, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, g = (p, q) => a[(((q % n) + n) % n) * n + (((p % n) + n) % n)];
    return (g(i, j) * (1 - fx) + g(i + 1, j) * fx) * (1 - fy) + (g(i, j + 1) * (1 - fx) + g(i + 1, j + 1) * fx) * fy; };
  return at(M[l0]) * (1 - f) + at(M[l1]) * f;
}
const MS = [null, [2, 1, -1, 2], [3, 2, -2, 3], [4, 3, -3, 4], [5, 2, -2, 5]]; // (matEval's turns, column-major as GLSL's mat2(a, b, c, d))
/**
 * The color a material's scale stack gives (its ratio to the tile's mean) at ground points d meters out along a heading, seen from a camera hC meters up with a pixel of dth rad: the finest scale and
 * the coarse ones up to kN (matEval: each 16 times the last, turned by its integer matrix, skipped past mip 7.5).
 */
function stack(M, mean, S, kN, d, hC, dth, head) {
  const fa = d * dth, fl = (d * d / hC) * dth, foot = Math.sqrt(fa * fl), x = d * Math.cos(head), y = d * Math.sin(head);
  let rt = Math.pow((lodAt(M, x / S, y / S, Math.log2(Math.max(fa, fl) / S * MAT_SIZE)) + 0.02) / (mean + 0.02), 1.25);
  for (let k = 1; k <= kN; k++) {
    const sc = (1 / S) * 0.0625 ** k, [a, b, c, e] = MS[k], det = a * e - b * c, u = a * x * sc + c * y * sc + 0.37 * k, v = b * x * sc + e * y * sc + 0.61 - 0.11 * k;
    const lod = Math.log2(Math.max(foot * sc * Math.sqrt(det) * MAT_SIZE, 1e-6)) + 0.5;
    if (lod > 7.5) continue;
    rt *= Math.pow((lodAt(M, u, v, lod) + 0.02) / (mean + 0.02), 0.9);
  }
  return rt;
}
/** The stripes' regularity in a signal: the autocorrelation's highest peak past its first dip below zero (1: a ruled pattern, 0: none); a signal that hardly varies (under 0.5%) has none. */
function regularity(sig) {
  const n = sig.length, m = sig.reduce((a, b) => a + b, 0) / n, x = sig.map((v) => v - m), v0 = x.reduce((a, b) => a + b * b, 0);
  if (Math.sqrt(v0 / n) < 0.005 * Math.abs(m)) return { r: 0, sd: Math.sqrt(v0 / n) };
  let best = 0, dip = false;
  for (let L = 1; L < n / 3; L++) { let s = 0; for (let i = 0; i + L < n; i++) s += x[i] * x[i + L]; const r = (s / v0) * (n / (n - L)); if (r < 0) dip = true; else if (dip && r > best) best = r; }
  return { r: best, sd: Math.sqrt(v0 / n) };
}

test('version 4 deserts: the sand\'s ripple tile no longer comes back as ruled stripes across the ground', () => {
  assert.ok(MAT_RULED.has('sand') && MAT_RULED.has('snow'));
  assert.equal(coarseScales('sand', false), 4, 'versions 1 to 3 keep every scale (unchanged)');
  assert.equal(coarseScales('dirt', true), 4, 'a material whose tile is no ruled pattern keeps every scale');
  const M = mips(sandTile()), mean = M[M.length - 1].a[0], S = MAT_STYLE.sand.S;
  // (a desert view's camera, planet-shots.mjs: 1,500 m up looking 12 km out, 180 rows over about 0.7 rad; the ground from 2 to 14 km, every 15 m, each point sampled at its pixel's footprint)
  const run = (kN, head) => { const sig = []; for (let d = 2000; d < 14000; d += 15) sig.push(stack(M, mean, S, kN, d, 1500, 0.7 / 180, head)); return regularity(sig); };
  const rows = [];
  for (let h = 0; h < 12; h++) { const head = (h * Math.PI) / 12; rows.push([head, run(4, head), run(coarseScales('sand', true), head)]); }
  const say = rows.map(([h, b, a]) => `${h.toFixed(2)} rad: ${b.r.toFixed(2)} (sd ${b.sd.toFixed(3)}) -> ${a.r.toFixed(2)} (sd ${a.sd.toFixed(3)})`).join('; ');
  const med = rows.map((r) => r[1].r).sort((p, q) => p - q)[rows.length >> 1];
  // (before: ruled along most headings (along the crests none), the color swinging about 30% from stripe to stripe)
  assert.ok(med > 0.4 && rows.every((r) => r[1].sd > 0.2), `the old stack drew ruled stripes: ${say}`);
  // (after: no stripe anywhere; the desert's color from 2 km out is the map's and the ground's own (gpu-terrain-glsl.js dk), the sand's tile only near)
  assert.ok(rows.every((r) => r[2].r < 0.25 && r[2].sd < 0.02), `version 4's stack draws none: ${say}`);
});
