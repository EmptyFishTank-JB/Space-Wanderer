// The rock pool's programs (unified terrain stage 3, GLSL ES 3.00; gpu-rock-pool.js says what is sent). POOL_VS: a triangle three vertices from the vertex's index alone, a LOD's lattice on the
// cube's faces (rock-pool.js lodTri, latticeDir: the same sums, the same tangent warp as cubesphere.js faceDir), the radii from the table, the instance's size, turn, lift and frame: the very
// triangles scatter.js rockRadius feels. POOL_FS: the surface's own detail, none of it in the silhouette: Voronoi cuts (each its own tone and a small turn of the normal), cracks, grain, and each
// world's look (regolith dust, basalt vesicles, ice's glassy blue and frost, bedded strata, a Mars's rust); the light as the processor's rocks have it (lighting.js sunSoft, the starlight floor,
// the terrain's long shadows), per pixel; a LOD crossfade's screen door. Depth is the frame's (1/z in meters).
import { HEAD, PROJECT, INSTANCE_SHADOW } from './gpu-ground-glsl.js';
import { POOL_HEAD } from './gpu-rock-pool.js';

export const POOL_VS = `${HEAD}${PROJECT}${INSTANCE_SHADOW}
uniform highp sampler2D uPoolShapes; // RGBA32F: a row a shape (every LOD's radii, a header)
uniform highp sampler2D uPoolInst;   // RGBA32F: POOL_INST texels a row, a row an instance
uniform ivec3 uRun;                  // (x: the LOD's cells along a face's edge, y: where its radii start, z: the run's first row)
flat out vec3 vN;
flat out vec3 vC;
flat out vec4 vK;                    // (fade, look, seed, the dust's share)
flat out vec3 vUp;
flat out vec2 vSh;                   // (the share of the star's light the terrain's long shadows take here, and of the ambient a rock keeps in one)
out vec3 vLoc;                       // (the shape's own meters: the detail is laid on the rock, not the world)
out vec3 vRel;
const float QPI = 0.78539816339;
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
// a lattice vertex (k = f (N+1)^2 + j (N+1) + i) at its radius: the shape's unit-reach meters
vec3 corner(int row, int N, int off, int k) {
  int M = N + 1, f = k / (M * M), q = k - f * M * M, j = q / M, i = q - j * M, o = off + k;
  float r = texelFetch(uPoolShapes, ivec2(o >> 2, row), 0)[o & 3];
  return faceDirG(f, -1.0 + 2.0 * float(i) / float(N), -1.0 + 2.0 * float(j) / float(N)) * r;
}
void main() {
  int N = uRun.x, vid = gl_VertexID, t = vid / 3, cn = vid - t * 3, inst = uRun.z + gl_InstanceID;
  vec4 i0 = texelFetch(uPoolInst, ivec2(0, inst), 0), i1 = texelFetch(uPoolInst, ivec2(1, inst), 0), i2 = texelFetch(uPoolInst, ivec2(2, inst), 0);
  vec4 i3 = texelFetch(uPoolInst, ivec2(3, inst), 0), i4 = texelFetch(uPoolInst, ivec2(4, inst), 0), i5 = texelFetch(uPoolInst, ivec2(5, inst), 0);
  int row = int(i0.w + 0.5);
  // rock-pool.js lodTri: a face's cells in rows, each split a, b, c and a, c, d
  int per = 2 * N * N, f = t / per, rr = t - f * per, cell = rr / 2, ci = cell - (cell / N) * N, cj = cell / N, M = N + 1, a = f * M * M + cj * M + ci;
  int kb = (rr & 1) == 1 ? a + M + 1 : a + 1, kc = (rr & 1) == 1 ? a + M : a + M + 1;
  vec3 La = corner(row, N, uRun.y, a), Lb = corner(row, N, uRun.y, kb), Lc = corner(row, N, uRun.y, kc);
  float s = i1.w * i5.z, cy = cos(i2.w), sy = sin(i2.w), lift = i4.w * i5.z;
  vec3 east = i1.xyz, north = i2.xyz, up = i3.xyz, rel = i0.xyz;
  vec3 Q[3]; vec3 L3[3]; L3[0] = La; L3[1] = Lb; L3[2] = Lc;
  for (int k = 0; k < 3; k++) { vec3 p = L3[k]; vec3 q = vec3((p.x * cy - p.y * sy) * s, (p.x * sy + p.y * cy) * s, p.z * s + lift); Q[k] = rel + east * q.x + north * q.y + up * q.z; }
  vec3 n = cross(Q[1] - Q[0], Q[2] - Q[0]);
  n *= 1.0 / max(length(n), 1e-12);
  vec3 mid = rel + up * lift; // (the shape's middle: every lattice point is out from it, so the facet faces away from it)
  if (dot(n, (Q[0] + Q[1] + Q[2]) / 3.0 - mid) < 0.0) n = -n;
  if (dot(n, Q[0]) > 0.0) { gl_Position = GONE; vN = vec3(0.0); vC = vec3(0.0); vK = vec4(0.0); vUp = vec3(0.0); vSh = vec2(0.0); vLoc = vec3(0.0); vRel = vec3(0.0); return; }
  vN = n; vC = i4.xyz; vK = vec4(i3.w, i5.x, i5.y, i5.w); vUp = up;
  vSh = vec2(uShK.x > 0.5 ? 1.0 - instanceSun(rel) : 0.0, 1.0 - uShK.y);
  vLoc = L3[cn] * s + vec3(i5.y * 3.17, i5.y * 1.31, i5.y * 2.07);
  vRel = Q[cn];
  gl_Position = project(Q[cn]);
}`;

