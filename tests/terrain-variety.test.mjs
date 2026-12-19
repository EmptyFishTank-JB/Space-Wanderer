// The plate-driven generator's variety and climate (src/flight/terrain.js, celestial.js): continents of every size over many seeds, the land share, the ice line by
// the world's temperature, rivers that stay continuous and dry, no seams where the cube map's faces meet, bounded heights.
import test from 'node:test';
import assert from 'node:assert/strict';
import { terrainFor, terrainUnit, riverAt } from '../src/flight/terrain.js';
import { bodyTexture, TEX_W, TEX_H, tempAtLat, meanTempC } from '../src/render/celestial.js';

const body = (id, tempK = 288, radiusKm = 6371) => ({ id, type: 'earth_like', kind: 'planet', radiusKm, atmosphere: 'thick', tempK });
const dir = (lat, lon) => [Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)];
const norm = (v) => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };

/** Land share and landmasses (shares of the sphere's area, biggest first) of a world, from a coarse map. */
function landmasses(P, GW = 144, GH = 72) {
  const land = new Uint8Array(GW * GH); let tot = 0, lw = 0;
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) { const lat = ((j + 0.5) / GH - 0.5) * Math.PI, w = Math.cos(lat); tot += w; if (terrainUnit(P, dir(lat, ((i + 0.5) / GW) * Math.PI * 2), false) > 0) { land[j * GW + i] = 1; lw += w; } }
  const lab = new Int32Array(GW * GH).fill(-1), comps = [];
  for (let k = 0; k < GW * GH; k++) {
    if (!land[k] || lab[k] >= 0) continue;
    let a = 0; const st = [k]; lab[k] = comps.length;
    while (st.length) {
      const c = st.pop(), i = c % GW, j = (c / GW) | 0; a += Math.cos(((j + 0.5) / GH - 0.5) * Math.PI);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const jj = j + dj; if (jj < 0 || jj >= GH) continue; const q = jj * GW + ((i + di + GW) % GW); if (land[q] && lab[q] < 0) { lab[q] = comps.length; st.push(q); } }
    }
    comps.push(a / tot);
  }
  return { land: lw / tot, comps: comps.sort((a, b) => b - a) };
}

test('over many seeds: land share 20-46% (mean 28-40%), big continents, medium ones, islands, and sometimes a supercontinent', () => {
  const S = [];
  for (let s = 0; s < 14; s++) S.push(landmasses(terrainFor(body(`v${s}`), `sysV${s}`)));
  for (const [s, m] of S.entries()) assert.ok(m.land > 0.2 && m.land < 0.46, `seed ${s}: land ${m.land.toFixed(2)}`);
  const mean = S.reduce((a, m) => a + m.land, 0) / S.length;
  assert.ok(mean > 0.28 && mean < 0.4, `mean land ${mean.toFixed(2)}`);
  const big = (m) => m.comps.filter((a) => a > 0.03).length, small = (m) => m.comps.filter((a) => a > 0.0004 && a <= 0.03).length, share1 = (m) => m.comps[0] / m.land;
  assert.ok(S.filter((m) => big(m) >= 2).length >= S.length * 0.55, 'most worlds have two or more big continents');
  assert.ok(S.every((m) => big(m) >= 1), 'every world has a big continent');
  assert.ok(S.filter((m) => small(m) >= 6).length >= S.length * 0.8, 'islands and small continents on nearly every world');
  assert.ok(S.filter((m) => share1(m) > 0.9).length <= S.length * 0.4, 'a single supercontinent only on a minority');
  assert.ok(S.some((m) => share1(m) > 0.85) && S.some((m) => share1(m) < 0.6), 'both kinds occur');
  assert.ok(new Set(S.map((m) => big(m))).size >= 2, 'the count of continents varies');
});

