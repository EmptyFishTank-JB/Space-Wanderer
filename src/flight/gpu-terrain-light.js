// TERRAIN VERSION 3'S LOOK (landforms stage 2), card only, per pixel; no height changes: the air between the eye and the ground in layers (so ridge stands behind ridge), snow and bare rock by altitude on a
// living world, gullies on every slope over about 10 degrees where there is air, and on airless worlds what gravity alone does to a steep face (terraces, talus streaks, slump lobes). The long shadows are
// gpu-terrain-shadow.js. GLSL for gpu-terrain-glsl.js TERRAIN_FS (it uses that shader's hsh(), lnoise(), hazeSky() and uG), and the few numbers a world sends.

/** A clear day's optical depth a meter at the datum for a world of atmosphere weight 0.8 (Earth's "thick"): haze (scale height 1.5 km) and the clean air's blue (8 km). */
export const HAZE_BETA = 3.6e-5, BLUE_BETA = 1.1e-5, HAZE_H = 1500, BLUE_H = 8000;

/**
 * uAir for a world: [haze beta, blue beta, haze scale height, blue scale height]. atmo: render.js atmoOf (0 airless); blue: whether its sky is blue (skyC's blue over its red).
 */
export function airOf(atmo, skyC) {
  if (!(atmo > 0)) return [0, 0, HAZE_H, BLUE_H];
  const k = atmo / 0.8, blue = !!skyC && skyC[2] > skyC[0];
  return [HAZE_BETA * k * (blue ? 1 : 0.7), BLUE_BETA * k * (blue ? 1 : 0.25), HAZE_H, BLUE_H];
}

/**
 * The share of light left after d meters between heights z0 and z1 (m over the sea), for the haze of airOf: the red, green and blue channels' (a JS twin of aerial3's transmittance for the tests).
 */
export function transmit3(air, d, z0, z1) {
  const tau = (beta, H) => {
    const a = Math.exp(-Math.max(z0, -500) / H), dz = z1 - z0;
    return Math.abs(dz) < 1 ? beta * d * a : (beta * d * H * (a - Math.exp(-Math.max(z1, -500) / H))) / dz;
  };
  const m = tau(air[0], air[2]), r = tau(air[1], air[3]);
  return [0.6, 1, 1.9].map((c) => Math.exp(-(m + r * c)));
}

