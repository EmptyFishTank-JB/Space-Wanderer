// The clouds' volume, the part every sea program may read (gpu-cloud3d.js says what and why): the column over a point grown from the coverage field (the map's, the cumulus, the storm: the library's own
// cloudCover, cumulusAt, stormCover), its density at a height, the sun's light through it, and the ground's shade by the sun's optical depth through four taps of the layer. Included in the sea's
// common part (gpu-sea-glsl.js), after toMap, texUVG and mapAtG, before the sea's own clouds; the march that draws it is gpu-cloud3d-glsl.js.
import { CL3 } from './gpu-cloud3d.js';
import { WX_LIB } from './gpu-cloud-wx-glsl.js';

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
export const CLOUD3D_LIB = `
// ───────── the clouds' volume (gpu-cloud3d.js) ─────────
const float C3_TAUK = ${f(CL3.tauK)}, C3_ERODE = ${f(CL3.erode)}, C3_STRATMIN = ${f(CL3.stratMin)}, C3_STRATVAR = ${f(CL3.stratVar)}, C3_CULIFT = ${f(CL3.cuLift)}, C3_CUTOP = ${f(CL3.cuTop)};
const float C3_STORMTH = ${f(CL3.stormThick)}, C3_MAXTH = ${f(CL3.maxThick)}, C3_BASEVAR = ${f(CL3.baseVar)}, C3_SHADOWK = ${f(CL3.shadowK)};
const float C3_TAPZ[4] = float[4](${CL3.tapZ.map(f).join(', ')});
const float C3_TAPDZ[4] = float[4](${CL3.tapDz.map(f).join(', ')});
// a pseudo-3D value noise from the 2D table (the slices offset by a whole number of cells, blended): p in noise cells
float c3n3(vec3 p) {
  float zf = floor(p.z), a = p.z - zf;
  a = a * a * (3.0 - 2.0 * a);
  return mix(detailN(p.x + zf * 37.7, p.y + zf * 17.3), detailN(p.x + (zf + 1.0) * 37.7, p.y + (zf + 1.0) * 17.3), a);
}
// the column over a point (tm: its up in the map's frame): the cover a, the base zB and thickness th (m over the sea), the column's optical depth tau, the cumulus's share fc
struct C3Col { float a; float zB; float th; float tau; float fc; };
C3Col c3Col(vec3 tm, float foot, int oct) {
  C3Col c;
  c.a = 0.0; c.zB = 0.0; c.th = 1.0; c.tau = 0.0; c.fc = 0.0;
  vec2 f = texUVG(tm);
  float mp = 0.0, cu = 0.0, st = 0.0;
  if ((FLAGS & CLOUDS) != 0) mp = cloudCover(f.x + OFF, f.y, foot, oct);
  if ((FLAGS & CUMULUS) != 0) {
    int j = f.y < 0.0 ? 0 : f.y > TEX_H - 1.0 ? TEX_HI - 1 : int(f.y);
    cu = cumulusAt(mod(f.x + OFF, TEX_W) * KMT * cosLat(j), f.y * KMT, foot / 1000.0);
  }
  if ((FLAGS & STORM) != 0) st = stormCover(tm);
  float a = 1.0 - (1.0 - mp) * (1.0 - cu) * (1.0 - st);
  if (a < 0.004) return c;
  vec4 clv = uS[SH_CLV];
  vec2 pm = tm.xy * uS[SH_EYE].y;
  float nh = detailN(pm.x / 2400.0 + 3.1, pm.y / 2400.0 + 8.8), nb = detailN(pm.x / 9000.0 + 41.0, pm.y / 9000.0 + 5.0), th = 0.0;
  if (mp > 0.004) th = C3_STRATMIN + C3_STRATVAR * pow(mp, 0.6);
  if (cu > 0.004) th = max(th, C3_CULIFT + C3_CUTOP * clv.z * pow(cu, 0.6) * (0.7 + 0.6 * nh));
  if (st > 0.004) th = max(th, C3_STORMTH * (0.6 + 0.4 * st));
  c.a = a; c.zB = clv.x + C3_BASEVAR * (nb - 0.5) * 2.0; c.th = max(min(th * clv.y, C3_MAXTH), 60.0);
  c.tau = -log(1.0 - C3_TAUK * a) * clv.w; c.fc = cu / (mp + cu + 1e-3);
  return c;
}
float c3Bump(float x, float fc) {
  if (x <= 0.0 || x >= 1.0) return 0.0;
  float q = 1.0 - x;
  return (1.0 - fc) * 30.0 * x * x * q * q + fc * 12.0 * x * q * q;
}
float c3Cdf(float x, float fc) {
  x = clamp(x, 0.0, 1.0);
  float x2 = x * x;
  return (1.0 - fc) * x2 * x * (10.0 - 15.0 * x + 6.0 * x2) + fc * (6.0 * x2 - 8.0 * x2 * x + 3.0 * x2 * x2);
}
// the density (1/m) at height h in a column, before the 3D noise's erosion
float c3Dens0(C3Col c, float h) { return c.tau * c3Bump((h - c.zB) / c.th, c.fc) / c.th; }
// the 3D noise's erosion at a point (pm: its place in the map's frame, m): ragged where the cover is thin and at the top
float c3Erode(vec3 pm, float a, float x) {
  float n = 0.65 * c3n3(pm / 650.0) + 0.35 * c3n3(pm / 190.0 + 7.7);
  return smoothstep(0.0, 0.55, n - (1.0 - a) * 0.5 + 0.15 - 0.22 * x);
}
// how lit the water or the ground is under the clouds at q (the eye's plane, m; z 0): the sun's optical depth along its ray through the layer, four taps (gpu-cloud3d.js sunTau)
float c3SunLit(vec3 q, vec3 L, float footM) {
  float slant = max(0.06, L.z), tau = 0.0, base = uS[SH_CLV].x;
  for (int k = 0; k < 4; k++) {
    float z = base + C3_TAPZ[k], s = min(z / slant, 165000.0);
    vec3 up2;
    mapAtG(q.x + L.x * s, q.y + L.y * s, z, up2);
    C3Col c = c3Col(up2, footM, 2);
    if (c.a > 0.004 && z > c.zB && z < c.zB + c.th) tau += c3Dens0(c, z) * C3_TAPDZ[k] / slant;
  }
  return 1.0 - C3_SHADOWK * (1.0 - exp(-tau * C3_ERODE));
}
${WX_LIB}
// the volume's shade of the water: the layered weather's (CLV3.x 1) or the old deck's
float c3SunLitX(vec3 q, vec3 L, float footM) { return uS[SH_CLV3].x > 0.5 ? c3SunLitL(q, L, footM) : c3SunLit(q, L, footM); }
`;