test('the ice line follows the world\'s temperature: 65-76 degrees on a temperate world, lower on a cold one, none on a hot one', () => {
  const iceLat = (M) => { for (let d = 0; d <= 90; d += 0.5) if (tempAtLat(M, (d * Math.PI) / 180) < -15) return d; return 91; };
  const temperate = iceLat(meanTempC(body('a', 288))), cold = iceLat(meanTempC(body('b', 258))), hot = iceLat(meanTempC(body('c', 320)));
  assert.ok(temperate >= 65 && temperate <= 76, `temperate ${temperate}`);
  assert.ok(cold < temperate - 8, `cold ${cold}`);
  assert.equal(hot, 91, 'a hot world has no ice at the sea level');
  // the painted map: the zonal share of white ground and sea ice by latitude
  const lineOf = (b, sys) => {
    const tex = bodyTexture(b, sys); let line = 91, low = 0, n = 0;
    for (let j = TEX_H >> 1; j < TEX_H; j++) {
      let white = 0; for (let i = 0; i < TEX_W; i++) { const k = (j * TEX_W + i) * 3; if (tex.data[k] > 196 && tex.data[k + 1] > 202 && tex.data[k + 2] > 208) white++; }
      const lat = (j / (TEX_H - 1) - 0.5) * 180; if (white / TEX_W > 0.5 && line === 91) line = lat;
      if (lat < 55) { low += white; n += TEX_W; }
    }
    return { line, low: low / n };
  };
  const t = lineOf(body('ice1', 288), 'sysI'), c = lineOf(body('ice2', 258), 'sysI'), h = lineOf(body('ice3', 320), 'sysI');
  assert.ok(t.line >= 62 && t.line <= 82, `temperate map's ice line ${t.line}`);
  assert.ok(t.low < 0.04, `white below 55 degrees on a temperate world: ${t.low.toFixed(3)}`);
  assert.ok(c.line < t.line - 6, `cold ${c.line} vs temperate ${t.line}`);
  assert.ok(h.line > 80 && h.low < 0.03, `hot: line ${h.line}, low ${h.low.toFixed(3)}`);
});

test('rivers are dry land, continuous, and carved into the relief without steps; lakes are basins', () => {
  const P = terrainFor(body('river1'), 'sysR');
  let nRiver = 0, land = 0, wetRiver = 0; const pts = [];
  for (let k = 0; k < 30000; k++) {
    const z = 1 - (2 * k + 1) / 30000, a = k * 2.399963, r = Math.sqrt(1 - z * z), n = [r * Math.cos(a), z, r * Math.sin(a)], h = terrainUnit(P, n, false);
    if (h > 0) land++;
    if (riverAt(P, n) > 0.5) { nRiver++; pts.push(n); if (h <= 0) wetRiver++; }
  }
  assert.ok(wetRiver / nRiver < 0.06, `rivers lie on dry land (their mouths at the coast aside): ${wetRiver}/${nRiver} in the water`);
  assert.ok(nRiver / land > 0.002 && nRiver / land < 0.08, `river share of the land ${(nRiver / land).toFixed(4)}`);
  assert.ok(P.riv.lakes >= 1, 'a lake or two');
  let worst = 0, worstR = 0;
  for (let q = 0; q < Math.min(80, pts.length); q++) {
    const p = pts[(q * 37) % pts.length], t1 = norm([-p[1], p[0], 0]), t2 = [p[1] * t1[2] - p[2] * t1[1], p[2] * t1[0] - p[0] * t1[2], p[0] * t1[1] - p[1] * t1[0]], a = q * 1.7, d = [t1[0] * Math.cos(a) + t2[0] * Math.sin(a), t1[1] * Math.cos(a) + t2[1] * Math.sin(a), t1[2] * Math.cos(a) + t2[2] * Math.sin(a)];
    let prev = null, prevR = null;
    for (let i = 0; i < 40; i++) {
      const s = i * 0.0006, n = norm([p[0] + d[0] * s, p[1] + d[1] * s, p[2] + d[2] * s]), riv = P.riv, h = terrainUnit(P, n, false), rv = riverAt(P, n);
      P.riv = null; const h0 = terrainUnit(P, n, false); P.riv = riv; // (the same ground without the carving: what the valley adds is what's tested, the mountains' own slopes aside)
      if (prev !== null) { worst = Math.max(worst, Math.abs((h - h0) - prev)); worstR = Math.max(worstR, Math.abs(rv - prevR)); }
      prev = h - h0; prevR = rv;
    }
  }
  assert.ok(worst < 0.012, `largest step the carving adds along a river: ${worst}`);
  assert.ok(worstR < 0.25, `largest step in the river share: ${worstR}`);
  // the valley lies lower than the ground beside it: a river's height is below the mean of the points 0.05 rad round it
  let lower = 0, m = 0;
  for (let q = 0; q < Math.min(60, pts.length); q++) { const p = pts[(q * 53) % pts.length], t1 = norm([-p[1], p[0], 0]); let side = 0; for (const sgn of [-1, 1]) side += terrainUnit(P, norm([p[0] + sgn * t1[0] * 0.05, p[1] + sgn * t1[1] * 0.05, p[2] + sgn * t1[2] * 0.05]), false) / 2; if (terrainUnit(P, p, false) < side + 0.02) lower++; m++; }
  assert.ok(lower / m > 0.7, `rivers lie in valleys: ${lower}/${m}`);
});