export const POOL_FS = `${HEAD}
uniform highp sampler2D uBaseZ;
${'/*Z_GLSL*/'}
flat in vec3 vN;
flat in vec3 vC;
flat in vec4 vK;
flat in vec3 vUp;
flat in vec2 vSh;
in vec3 vLoc;
in vec3 vRel;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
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
// Voronoi: x the nearest cell's distance, y the edge's (the second less the first), zw the nearest cell's id hash and a second
vec4 vor(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  float d1 = 9.0, d2 = 9.0; vec3 id = vec3(0.0);
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(x, y, z), o = h33(i + g), r = g + o - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = i + g; } else if (d < d2) d2 = d;
  }
  d1 = sqrt(d1); d2 = sqrt(d2);
  return vec4(d1, d2 - d1, h31(id), h31(id + 17.0));
}
in float vClipD;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  if (vClipD < 0.0) discard; // (under the water, in the water's reflected view: clip-plane.js)
  float iz = gl_FragCoord.w;
  if (iz <= zDecode(texelFetch(uBaseZ, P, 0))) discard;
  float fade = vK.x;
  if (fade != 0.0) { float b = bayer4(gl_FragCoord.xy); if (fade > 0.0 ? b >= fade : b < -fade) discard; }
  int look = int(vK.y + 0.5);
  // the pixel's footprint on the rock (m): a detail finer than about a pixel fades out, so nothing shimmers
  float foot = max(length(fwidth(vLoc)), 1e-4);
  float k1 = 1.0 - smoothstep(0.25, 0.6, foot / 0.45), k2 = 1.0 - smoothstep(0.25, 0.6, foot / 0.12), k3 = 1.0 - smoothstep(0.25, 0.6, foot / 0.035);
  vec3 n = vN, alb = vC;
  // Voronoi cuts: plates of the rock each a tone of their own, their faces turned a little (the light breaks on them), darker seams between
  vec4 c1 = vor(vLoc / 0.45);
  if (k1 > 0.0) {
    alb *= 1.0 + k1 * (0.16 * (c1.z - 0.5));
    vec3 tilt = (h33(vec3(c1.z, c1.w, c1.z + c1.w) * 91.7) - 0.5) * 0.36 * k1;
    n = normalize(n + tilt - vN * dot(tilt, vN));
    alb *= 1.0 - k1 * 0.22 * (1.0 - smoothstep(0.0, 0.06, c1.y));
  }
  // cracks: a finer Voronoi's edges, thin and dark (in ice, frost-filled and pale)
  float crack = 0.0;
  if (k2 > 0.0) { vec4 c2 = vor(vLoc / 0.16 + 7.3); crack = k2 * (1.0 - smoothstep(0.0, 0.035, c2.y)) * step(0.45, vn3(vLoc * 3.1)); }
  // grain: two octaves of noise, the finer only near
  float g = (vn3(vLoc / 0.11) - 0.5) * k2 * 0.18 + (vn3(vLoc / 0.03) - 0.5) * k3 * 0.14;
  alb *= 1.0 + g;
  float upk = dot(n, vUp), dust = vK.w;
  vec3 tone = vec3(1.0);
  if (look == 1) { dust += 0.35; alb *= 0.92 + 0.08 * vn3(vLoc / 0.6); }                                                         // regolith: worn and dusted
  else if (look == 2) {                                                                                                          // basalt: dark, vesicles
    alb *= vec3(0.82, 0.8, 0.84);
    if (k3 > 0.0) { vec4 v = vor(vLoc / 0.05 + 3.1); alb *= 1.0 - k3 * 0.55 * (1.0 - smoothstep(0.12, 0.3, v.x)) * step(0.55, v.z); }
  } else if (look == 3) { alb = mix(alb, vec3(186.0, 208.0, 232.0), 0.55); crack *= -0.8; dust *= 0.4; }                         // ice: pale blue, frost in the cracks
  else if (look == 4) { float z = dot(vLoc, vec3(0.0, 0.0, 1.0)) + 0.06 * vn3(vLoc / 0.3); alb *= 1.0 + 0.13 * k1 * sin(z * 25.1 + 3.0 * vn3(vLoc)); } // strata
  else if (look == 5) { alb = mix(alb, alb * vec3(1.18, 0.86, 0.66), 0.4 * vn3(vLoc / 0.5)); dust += 0.15; }                     // a Mars: rust, more dust
  alb *= 1.0 - 0.38 * crack;
  // dust settled on what faces up (the processor's rocks have it too)
  alb = mix(alb, uG[SH_LAND].xyz, clamp(upk - 0.35, 0.0, 1.0) * dust);
  float lam = dot(n, uG[SH_LB].xyz), sunL = lsSunSoft((lam * 1.2 - 0.09) / 1.05);
  vec3 c = alb * (0.18 + 0.95 * sunL + 0.1 * clamp(upk, 0.0, 1.0));
  c -= alb * vSh.x * (0.8 * sunL + 0.18 * vSh.y); // (as ROCK_VS: in the terrain's shadow the star's part goes, and some of the ambient)
  if (look == 3) { vec3 V = normalize(-vRel), R = reflect(-uG[SH_LB].xyz, n); c += vec3(70.0, 76.0, 84.0) * pow(max(dot(R, V), 0.0), 24.0) * sunL * (1.0 - vSh.x); } // (ice's glint)
  c = floor(clamp(c, 0.0, 255.0));
  oColor = vec4(c / 255.0, 1.0);
  oDepth = zEncode(iz);
  gl_FragDepth = iz / (1.0 + iz);
}`;
export const POOL_HEAD_TEXEL = POOL_HEAD;