export const LIGHT3_LIB = `
uniform vec4 uAir; // (airOf: haze beta, blue beta, and their scale heights)
uniform vec4 uFx; // x: shadows, y: the layered air, z: slope shading (1 gullies, 2 airless), w: the share of the lost sunlight the sky gives back in a shadow
uniform float uModeK; // (the relief over the ball: its strength)
uniform vec3 uAXd, uE1d; // (the world's axis and a second direction, body-fixed: east and north)
uniform highp sampler2D uBaseC;

float tauExp(float beta, float H, float d, float z0, float z1) {
  float a = exp(-max(z0, -500.0) / H), dz = z1 - z0;
  if (abs(dz) < 1.0) return beta * d * a;
  return beta * d * H * (a - exp(-max(z1, -500.0) / H)) / dz;
}
// the air between the eye (zE m over the sea) and the point: rgb its color, a how much of the point it covers
vec4 aerial3(vec3 n, vec3 rel, vec3 L, float z, float zE) {
  float d = length(rel);
  float tm = tauExp(uAir.x, uAir.z, d, z, zE), tr = tauExp(uAir.y, uAir.w, d, z, zE);
  vec3 T = exp(-(vec3(tm) + tr * vec3(0.6, 1.0, 1.9)));
  vec3 hz = hazeSky(uG[SH_AER1].w > 0.0 ? uG[SH_AER1].xyz : uG[SH_HZC].xyz, uG[SH_AER0].y > 0.0 ? uG[SH_AER0].y : uG[SH_HZ].w * 0.6, n, rel, L);
  float blue = tr / max(tm + tr, 1e-6);
  vec3 col = hz * mix(vec3(1.0), vec3(0.8, 0.93, 1.12), blue);
  col = mix(col, vec3(dot(col, vec3(0.299, 0.587, 0.114))), 0.3); // (the picture's sky blue is strong: over dark far ground the air would read as ink)
  // (one covering share for the three channels, the color carrying their difference)
  float cover = 1.0 - (T.r + T.g + T.b) / 3.0;
  vec3 add = col * (1.0 - T);
  return vec4(add / max(cover, 1e-4), cover);
}

// snow and bare rock by height on a living world (the map is painted from the old, lower ground)
vec3 altitudeColor(vec3 base, float hm, float lat, float upness, float live, float n256, float n1k) {
  if (live < 0.5) return base;
  float c = cos(lat), line = 5200.0 * c * c - 300.0;
  float z = hm + (n1k - 0.5) * 700.0 + (n256 - 0.5) * 250.0;
  float rockK = smoothstep(line * 0.62 - 200.0, line * 0.62 + 500.0, z);
  base = mix(base, uG[SH_ROCK].xyz * (0.9 + 0.3 * n256), rockK * 0.55);
  float snow = smoothstep(line - 250.0, line + 350.0, z) * smoothstep(0.66, 0.82, upness);
  return mix(base, vec3(232.0, 238.0, 246.0), snow);
}

// one scale of downhill stripes on cells of 2^e m: x the wave (-1 a floor .. 1 a crest), yzw its derivative per cell across the slope. Continuous: each corner of the cell has its own phase, blended.
vec4 stripes(vec3 loc, vec3 K, int e, vec3 a, int salt) {
  float s = exp2(float(e));
  int mask = (1 << (22 - e)) - 1;
  vec3 q; ivec3 i0;
  if (e <= 10) { q = loc / s; vec3 fl = floor(q); i0 = ivec3(K + 0.5) * (1 << (10 - e)) + ivec3(fl); q -= fl; }
  else { q = (K * 1024.0 + loc) / s; vec3 fl = floor(q); i0 = ivec3(fl); q -= fl; }
  vec3 f = q * q * (3.0 - 2.0 * q);
  float v = 0.0, dv = 0.0;
  for (int k = 0; k < 8; k++) {
    ivec3 o = ivec3(k & 1, (k >> 1) & 1, (k >> 2) & 1);
    ivec3 c = (i0 + o) & mask;
    float ph = hsh(c + ivec3(salt, 0, 0)), jit = hsh(c.zxy + ivec3(0, salt, 3));
    float w = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y) * (o.z == 1 ? f.z : 1.0 - f.z);
    float th = 6.28318530718 * (dot(q - vec3(o), a) * (1.1 + 0.5 * jit) + ph);
    v += w * cos(th);
    dv -= w * sin(th) * 6.28318530718 * (1.1 + 0.5 * jit);
  }
  return vec4(v, a * dv);
}

struct Slopes { vec3 c; vec3 n; };
// The slope's own look: c the surface's color, nP the light's normal, nV the mesh's, sl the ranges' slope (east, north). air: gullies; else the airless faces.
Slopes slopeShade(vec3 c, vec3 nP, vec3 nV, vec2 sl, vec3 dd, vec3 loc, vec3 K, float hm, float foot, float n64, float n256, float n1k, bool air) {
  Slopes o = Slopes(c, nP);
  vec3 nm = normalize(nV);
  float up = max(dot(nm, dd), 0.25);
  vec3 grad = -(nm - dd * dot(nm, dd)) / up; // (uphill, m/m)
  float steep = length(grad);
  float k = smoothstep(air ? 0.17 : 0.24, air ? 0.34 : 0.45, steep);
  if (k <= 0.0) return o;
  // the way down: the ranges' own slope where it has one (the same at every level of detail), else the mesh's
  vec3 ax = cross(uAXd, dd), east = normalize(dot(ax, ax) > 1e-8 ? ax : cross(uE1d, dd)), north = cross(dd, east);
  vec3 dirG = mix(grad, east * sl.x + north * sl.y, smoothstep(0.08, 0.25, length(sl)));
  if (dot(dirG, dirG) < 1e-8) return o;
  vec3 g = normalize(dirG) * steep;
  vec3 bump = vec3(0.0);
  if (air) {
    float tone = 0.0, spur = 0.0, floorK = 0.0;
    for (int i = 0; i < 3; i++) {
      int e = 10 - 2 * i;
      float fade = smoothstep(2.0 * foot, 7.0 * foot, exp2(float(e)) * 0.75);
      if (fade <= 0.0) break;
      vec3 across = normalize(cross(dd, g + bump * 1.6)); // (each finer gully runs down the walls of the one above it: branches)
      vec4 w = stripes(loc, K, e, across, i + 1);
      float x = clamp(0.5 + 0.62 * w.x, 0.0, 1.0), h = sqrt(x + 0.05); // (narrow floors, round spurs)
      float amp = k * fade * (i == 0 ? 1.0 : i == 1 ? 0.8 : 0.6);
      bump += amp * 0.09 * (x > 0.0 && x < 1.0 ? 0.31 / h : 0.0) * w.yzw;
      floorK += amp * smoothstep(0.42, 0.05, x);
      spur += amp * smoothstep(0.62, 0.95, x);
    }
    floorK = min(floorK, 1.0); spur = min(spur, 1.0);
    o.c = mix(o.c, o.c * vec3(0.66, 0.66, 0.7), floorK * 0.75);
    o.c = mix(o.c, mix(o.c, uG[SH_ROCK].xyz, 0.45) * 1.1, spur * 0.45);
  } else {
    // terraces: benches and risers along the contours, broken by noise (a face that has slumped in steps)
    float fadeT = smoothstep(2.0 * foot, 7.0 * foot, 160.0 / max(steep, 0.2));
    if (fadeT > 0.0) {
      float t = fract((hm + (n256 - 0.5) * 90.0 + (n1k - 0.5) * 260.0) / 160.0);
      float bench = smoothstep(0.0, 0.14, t) * (1.0 - smoothstep(0.38, 0.52, t));
      float riser = smoothstep(0.55, 0.7, t) * (1.0 - smoothstep(0.88, 1.0, t));
      bump += g * (riser * 0.3 - bench * 0.5) * k * fadeT;
      o.c *= 1.0 + k * fadeT * (0.1 * riser - 0.07 * bench);
    }
    // talus: fans and streaks of loose rock down the slope, fresher (lighter) than what has lain; broad slump lobes under them
    for (int i = 0; i < 2; i++) {
      int e = i == 0 ? 10 : 7;
      float fade = smoothstep(2.0 * foot, 7.0 * foot, exp2(float(e)) * 0.75);
      if (fade <= 0.0) continue;
      vec4 w = stripes(loc, K, e, normalize(cross(dd, g)), i + 7);
      float amp = k * fade * (i == 0 ? 0.7 : 1.0);
      float fan = w.x * (0.6 + 0.8 * n64);
      o.c *= 1.0 + amp * 0.16 * fan;
      bump += amp * (i == 0 ? 0.02 : 0.012) * w.yzw;
    }
  }
  vec3 nb = o.n - (bump - dd * dot(bump, dd));
  o.n = normalize(nb);
  return o;
}
`;
