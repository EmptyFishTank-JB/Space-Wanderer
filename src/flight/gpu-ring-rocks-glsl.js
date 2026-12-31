// The ring rocks' programs (GLSL ES 3.00; gpu-ring-rocks.js says what is sent). RR_VS: a triangle three vertices from the vertex's index alone, a LOD's lattice on
// the cube's faces (ring-rock-shapes.js lodTri, latticeDir: the same sums, the same tangent warp as cubesphere.js faceDir), the radii and cavities from the table,
// the instance's spin (Rodrigues about its axis), its reach, its place from the eye: its facet's normal flat (the pixel style's facets), the faces turned away
// dropped. RR_FS: the rock's surface and light, per pixel:
//   - the material (gpu-ring-rocks.js MAT_VEC4: water ice, dirty ice, silicate, carbonaceous, iron-nickel): its albedo the instance's, its highlight (ice glassy,
//     iron's tinted by its own color), ice's sparkle (frost crystals in the rock's own frame, one a pixel's footprint, each glinting where its facet mirrors the
//     star to the eye: they twinkle as the rock turns), the opposition surge (the regolith's and the ice's brightening as the star comes behind the eye);
//   - the surface: small craters (two Voronoi scales in the rock's frame, a dark floor and a bright rim, fading out where finer than a pixel), regolith gathered
//     in the cavities (smoother, a little darker on rock), frost in the cold traps (the cavities and the patches a low noise gives), a grain;
//   - the light: Lambert and Lommel-Seeliger mixed by material (the dark regolith scatters as Lommel-Seeliger: no limb darkening), the world's shadow (a
//     cylinder along the star's light, its edge as soft as the star's disc), the light filtering down through the ring's layer to a rock deep in it (exp(-tau
//     path)), the ring's world lighting the side toward it, a floor of starlight;
//   - the haze between: the layer's optical depth along the eye's path through it, toward the ring's lit color, brighter looking toward the star (its dust
//     forward-scatters), and a LOD crossfade's screen door. Depth is the frame's (1/z in meters).
import { TABLE_HEAD, INST_TEX, INST_PER } from './gpu-ring-rocks.js';
import { MAT_VEC4 } from './gpu-ring-rocks.js';

const fl = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));