test('no seams where the cube map\'s faces meet, and none at the poles', () => {
  const face = (n) => { const a = n.map(Math.abs); return a[0] >= a[1] && a[0] >= a[2] ? (n[0] > 0 ? 0 : 1) : a[1] >= a[2] ? (n[1] > 0 ? 2 : 3) : (n[2] > 0 ? 4 : 5); };
  for (const [id, sys] of [['seam1', 'sysS'], ['seam2', 'sysT']]) {
    const P = terrainFor(body(id, 288, 5000), sys); let jump = 0, nSwitch = 0;
    for (let g = 0; g < 220; g++) { // great circles at random: a step across a face change against the steps on either side of it
      const a = norm([Math.sin(g * 1.3), Math.cos(g * 2.1), Math.sin(g * 0.7 + 1)]), b0 = norm([Math.cos(g * 0.9), Math.sin(g * 1.7 + 2), Math.cos(g * 2.9)]), dp = a[0] * b0[0] + a[1] * b0[1] + a[2] * b0[2], b = norm([b0[0] - a[0] * dp, b0[1] - a[1] * dp, b0[2] - a[2] * dp]), H = [], F = [];
      for (let i = 0; i < 1600; i++) { const t = i * 0.0007, n = [a[0] * Math.cos(t) + b[0] * Math.sin(t), a[1] * Math.cos(t) + b[1] * Math.sin(t), a[2] * Math.cos(t) + b[2] * Math.sin(t)]; H.push(terrainUnit(P, n, false)); F.push(face(n)); }
      for (let i = 2; i < 1598; i++) if (F[i] !== F[i + 1]) { nSwitch++; jump = Math.max(jump, Math.abs((H[i + 1] - H[i]) - ((H[i] - H[i - 1]) + (H[i + 2] - H[i + 1])) / 2)); }
    }
    assert.ok(nSwitch > 120, `${nSwitch} face changes were crossed`);
    assert.ok(jump < 0.04, `${id}: largest jump at a face change ${jump}`);
    for (const lat of [Math.PI / 2, -Math.PI / 2]) for (let k = 0; k < 8; k++) assert.ok(Math.abs(terrainUnit(P, dir(lat - Math.sign(lat) * 0.0005, k), false) - terrainUnit(P, dir(lat, 0), false)) < 0.08, "smooth at the pole");
  }
});

test('heights stay within the world\'s bounds on every kind of world', () => {
  for (const [i, b] of [body('bd1'), body('bd2', 250, 8000), { ...body('bd3'), type: 'rocky', radiusKm: 3000 }, { ...body('bd4'), type: 'icy', radiusKm: 4000, tempK: 150 }].entries()) {
    const P = terrainFor(b, `sysB${i}`); let lo = 9, hi = -9;
    for (let k = 0; k < 4000; k++) { const z = 1 - (2 * k + 1) / 4000, a = k * 2.399963, r = Math.sqrt(1 - z * z), h = terrainUnit(P, [r * Math.cos(a), z, r * Math.sin(a)]); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    assert.ok(hi <= 1.0001 && lo >= -1.0001, `${b.id}: ${lo.toFixed(2)}..${hi.toFixed(2)}`);
    assert.ok(hi > 0.5, `${b.id}: a high range exists (${hi.toFixed(2)})`);
  }
});
