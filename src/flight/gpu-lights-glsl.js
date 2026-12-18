// The city lights' shaders (GLSL ES 3.00): ONE pass over the picture that adds a settled world's lights to whatever the frame holds there, and the haze over its cities; and the smoke's puffs.
//
// THE LIGHTS' PASS reads the frame's color and depth and works out WHERE each pixel's surface is on the world from its depth alone (the eye plus the pixel's ray times 1/iz, in the world's own radius and its own turned axes):
// so the one pass lights the worlds' ball from orbit, the ground's terrain and the ocean's water the same, with no knowledge of which pass drew them, and a ship in front of the world (far above its surface) is left alone.
// Each site (src/city/lights.js: a point on the ball, a reach, a power, a road to the next bigger site) is a glow, bright in the middle and dimmer in its housing, its road a thin line; both a few pixels wide at least
// (a footprint's worth: energy kept, so a far town is a dim dot and not nothing). The light is the window's rule over the terminator (the same dusk ramp as gpu-city-draw.js's windows), warm like the city's palette, and
// near the ground (under about 100 m a pixel) it breaks up into lit cells, so a town you come down on is lit windows and not a smear. A generated city's own geometry draws near it (its blob fades in beyond 12 km, as the
// geometry's windows fade out, cross-faded by 20 km). The HAZE is a dome over the biggest cities, a gaussian in its lateral reach and exponential in height, its optical depth marched along each pixel's ray up to the surface it
// meets (or out of the dome): brownish scatter of the star by day, the city's own glow by night; inside the city the same dome thickens the distance.