export const RR_VS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uTable;   // RGBA32F: a row a shape (vertices two a texel: radius, cavity), its header at TABLE_HEAD
uniform sampler2D uInst;    // RGBA32F: INST_TEX texels an instance, INST_PER instances a row
uniform ivec3 uRun;         // x: the LOD's cells along a face's edge, y: where its vertices start, z: the run's first instance
uniform vec4 uView;         // picture width, height, focal length, near
uniform vec3 uR, uU, uF;    // the camera's axes (world)
const int TABLE_HEAD = ${TABLE_HEAD};
const int INST_TEX = ${INST_TEX};
const int INST_PER = ${INST_PER};
const float QPI = 0.78539816339;
flat out vec3 vN;           // the facet's normal (world)
flat out vec4 vA;           // albedo, frost
flat out vec4 vK;           // fade, material, height in the layer, reach (m)
out vec3 vLoc;              // the rock's own frame, meters (the surface's detail is laid on the rock)
out vec3 vRel;              // from the eye, meters (world axes)
out float vCav;
vec3 faceDirG(int f, float u, float v) {
  vec3 n, s, t;
  if (f == 0) { n = vec3(1, 0, 0); s = vec3(0, 1, 0); t = vec3(0, 0, 1); }
  else if (f == 1) { n = vec3(-1, 0, 0); s = vec3(0, 1, 0); t = vec3(0, 0, 1); }
  else if (f == 2) { n = vec3(0, 1, 0); s = vec3(1, 0, 0); t = vec3(0, 0, 1); }
  else if (f == 3) { n = vec3(0, -1, 0); s = vec3(1, 0, 0); t = vec3(0, 0, 1); }
  else if (f == 4) { n = vec3(0, 0, 1); s = vec3(1, 0, 0); t = vec3(0, 1, 0); }
  else { n = vec3(0, 0, -1); s = vec3(1, 0, 0); t = vec3(0, 1, 0); }
  return normalize(n + s * tan(u * QPI) + t * tan(v * QPI));
}
// a lattice vertex (k = f (N+1)^2 + j (N+1) + i) at its radius (unit reach), its cavity in w
vec4 corner(int row, int N, int off, int k) {
  int M = N + 1, f = k / (M * M), q = k - f * M * M, j = q / M, i = q - j * M, o = off + k;
  vec4 tx = texelFetch(uTable, ivec2(o >> 1, row), 0);
  vec2 rc = (o & 1) == 1 ? tx.zw : tx.xy;
  return vec4(faceDirG(f, -1.0 + 2.0 * float(i) / float(N), -1.0 + 2.0 * float(j) / float(N)) * rc.x, rc.y);
}
vec4 inst(int k, int t) { return texelFetch(uInst, ivec2((k % INST_PER) * INST_TEX + t, k / INST_PER), 0); }
vec3 spin(vec3 p, vec3 a, float c, float s) { return p * c + cross(a, p) * s + a * dot(a, p) * (1.0 - c); }
const vec4 GONE = vec4(0.0, 0.0, -2.0, 1.0);
void main() {
  int N = uRun.x, vid = gl_VertexID, t = vid / 3, cn = vid - t * 3, k = uRun.z + gl_InstanceID;
  vec4 i0 = inst(k, 0), i1 = inst(k, 1), i2 = inst(k, 2), i3 = inst(k, 3);
  int row = int(i0.w + 0.5);
  // ring-rock-shapes.js lodTri: a face's cells in rows, each split a, b, c and a, c, d
  int per = 2 * N * N, f = t / per, rr = t - f * per, cell = rr / 2, ci = cell - (cell / N) * N, cj = cell / N, M = N + 1, a = f * M * M + cj * M + ci;
  int kb = (rr & 1) == 1 ? a + M + 1 : a + 1, kc = (rr & 1) == 1 ? a + M : a + M + 1;
  vec4 C0 = corner(row, N, uRun.y, a), C1 = corner(row, N, uRun.y, kb), C2 = corner(row, N, uRun.y, kc);
  float c = cos(i1.w), s = sin(i1.w), rad = i2.x;
  vec3 ax = normalize(i1.xyz), rel = i0.xyz;
  vec3 Q0 = rel + spin(C0.xyz, ax, c, s) * rad, Q1 = rel + spin(C1.xyz, ax, c, s) * rad, Q2 = rel + spin(C2.xyz, ax, c, s) * rad;
  vec3 n = cross(Q1 - Q0, Q2 - Q0);
  n *= 1.0 / max(length(n), 1e-20);
  if (dot(n, (Q0 + Q1 + Q2) / 3.0 - rel) < 0.0) n = -n; // (every lattice point is out from the middle: the facet faces away from it)
  if (dot(n, Q0) > 0.0) { gl_Position = GONE; vN = vec3(0.0); vA = vec4(0.0); vK = vec4(0.0); vLoc = vec3(0.0); vRel = vec3(0.0); vCav = 0.0; return; }
  vec4 Cn = cn == 0 ? C0 : cn == 1 ? C1 : C2;
  vec3 Q = cn == 0 ? Q0 : cn == 1 ? Q1 : Q2;
  vN = n; vA = i3; vK = vec4(i2.y, i2.z, i2.w, rad);
  vLoc = Cn.xyz * rad + vec3(i0.w * 3.17, i0.w * 1.31, i0.w * 2.07);
  vRel = Q; vCav = Cn.w;
  vec3 v = vec3(dot(Q, uR), dot(Q, uU), dot(Q, uF));
  gl_Position = vec4(v.x * 2.0 * uView.z / uView.x, -v.y * 2.0 * uView.z / uView.y, v.z - 2.0 * uView.w, v.z);
}`;

export const RR_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uBaseZ;   // the picture's depth before this pass (the shared frame's)
/*Z_GLSL*/
uniform vec3 uL;            // toward the star (world)
uniform vec4 uSun;          // the star's share the eye sees, the starlight floor, time (s), the star's angular radius (tan)
uniform vec4 uPlanet;       // the ring's world: its middle from the eye (km), its radius (km; 0: none)
uniform vec4 uShine;        // the world's light: its color (0..255), its strength
uniform vec3 uRingAx;       // the ring's plane's normal
uniform vec4 uRing;         // the layer's thickness (km), its optical depth here, the eye's height over its middle (km), the haze's strength
uniform vec4 uHaze;         // the ring's lit color here (0..255), its dust fraction
uniform vec4 uMat[${MAT_VEC4.length}];      // per material: spec, sparkle, opposition surge, metal
flat in vec3 vN;
flat in vec4 vA;
flat in vec4 vK;
in vec3 vLoc;
in vec3 vRel;
in float vCav;
layout(location = 0) out vec4 oC;
layout(location = 1) out vec4 oZ;
float bayer4(vec2 fc) {
  ivec2 p = ivec2(fc) & 3;
  int i = p.x + p.y * 4;
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i]) + 0.5) / 16.0;
}
float h31(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
vec3 h33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float vn3(vec3 p) {
  vec3 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1, 0, 0)), u.x), mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), u.x), u.y),
             mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), u.x), mix(h31(i + vec3(0, 1, 1)), h31(i + vec3(1, 1, 1)), u.x), u.y), u.z);
}
// a crater field: x the distance to the nearest crater's middle over its radius (a crater a cell, its size the cell's hash), y its id
vec2 craters(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  float best = 9.0, id = 0.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(x, y, z), o = h33(i + g), r = g + o - f;
    float rad = 0.18 + 0.32 * h31(i + g + 11.0), d = length(r) / rad;
    if (d < best) { best = d; id = h31(i + g); }
  }
  return vec2(best, id);
}
// a crater's light: the floor darker, the rim a bright ring (x: distance over radius)
float craterK(float d) { return d < 1.0 ? -0.16 * (1.0 - d * d) : d < 1.35 ? 0.12 * (1.0 - abs(d - 1.12) / 0.23) : 0.0; }
float slabPath(float he, float hf, float H, float len) {
  // the length (same units as len) of the eye's segment to the pixel that lies inside |h| < H, h going from he to hf
  float dh = hf - he;
  if (abs(dh) < 1e-6) return abs(he) < H ? len : 0.0;
  float t0 = clamp((-H - he) / dh, 0.0, 1.0), t1 = clamp((H - he) / dh, 0.0, 1.0);
  return abs(t1 - t0) * len;
}
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  float iz = gl_FragCoord.w;
  if (iz <= zDecode(texelFetch(uBaseZ, P, 0))) discard;
  float fade = vK.x;
  if (fade != 0.0) { float b = bayer4(gl_FragCoord.xy); if (fade > 0.0 ? b >= fade : b < -fade) discard; }
  int mat = int(vK.y + 0.5);
  vec4 M = uMat[mat];
  float rad = max(vK.w, 0.05), foot = max(length(fwidth(vLoc)), 1e-4);
  vec3 n = vN, V = normalize(-vRel), L = uL;
  vec3 alb = vA.rgb * 255.0;
  // small craters: two scales, each fading out where its cells are finer than a couple of pixels
  float k1 = 1.0 - smoothstep(0.15, 0.5, foot / (rad * 0.35)), k2 = 1.0 - smoothstep(0.15, 0.5, foot / (rad * 0.1));
  float relief = 0.0;
  if (k1 > 0.0) { vec2 c1 = craters(vLoc / (rad * 0.35)); relief += k1 * craterK(c1.x); }
  if (k2 > 0.0) { vec2 c2 = craters(vLoc / (rad * 0.1) + 5.7); relief += k2 * 0.7 * craterK(c2.x); }
  // a grain, and regolith gathered in the cavities (smoother: the grain quieter there)
  float g = (vn3(vLoc / (rad * 0.06)) - 0.5) * k2 * 0.16 * (1.0 - 0.6 * vCav);
  alb *= 1.0 + relief + g;
  if (mat >= 2) alb *= 1.0 - 0.12 * vCav; // (rock: the fine regolith in the hollows a little darker)
  // frost in the cold traps: the cavities, and patches
  float frost = vA.a * smoothstep(0.55, 0.75, vn3(vLoc / (rad * 0.4) + 2.3) * 0.7 + vCav * 0.6);
  alb = mix(alb, vec3(236.0, 243.0, 252.0), frost * 0.85);
  // the light
  float mu0 = dot(n, L), mu = max(dot(n, V), 0.0), cosA = clamp(dot(L, V), -1.0, 1.0), alpha = acos(cosA);
  float lam = max(mu0, 0.0), ls = mu0 > 0.0 ? 2.0 * mu0 / (mu0 + mu + 1e-3) : 0.0;
  float wls = mat >= 2 ? 0.6 : 0.3, dif = mix(lam, ls * 0.62, wls);
  float B = 1.0 + M.z * exp(-tan(min(alpha, 1.5) * 0.5) / 0.06); // (the opposition surge)
  // the world's shadow: a cylinder along the star's light behind the world
  vec3 pk = vRel * 0.001 - uPlanet.xyz;
  float along = dot(pk, L), sh = 0.0;
  if (uPlanet.w > 0.0 && along < 0.0) {
    float d = length(pk - L * along), w = max(1e-3, -uSun.w * along);
    sh = 1.0 - smoothstep(uPlanet.w - w, uPlanet.w + w, d);
  }
  // the light filtering down through the layer: the path from the lit face to the rock, through its optical depth
  float Lz = dot(L, uRingAx), deep = clamp(0.5 - 0.5 * vK.z * sign(Lz), 0.0, 1.0);
  float thru = exp(-uRing.y * deep / max(abs(Lz), 0.08));
  float sun = uSun.x * (1.0 - sh) * thru;
  vec3 col = alb * dif * B * sun;
  // highlights: ice glassy, iron its own color
  vec3 H = normalize(L + V);
  float nh = max(dot(n, H), 0.0), fres = 0.04 + 0.96 * pow(1.0 - mu, 5.0);
  vec3 specC = M.w > 0.5 ? alb * 1.3 : vec3(255.0);
  col += specC * M.x * (M.w > 0.5 ? pow(nh, 18.0) : pow(nh, 60.0) * (0.25 + fres)) * sun * step(0.0, mu0);
  // ice's sparkle: frost crystals, one a pixel's footprint (or a little more), each its own facet: a glint where it mirrors the star to the eye
  float spk = M.y * (0.4 + 0.6 * frost + 0.4 * vA.a);
  if (spk > 0.0 && mu0 > 0.0) {
    float cs = max(foot * 1.6, rad * 0.004);
    vec3 cid = floor(vLoc / cs);
    vec3 nc = normalize(n + (h33(cid) - 0.5) * 0.9);
    float gl = pow(max(dot(reflect(-L, nc), V), 0.0), 220.0) * step(0.82, h31(cid + 3.1));
    col += vec3(255.0, 252.0, 245.0) * gl * spk * 1.6 * sun;
  }
  // the world's light on the side toward it, and the starlight floor
  if (uShine.w > 0.0) { vec3 Pd = normalize(-pk); col += alb / 255.0 * uShine.rgb * uShine.w * 0.22 * max(dot(n, Pd), 0.0); }
  col += alb * uSun.y;
  // the layer's own light: inside a ring the rocks light one another (the light the layer scatters comes from every side), as much as the layer is thick with them here
  col += alb / 255.0 * uHaze.rgb * uSun.x * 0.45 * (1.0 - exp(-uRing.y * 1.5));
  // the haze between the rocks: the layer's optical depth along the eye's path through it, toward the ring's lit color (brighter looking at the star)
  float H2 = uRing.x * 0.5, len = length(vRel) * 0.001, hf = uRing.z + dot(vRel * 0.001, uRingAx);
  float path = slabPath(uRing.z, hf, H2, len);
  if (path > 0.0 && uRing.y > 0.0) {
    float fog = 1.0 - exp(-uRing.y * uRing.w * path / max(uRing.x, 1e-3));
    float gg = 0.6, a2 = 1.0 + gg * gg, hg = pow(a2 / (a2 - 2.0 * gg * dot(-V, L)), 1.5);
    vec3 hc = uHaze.rgb * (1.0 + uHaze.a * max(0.0, hg - 1.0) * 0.5) * uSun.x;
    col = mix(col, hc, clamp(fog, 0.0, 0.92));
  }
  col = floor(clamp(col, 0.0, 255.0));
  oC = vec4(col / 255.0, 1.0);
  oZ = zEncode(iz);
  gl_FragDepth = iz / (1.0 + iz);
}`;
export { fl };
