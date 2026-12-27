// The crater decals in the terrain's fragment shader (unified terrain stage 3; crater-decals.js picks and packs them): each pixel looks through the frame's list, and a crater whose marks reach
// it shades the color and the normal (no height: the mesh keeps its own): the rim (bright fresh rock when young, a darker worn lip when old), the inner wall's fresh exposures, the floor (impact
// melt on a young complex crater, dark and smooth; pale ponded dust in an old bowl), the ejecta blanket with streaks, a dark halo of dust round middle-aged craters, and the rays of a young one
// (as many and as turned as its seed says). Where the crater is too small for the mesh (a few pixels' spacing) its bowl and rim go on the normal. GLSL for gpu-terrain-glsl.js TERRAIN_FS.
import { MAX_DECALS } from './crater-decals.js';

export const DECAL_LIB = `
#define MAX_DECALS ${MAX_DECALS}
uniform highp sampler2D uDecal; // RGBA32F: DECAL_TEXELS texels a crater (crater-decals.js packDecals)
uniform int uDecalN;            // (how many this frame: 0 none, or ?craterdecals=0)
uniform float uDecalK;          // (how strongly: the world's air fades them)
float dHash(float x) { return fract(sin(x * 127.1 + 311.7) * 43758.5453); }
// value noise round the crater (K cells to a turn), wrapping: the rays' and streaks' angles
float dAz(float az, float K, float seed) {
  float x = (az / 6.28318530718 + 0.5) * K, i = floor(x), f = x - i, j = mod(i + 1.0, K);
  float u = f * f * (3.0 - 2.0 * f);
  return mix(dHash(mod(i, K) + seed * 13.0), dHash(j + seed * 13.0), u);
}
struct DecalOut { vec3 c; vec3 n; };
DecalOut craterDecals(vec3 c, vec3 n, vec3 pw, float foot, float n16, float n64) {
  float b = 0.0;
  vec3 g = vec3(0.0);
  for (int i = 0; i < MAX_DECALS; i++) {
    if (i >= uDecalN) break;
    vec4 t0 = texelFetch(uDecal, ivec2(0, i), 0);
    float R = t0.w;
    if (R < foot * 0.5) continue; // (under a pixel: nothing it could show)
    vec4 t4 = texelFetch(uDecal, ivec2(4, i), 0), t3 = texelFetch(uDecal, ivec2(3, i), 0), t1 = texelFetch(uDecal, ivec2(1, i), 0);
    vec3 cn = t1.xyz, p = pw - t0.xyz, h = p - cn * dot(p, cn);
    float rays = t4.x, xray = t4.y, xe = max(t3.w, 1.6), reach = R * max(xe, rays > 0.0 ? xray : 0.0);
    float rr2 = dot(h, h);
    if (rr2 > reach * reach) continue;
    vec4 t2 = texelFetch(uDecal, ivec2(2, i), 0);
    float r = sqrt(rr2) / R, age = clamp(t1.w, 0.0, 1.0), fresh = 1.0 - age, seed = t2.w, d = t3.x, hr = t3.y, xf = t3.z;
    vec3 e1 = t2.xyz, e2 = cross(cn, e1);
    float az = atan(dot(h, e2), dot(h, e1));
    float sm = smoothstep(0.5, 2.0, R / foot); // (a crater a pixel or two across: only a faint mark)
    // the rim: fresh rock thrown up bright when young, a worn darker lip when old
    float rim = exp(-pow((r - 1.0) / 0.085, 2.0));
    float db = rim * (0.34 * fresh * fresh - 0.12 * age * (0.6 + 0.4 * n64));
    // the inner wall's fresh exposures, streaky down the slope
    float wall = smoothstep(0.3, 0.62, r) * (1.0 - smoothstep(0.9, 1.0, r));
    db += wall * fresh * 0.1 * (0.45 + 0.9 * dAz(az, 40.0 + mod(seed, 23.0), seed + 3.0)) * (0.7 + 0.6 * n16);
    // the floor: melt pooled dark and smooth on a young complex crater; pale ponded dust in an old bowl
    float fr = max(xf, 0.28), fl = 1.0 - smoothstep(fr - 0.07, fr + 0.04, r);
    db += fl * (xf > 0.05 ? -0.24 * fresh * (0.85 + 0.3 * n64) : 0.1 * age);
    if (r > 0.92) {
      // the ejecta blanket: bright and streaky when young, a dark halo of dust in middle age
      float ej = (1.0 - smoothstep(1.0, xe, r)) * smoothstep(0.92, 1.08, r), st = dAz(az, 28.0 + mod(seed, 31.0), seed);
      db += ej * (fresh * 0.17 * (0.6 + st * (0.8 - 0.3 * r / xe)) - 0.08 * age * fresh * 4.0 * (0.7 + 0.3 * st));
      // the rays: narrow streaks far past the blanket, as many and as turned as the seed says
      if (rays > 0.0 && r < xray) {
        float K = 9.0 + mod(seed, 13.0), q = dAz(az + 0.3 * sin(r * 0.7 + seed), K, seed + 7.0);
        float ray = pow(max(q * 1.25 - 0.25, 0.0), 4.0) * pow(1.0 - r / xray, 1.4) * smoothstep(1.0, 1.6, r);
        db += ray * rays * 0.32 * (0.75 + 0.5 * dAz(az, 140.0, seed + 11.0));
      }
    }
    b += db * sm;
    // the bowl and the rim on the normal where the mesh is too coarse for this crater (a simple bowl's parabola to the rim, then the rim falling off as the cube of the distance)
    float wN = 1.0 - smoothstep(3.0 * foot, 8.0 * foot, R);
    if (wN > 0.0 && r > 1e-3) {
      float dh = r < 1.0 ? 2.0 * d * r / R : -3.0 * hr * pow(r, -4.0) / R;
      g += wN * sm * dh * h / (r * R);
    }
  }
  DecalOut o;
  b *= uDecalK;
  b = b / (1.0 + 1.6 * abs(b)); // (many overlapping: a soft limit, so a field of young craters is not a mottle)
  o.c = c * (1.0 + b) + vec3(10.0, 11.0, 12.0) * max(b, 0.0);
  g *= uDecalK;
  vec3 gt = g - n * dot(g, n);
  o.n = normalize(n - gt);
  return o;
}`;