export const LIGHTS_MAX = 160;
export const LIGHTS_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;
export const LIGHTS_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
const int MAXS = ${LIGHTS_MAX};
layout(std140) uniform Sites { vec4 uS[MAXS * 4]; vec4 uZ[8]; };
uniform sampler2D uBase;
uniform sampler2D uBaseZ;
/*Z_GLSL*/
uniform vec4 uView;   // width, height, focal, the sites' count
uniform vec4 uEye;    // the eye in the world's body-fixed frame, in its radius; the radius (m)
uniform vec3 uAF, uAR, uAU; // the camera's axes in that frame (forward, right, up)
uniform vec4 uSun;    // the star's direction in that frame; w the haze domes' count
uniform vec3 uWarm, uCool;
uniform vec4 uOpt;    // gain, 1 for a world with air
layout(location = 0) out vec4 oC;
layout(location = 1) out vec4 oZ;
float hash3(ivec3 c) {
  uint h = uint(c.x) * 374761393u + uint(c.y) * 668265263u + uint(c.z) * 2147483647u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return float(h ^ (h >> 16u)) / 4294967296.0;
}
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec4 base = texelFetch(uBase, P, 0);
  vec3 col = base.rgb;
  float alpha = base.a;
  float dep = zDecode(texelFetch(uBaseZ, P, 0));
  float dx = (float(P.x) + 0.5 - uView.x * 0.5) / uView.z, dy = -(float(P.y) + 0.5 - uView.y * 0.5) / uView.z;
  vec3 dd = uAF + uAR * dx + uAU * dy;
  float dl = length(dd), Rm = uEye.w;
  vec3 rd = dd / dl;
  float z = dep > 0.0 ? 1.0 / dep : 1e9;
  float sray = z * dl;
  // ── the lights on the surface ──
  if (dep > 0.0) {
    vec3 p = uEye.xyz + dd * (z / Rm);
    float rr = length(p), alt = (rr - 1.0) * Rm;
    if (alt > -4000.0 && alt < 16000.0) {
      vec3 n = p / rr;
      float sinEl = dot(n, uSun.xyz);
      float dusk = clamp((0.10 - sinEl) / 0.22, 0.0, 1.0), late = clamp((0.20 - sinEl) / 0.22, 0.0, 1.0);
      float share = 0.75 * dusk + 0.25 * late; // (the windows' own rule, over the terminator)
      if (share > 0.0) {
        float mu = max(dot(n, -rd), 0.04);
        float fp = z / uView.z / Rm / max(mu, 0.2), fpm = fp * Rm;
        float gF = smoothstep(12000.0, 20000.0, z);
        float I = 0.0;
        for (int i = 0; i < MAXS; i++) {
          if (i >= int(uView.w)) break;
          vec4 D = uS[i * 4 + 3];
          vec3 cm = cross(n, D.xyz);
          float mg = D.w + 3.0 * uS[i * 4].w + 8.0 * fp; // (the site and its highway inside a cap; the rest of the world skips it)
          if (dot(n, D.xyz) < 0.0 || dot(cm, cm) > mg * mg) continue;
          vec4 A = uS[i * 4], B = uS[i * 4 + 1], C = uS[i * 4 + 2];
          float rE = max(A.w, 2.3 * fp), rE2 = rE * rE, gain = mix(1.0, gF * mix(0.4, 1.0, smoothstep(25000.0, 250000.0, z)), B.y); // (a generated city's blob: at 20 km it carries what its windows did, and gains toward the orbit's exposure)
          vec3 cr = cross(n, A.xyz);
          float d2 = dot(cr, cr);
          if (d2 < 9.0 * rE2 && gain > 0.0) I += B.x * gain * (0.55 * exp(-d2 / (0.1225 * rE2)) + 0.45 * exp(-d2 / rE2)) * pow(A.w / rE, 0.4) * 2.0;
          if (C.w > 0.0) { // its highway: the chord to the bigger site, a line a pixel wide at least
            vec3 ab = C.xyz - A.xyz;
            float t = clamp(dot(n - A.xyz, ab) / dot(ab, ab), 0.0, 1.0);
            vec3 q = n - (A.xyz + ab * t);
            float wE = max(C.w, 0.8 * fp), r2 = dot(q, q);
            if (r2 < 9.0 * wE * wE) I += 0.34 * B.w * exp(-r2 / (wE * wE)) * pow(C.w / wE, 0.3) * (0.8 + 0.2 * smoothstep(0.0, 0.1, t) * smoothstep(1.0, 0.9, t));
          }
        }
        // near the ground the glow is lit cells (30 m), as many as its brightness says
        float nearK = 1.0 - smoothstep(25.0, 100.0, fpm);
        if (nearK > 0.0 && I > 0.0) {
          float h = hash3(ivec3(floor(n * (Rm / 30.0))));
          I = mix(I, step(h, clamp(I * 1.2, 0.0, 1.0)) * 0.9, nearK);
        }
        vec3 lc = mix(uWarm, uCool, smoothstep(0.6, 1.5, I)) * I * share * pow(mu, 0.5) * uOpt.x;
        col += lc;
        alpha = 1.0;
      }
    }
  }
  // ── the haze over the big cities ──
  for (int k = 0; k < 4; k++) {
    if (k >= int(uSun.w)) break;
    vec4 Z0 = uZ[k * 2], Z1 = uZ[k * 2 + 1]; // [dir, lateral reach (rad)] [vertical optical depth, power, scale height (m), the ground's height over the sphere (m)]
    float Lc = Z0.w * Rm, H = Z1.z;
    vec3 e = (uEye.xyz - Z0.xyz) * Rm;
    float Rb = max(2.6 * Lc, 5.0 * H);
    float b = dot(e, rd), c = dot(e, e) - Rb * Rb, disc = b * b - c;
    if (disc <= 0.0) continue;
    float sq = sqrt(disc), s0 = max(0.0, -b - sq), s1 = -b + sq;
    if (s1 <= 0.0) continue;
    s1 = min(s1, sray);
    if (s1 <= s0) continue;
    float ds = (s1 - s0) / 12.0, tau = 0.0, sigma = Z1.x / H;
    for (int j = 0; j < 12; j++) {
      vec3 pm = e + rd * (s0 + (float(j) + 0.5) * ds); // (from the dome's foot, in m)
      vec3 up = Z0.xyz;
      float hgt = dot(pm, up) + dot(pm - up * dot(pm, up), pm - up * dot(pm, up)) / (2.0 * Rm) - Z1.w;
      vec3 lat = pm - up * dot(pm, up);
      tau += sigma * exp(-max(hgt, 0.0) / H) * exp(-dot(lat, lat) / (Lc * Lc)) * ds;
    }
    float T = exp(-tau);
    float lamH = clamp(dot(Z0.xyz, uSun.xyz) * 2.5 + 0.3, 0.0, 1.0);
    vec3 insc = vec3(0.60, 0.47, 0.33) * (0.12 + 0.88 * lamH) * 0.85 + uWarm * Z1.y * 0.4 * (1.0 - lamH) * uOpt.x;
    col = col * T + insc * (1.0 - T);
    alpha = 1.0;
  }
  oC = vec4(clamp(col, 0.0, 1.0), alpha);
  oZ = zEncode(dep);
}`;

// ─────────────── the smoke ───────────────
export const SMOKE_N = 12;
export const SMOKE_LIFE = 44;
export const SMOKE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 iA;      // a stack's top: x, y, z (the port's frame, m), a seed
uniform vec4 uView;                   // picture width, height, focal length, near
uniform vec3 uOrg, uF, uR, uN;        // the port's origin and axes in the camera's frame
uniform vec4 uWind;                   // the wind (m/s, north, east), the clock (s), the world's radius (m)
flat out float vA; flat out float vSeed; flat out float vAge; flat out vec3 vC;
out vec2 vQ;
void main() {
  int k = gl_InstanceID % ${SMOKE_N};
  float seed = iA.w, T = ${SMOKE_LIFE}.0;
  float age = fract(uWind.z / T + float(k) / ${SMOKE_N}.0 + seed * 0.37);
  float s = age * T;
  vec2 xy = iA.xy + uWind.xy * s * (0.75 + 0.25 * seed) + vec2(sin(s * 0.31 + seed * 40.0), cos(s * 0.27 + seed * 31.0)) * (1.0 + 5.0 * age);
  float zUp = iA.z + 2.0 + 120.0 * pow(age, 0.6); // (it climbs quickly at first, then goes level, bending to the wind)
  vec3 P = vec3(xy, zUp - dot(xy, xy) / (2.0 * uWind.w));
  float r = 3.0 + 40.0 * pow(age, 0.65);
  vec3 v = uOrg + P.x * uF + P.y * uR + P.z * uN;
  float rmin = 1.3 * max(v.z, 1.0) / uView.z, rad = max(r, rmin);
  vec2 q = vec2(float(gl_VertexID & 1) * 2.0 - 1.0, float((gl_VertexID >> 1) & 1) * 2.0 - 1.0);
  vQ = q; vSeed = seed + float(k) * 0.173; vAge = age;
  float fadeIn = smoothstep(0.0, 0.05, age), fadeOut = pow(1.0 - age, 1.5);
  vA = 0.62 * fadeIn * fadeOut * pow(r / rad, 1.5);
  v.xy += q * rad;
  gl_Position = vec4(v.x * 2.0 * uView.z / uView.x, -v.y * 2.0 * uView.z / uView.y, v.z - 2.0 * uView.w, v.z);
  vC = vec3(0.0);
}`;
export const SMOKE_FS = `#version 300 es
precision highp float;
precision highp sampler2D;
flat in float vA; flat in float vSeed; flat in float vAge; flat in vec3 vC;
in vec2 vQ;
uniform sampler2D uBaseZ;
uniform vec3 uSunDir;      // the star in the camera's frame (right, up, ahead)
uniform vec4 uSunK;        // daylight 0..1, the city's glow (night), 0, 0
uniform vec3 uGlow;
/*Z_GLSL*/
layout(location = 0) out vec4 oC;
float h2(vec2 p) { uvec2 u = uvec2(ivec2(floor(p)) + 4096); uint x = u.x * 747796405u + u.y * 2891336453u; x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u; x = (x >> 22u) ^ x; return float(x & 0xffffffu) / 16777216.0; }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
float dens(vec2 q) {
  float r2 = dot(q, q);
  if (r2 >= 1.0) return 0.0;
  float n = 0.55 * vn(q * 2.6 + vSeed * 31.0) + 0.3 * vn(q * 5.3 - vSeed * 17.0) + 0.15 * vn(q * 11.0);
  return clamp((1.0 - r2) * (0.45 + 0.9 * n) , 0.0, 1.0);
}
void main() {
  float iz = gl_FragCoord.w;
  if (iz <= zDecode(texelFetch(uBaseZ, ivec2(gl_FragCoord.xy), 0))) discard;
  float d = dens(vQ);
  if (d <= 0.0) discard;
  // lit by the star: the side toward it brighter (the density a little way toward the star is how much of it the puff shades itself with), a rim where the star is behind it
  vec2 toSun = normalize(uSunDir.xy + 1e-4);
  float dS = dens(vQ + toSun * 0.35), shade = clamp(1.0 - 0.9 * max(0.0, dS - d + 0.15), 0.0, 1.0);
  float fwd = max(0.0, uSunDir.z), rim = fwd * fwd * (1.0 - d);
  float day = uSunK.x;
  vec3 sunC = vec3(1.0, 0.93, 0.8), skyC = vec3(0.30, 0.34, 0.42);
  vec3 smokeC = vec3(0.34, 0.31, 0.29); // (the smoke's own gray-brown, a warm dirty color)
  vec3 col = smokeC * (skyC * 0.9 * (0.4 + 0.6 * day) + sunC * (0.9 * shade + 0.7 * rim) * day) + vec3(0.02, 0.025, 0.04);
  col += uGlow * uSunK.y * (1.0 - day) * (0.5 + 0.5 * (1.0 - vAge)); // (at night: the city's glow underneath it, amber, strongest near the stacks)
  float a = clamp(vA * d * 1.4, 0.0, 0.85);
  oC = vec4(col * a, a);
}`;
