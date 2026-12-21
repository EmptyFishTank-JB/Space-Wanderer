// Blender's procedural noise, ported (intern/cycles/kernel/svm/noise.h, gpu_shader_common_hash.glsl, node_voronoi/wave): the same hashes, the same gradients, so a material's nodes give Blender's values.
uint bl_rot(uint x, uint k) { return (x << k) | (x >> (32u - k)); }
uint bl_hash3(uint kx, uint ky, uint kz) {
  uint a, b, c;
  a = b = c = 0xdeadbeefu + (3u << 2u) + 13u;
  c += kz; b += ky; a += kx;
  c ^= b; c -= bl_rot(b, 14u);
  a ^= c; a -= bl_rot(c, 11u);
  b ^= a; b -= bl_rot(a, 25u);
  c ^= b; c -= bl_rot(b, 16u);
  a ^= c; a -= bl_rot(c, 4u);
  b ^= a; b -= bl_rot(a, 14u);
  c ^= b; c -= bl_rot(b, 24u);
  return c;
}
uint bl_hashi(int x, int y, int z) { return bl_hash3(uint(x), uint(y), uint(z)); }
// Voronoi's cell points: Blender's hash_int3_to_vec3 (PCG on the integer cell)
vec3 bl_cell(ivec3 k) {
  ivec3 v = k * 1664525 + 1013904223;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v = v ^ (v >> 16);
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3(v & 0x7fffffff) * (1.0 / float(0x7fffffff));
}
float bl_fade(float t) { return t * t * t * (t * (t * 6.0 - 15.0) + 10.0); }
float bl_grad(uint h, float x, float y, float z) {
  uint hh = h & 15u;
  float u = hh < 8u ? x : y;
  float vt = (hh == 12u || hh == 14u) ? x : z;
  float v = hh < 4u ? y : vt;
  return (((hh & 1u) != 0u) ? -u : u) + (((hh & 2u) != 0u) ? -v : v);
}
float bl_perlin(vec3 p) {
  vec3 fl = floor(p); vec3 f = p - fl; ivec3 i = ivec3(fl);
  float u = bl_fade(f.x), v = bl_fade(f.y), w = bl_fade(f.z);
  float x1 = mix(mix(bl_grad(bl_hashi(i.x, i.y, i.z), f.x, f.y, f.z), bl_grad(bl_hashi(i.x + 1, i.y, i.z), f.x - 1.0, f.y, f.z), u),
                 mix(bl_grad(bl_hashi(i.x, i.y + 1, i.z), f.x, f.y - 1.0, f.z), bl_grad(bl_hashi(i.x + 1, i.y + 1, i.z), f.x - 1.0, f.y - 1.0, f.z), u), v);
  float x2 = mix(mix(bl_grad(bl_hashi(i.x, i.y, i.z + 1), f.x, f.y, f.z - 1.0), bl_grad(bl_hashi(i.x + 1, i.y, i.z + 1), f.x - 1.0, f.y, f.z - 1.0), u),
                 mix(bl_grad(bl_hashi(i.x, i.y + 1, i.z + 1), f.x, f.y - 1.0, f.z - 1.0), bl_grad(bl_hashi(i.x + 1, i.y + 1, i.z + 1), f.x - 1.0, f.y - 1.0, f.z - 1.0), u), v);
  return mix(x1, x2, w);
}
float bl_snoise(vec3 p) { return 0.9820 * bl_perlin(p); }
float bl_fbm(vec3 p, float detail, float rough, float lac, bool nrm) {
  float fscale = 1.0, amp = 1.0, maxamp = 0.0, sum = 0.0;
  for (int i = 0; i <= int(detail); i++) { float t = bl_snoise(fscale * p); sum += t * amp; maxamp += amp; amp *= rough; fscale *= lac; }
  float rmd = detail - floor(detail);
  if (rmd != 0.0) {
    float t = bl_snoise(fscale * p), sum2 = sum + t * amp;
    return nrm ? mix(0.5 * sum / maxamp + 0.5, 0.5 * sum2 / (maxamp + amp) + 0.5, rmd) : mix(sum, sum2, rmd);
  }
  return nrm ? 0.5 * sum / maxamp + 0.5 : sum;
}
float bl_multi(vec3 p, float detail, float rough, float lac) {
  float value = 1.0, pwr = 1.0;
  for (int i = 0; i < int(detail); i++) { value *= pwr * bl_snoise(p) + 1.0; pwr *= rough; p *= lac; }
  float rmd = detail - floor(detail);
  if (rmd != 0.0) value *= rmd * pwr * bl_snoise(p) + 1.0;
  return value;
}
float bl_ridged(vec3 p, float detail, float rough, float lac, float offs, float gain) {
  float pwr = rough, signal = offs - abs(bl_snoise(p));
  signal *= signal;
  float value = signal, weight = 1.0;
  for (int i = 1; i < int(detail); i++) {
    p *= lac; weight = clamp(signal * gain, 0.0, 1.0);
    signal = offs - abs(bl_snoise(p)); signal *= signal; signal *= weight;
    value += signal * pwr; pwr *= rough;
  }
  return value;
}
float bl_hetero(vec3 p, float detail, float rough, float lac, float offs) {
  float value = offs + bl_snoise(p), pwr = rough;
  p *= lac;
  for (int i = 1; i < int(detail); i++) { value += (bl_snoise(p) + offs) * pwr * value; pwr *= rough; p *= lac; }
  float rmd = detail - floor(detail);
  if (rmd != 0.0) value += rmd * ((bl_snoise(p) + offs) * pwr * value);
  return value;
}
// Voronoi 3D, Euclidean: x = F1 or F2 distance (or the distance to the edge), yzw = that cell's color
vec4 bl_voronoi(vec3 co, float randomness, int feat) {
  vec3 cpf = floor(co), lp = co - cpf;
  ivec3 cp = ivec3(cpf);
  const float FMAX = 3.40282347e+38;
  if (feat == 2) {
    vec3 toClosest = vec3(0.0); float md = FMAX;
    for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec3 tp = vec3(float(i), float(j), float(k)) + bl_cell(cp + ivec3(i, j, k)) * randomness - lp;
      float d = dot(tp, tp);
      if (d < md) { md = d; toClosest = tp; }
    }
    md = FMAX;
    for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec3 tp = vec3(float(i), float(j), float(k)) + bl_cell(cp + ivec3(i, j, k)) * randomness - lp;
      vec3 perp = tp - toClosest;
      if (dot(perp, perp) > 0.0001) md = min(md, dot((toClosest + tp) / 2.0, normalize(perp)));
    }
    return vec4(md, 0.0, 0.0, 0.0);
  }
  float d1 = FMAX, d2 = FMAX; ivec3 o1 = ivec3(0), o2 = ivec3(0);
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec3 off = ivec3(i, j, k);
    float d = distance(vec3(off) + bl_cell(cp + off) * randomness, lp);
    if (d < d1) { d2 = d1; d1 = d; o2 = o1; o1 = off; } else if (d < d2) { d2 = d; o2 = off; }
  }
  return feat == 1 ? vec4(d2, bl_cell(cp + o2)) : vec4(d1, bl_cell(cp + o1));
}
float bl_wave(vec3 p, float scale, float distortion, float detail, float dscale, float drough, float phase, int type, int dir, int prof) {
  p = (p + 0.000001) * 0.999999;
  float n;
  if (type == 0) n = dir == 0 ? p.x * 20.0 : dir == 1 ? p.y * 20.0 : dir == 2 ? p.z * 20.0 : (p.x + p.y + p.z) * 10.0;
  else n = dir == 0 ? length(vec3(0.0, p.y, p.z)) * 20.0 : dir == 1 ? length(vec3(p.x, 0.0, p.z)) * 20.0 : dir == 2 ? length(vec3(p.x, p.y, 0.0)) * 20.0 : length(p) * 20.0;
  n += phase;
  if (distortion != 0.0) n += distortion * (bl_fbm(p * dscale, detail, drough, 2.0, true) * 2.0 - 1.0);
  if (prof == 0) return 0.5 + 0.5 * sin(n - 1.57079632679);
  n /= 6.28318530718;
  if (prof == 1) return n - floor(n);
  return abs(n - floor(n + 0.5)) * 2.0;
}
float bl_bw(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 bl_overlay(vec3 a, vec3 b, float f) { vec3 r = mix(2.0 * a * b, 1.0 - 2.0 * (1.0 - a) * (1.0 - b), step(vec3(0.5), a)); return mix(a, r, f); }
mat3 bl_euler(vec3 e) {
  float cx = cos(e.x), sx = sin(e.x), cy = cos(e.y), sy = sin(e.y), cz = cos(e.z), sz = sin(e.z);
  mat3 rx = mat3(1.0, 0.0, 0.0, 0.0, cx, sx, 0.0, -sx, cx), ry = mat3(cy, 0.0, -sy, 0.0, 1.0, 0.0, sy, 0.0, cy), rz = mat3(cz, sz, 0.0, -sz, cz, 0.0, 0.0, 0.0, 1.0);
  return rz * ry * rx;
}
float bl_ovl(float a, float b, float f) { return a < 0.5 ? a * (1.0 - f + 2.0 * f * b) : 1.0 - (1.0 - f + 2.0 * f * (1.0 - b)) * (1.0 - a); }
float bl_pow(float a, float b) { return a >= 0.0 ? pow(a, b) : (b == floor(b) ? (mod(b, 2.0) == 0.0 ? pow(-a, b) : -pow(-a, b)) : 0.0); }
float bl_mod(float a, float b) { return b == 0.0 ? 0.0 : a - b * trunc(a / b); }
