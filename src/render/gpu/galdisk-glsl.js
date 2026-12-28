// The galaxy map's picture of the whole Milky Way on the graphics card (stage 3 of the map's GPU port: the processor's galmacro.js
// renderMacro, which cast the z = 0 plane row by row into a picture sent up every frame, done by the card in the map's one frame).
// GLSL ES 3.00 as text so Node can read its shape. Two programs:
//
//   DISK    a triangle over the map's window (scissored to it). Each pixel's ray through the galaxy's disk is marched in
//           DISK_STEPS steps over its stretch inside the disk (a cylinder the galaxy's radius across, DISK_HALF_Z either side of
//           the plane): each step reads the baked top-down map (milkyway.js galaxyMap: R the old stars, G the arms, B the dust;
//           mipmapped, its level from the pixel's footprint and the step's length) and adds the light of the stars there, held
//           in a thin disk thickening into the bulge plus a thick disk (milkyway.js heightFalloff), less what the dust in front
//           has taken; the dust lies in a layer half as thick. Each step's share of the height profile is worked out exactly
//           (the integral of the exponential between the step's two heights), so a disk 550 ly thick reads the same face-on
//           whatever the steps' length, and a pixel's light moves smoothly as the camera turns (no bands, no shimmer). Seen
//           face-on it is the processor's picture (warm core and bar, blue-white arms, the dust darkening them); tilted, the disk
//           has thickness, and edge-on it is a thin bright band split by its dark dust lane, the bulge standing out of it.
//   POINTS  the processor's 24,000 proxy points (galmacro.js samplePoints: drawn from the same density, the disk's sparkle and its
//           thickness), a static buffer uploaded once, each projected by the vertex shader and laid as a pixel's square at its
//           exact place (its light half a pixel across, shared by the pixels it overlaps: crisp most of the time, no twinkle as the map
//           turns; galmacro.js SPLAT), added.
//
// Both add their light (the map's picture is laid under everything else, as the processor's 'lighter' picture is).

export const DISK_STEPS = 24;
/** The steps where the galaxy is only a faint backdrop (its strength under FAINT_ALPHA: close in, behind the stars, as the processor drew it at half its resolution). */
export const DISK_STEPS_FAINT = 8, FAINT_ALPHA = 0.35;
export const DISK_HALF_Z = 14000;

export const DISK_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const DISK_FS = `#version 300 es
precision highp float;
uniform sampler2D uMap;
uniform vec3 uC, uF, uR, uU; // the camera: eye, forward, right, up (ly)
uniform vec2 uCen; uniform float uFoc; // the screen's middle (UI units), the focal length
uniform vec2 uSize; uniform float uS; // the canvas (device pixels), device pixels to a UI unit
uniform float uGain; // the layer's strength (macroAlpha) times the exposure (dimmer close in, as the processor's)
uniform vec3 uCore; uniform float uMapSize, uTexel, uRadius, uLodMax;
uniform float uThin, uBulgeH, uBulgeR, uThickH, uThickK, uDust;
uniform int uSteps; // (DISK_STEPS, or DISK_STEPS_FAINT where the galaxy is a faint backdrop close in)
out vec4 o;
const vec3 WARM = vec3(1.0, 0.8, 0.56), BLUE = vec3(0.6, 0.74, 1.0);
// the integral over a step of exp(-|z| / h), the height going linearly from za to zb over a length dt
float slab(float za, float zb, float h, float dt) {
  float dz = zb - za;
  if (abs(dz) < 1e-3 * h) return exp(-abs(0.5 * (za + zb)) / h) * dt;
  float ga = sign(za) * h * (1.0 - exp(-abs(za) / h)), gb = sign(zb) * h * (1.0 - exp(-abs(zb) / h));
  return (gb - ga) / dz * dt;
}
void main() {
  vec2 ui = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y) / uS;
  vec3 d = uF + (ui.x - uCen.x) / uFoc * uR - (ui.y - uCen.y) / uFoc * uU; // (dot(d, uF) = 1: t is the depth)
  // the stretch of the ray inside the disk: the cylinder round the core, and the slab
  float t0 = 0.0, t1 = 1e9;
  vec2 rel = uC.xy - uCore.xy;
  float A = dot(d.xy, d.xy), B = dot(rel, d.xy), Cc = dot(rel, rel) - uRadius * uRadius, disc = B * B - A * Cc;
  if (A < 1e-12) { if (Cc > 0.0) discard; } else {
    if (disc <= 0.0) discard;
    float sq = sqrt(disc);
    t0 = max(t0, (-B - sq) / A); t1 = min(t1, (-B + sq) / A);
  }
  if (abs(d.z) < 1e-9) { if (abs(uC.z) > ${DISK_HALF_Z}.0) discard; } else {
    float ta = (-${DISK_HALF_Z}.0 - uC.z) / d.z, tb = (${DISK_HALF_Z}.0 - uC.z) / d.z;
    t0 = max(t0, min(ta, tb)); t1 = min(t1, max(ta, tb));
  }
  if (t1 <= t0) discard;
  float mu = abs(d.z) / length(d), dt = (t1 - t0) / float(uSteps), dl = dt * length(d), dxy = dt * length(d.xy); // (t is depth; dl the step's length in ly)
  vec3 L = vec3(0.0);
  float T = 1.0;
  for (int i = 0; i < ${DISK_STEPS}; i++) {
    if (i >= uSteps) break;
    float ta = t0 + dt * float(i), tb = ta + dt, tm = ta + 0.5 * dt;
    vec3 p = uC + d * tm;
    float za = uC.z + d.z * ta, zb = uC.z + d.z * tb;
    vec2 q = p.xy - uCore.xy;
    // the map's level: the pixel's footprint here (longer on a plane seen at a slant) or the step's length, whichever is the more
    float foot = max(tm / (uFoc * uS) / max(mu, 0.25), dxy * 0.5);
    vec3 m = textureLod(uMap, q / uMapSize + 0.5, clamp(log2(foot / uTexel), 0.0, uLodMax)).rgb;
    float bf = exp(-dot(q, q) / (uBulgeR * uBulgeR)), h = uThin + (uBulgeH - uThin) * bf;
    // the stars' light: the area brightness of the map (as the processor's: warm old stars, blue-white arms) spread over the height profile
    vec3 E = WARM * pow(m.r, 1.4) * 1.25 + BLUE * m.g * 0.62;
    float share = (slab(za, zb, h, dl) + uThickK * slab(za, zb, uThickH, dl)) / (2.0 * h + 2.0 * uThickK * uThickH);
    // the dust: its optical depth face-on uDust times the map's dust, in a layer half the stars' thickness
    float tau = uDust * m.b * slab(za, zb, 0.5 * h, dl) / h;
    float keep = exp(-tau), mixK = tau > 1e-4 ? (1.0 - keep) / tau : 1.0;
    L += T * E * share * mixK;
    T *= keep;
    if (T < 0.003) break;
  }
  // the processor's tone curve channel by channel (a bright core goes cream-white), mixed half and half with the same curve on the light's
  // brightness alone (its hue kept): edge-on, where the path through the disk is long, the band stays blue-white and the bulge warm instead of burning white
  float lum = max(dot(L, vec3(0.3, 0.5, 0.2)), 1e-6);
  vec3 c = mix(1.0 - exp(-L * 1.1), min(L * ((1.0 - exp(-lum * 1.1)) / lum), vec3(1.0)), 0.5) * uGain;
  o = vec4(c, 1.0);
}
`;

export const POINTS_VS = `#version 300 es
precision highp float;
in vec3 aPos; in vec3 aCol;
uniform vec3 uC, uF, uR, uU; uniform vec2 uCen; uniform float uFoc;
uniform vec2 uSize; uniform float uS; uniform float uGain;
flat out vec3 vCol; out vec2 vL;
void main() {
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec3 dd = aPos - uC;
  float z = dot(dd, uF);
  if (z < 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vec3(0.0); vL = vec2(0.0); return; } // (behind the camera: nothing)
  vec2 at = vec2(uCen.x + uFoc * dot(dd, uR) / z, uCen.y - uFoc * dot(dd, uU) / z); // (UI units; the processor floors this to its pixel, here it stays put)
  vL = mix(vec2(-1.5), vec2(1.5), q); // (the square's middle at 0, in UI units)
  vec2 pos = (at + vL) * uS;
  vCol = aCol * uGain;
  gl_Position = vec4(pos.x / uSize.x * 2.0 - 1.0, 1.0 - pos.y / uSize.y * 2.0, 0.0, 1.0);
}
`;

export const POINTS_FS = `#version 300 es
precision highp float;
flat in vec3 vCol; in vec2 vL;
uniform float uS;
out vec4 o;
void main() {
  vec2 e = min(vL + 0.5 / uS, vec2(0.25)) - max(vL - 0.5 / uS, vec2(-0.25)); // (its light half a pixel across: galmacro.js SPLAT)
  float cov = max(e.x, 0.0) * max(e.y, 0.0) * uS * uS * 4.0;
  if (cov <= 0.0) discard;
  vec3 c = vCol * cov;
  o = vec4(c, max(c.r, max(c.g, c.b)));
}
`;

// FIELD (milky-way map fix, docs/galmap-mw/README.md): the galaxy's own stars between the map's drawn ones and its glow. The map draws
// real systems only within the camera set (galview.js CAMERA_SET_LY of its eye) and the galaxy as a 195 ly-a-texel glow, so from a few
// hundred to a few tens of thousands of light-years out the middle of the view was empty: a cap of stars round the camera and a dim
// wash where you look, a hollow. These are made on the card from nothing but the instance's number (no buffer, nothing sent up): two
// levels of a FIELD_K x FIELD_K grid of square cells on the plane round the camera's target, the cell's side following the zoom (a
// level's cells twice the last's, the two drawn crossfaded, so nothing pops as it changes); each cell one candidate star at a hashed
// place, kept with a chance that is the map's density there against Sol's (more and brighter in the bulge and the arms, none past the
// rim), raised off the plane by the disk's own height profile (milkyway.js heightFalloff's thin disk), a hashed color (blue-white
// commoner in the arms) and brightness. Fading in past the camera set's edge, so a drawn system is never doubled. The same view gives
// the same stars (the hash is of the cell and its size). Each a point sprite (one vertex a star, the cheapest on a card that is the
// processor's own, SwiftShader), laid as the proxy points are (FIELD_FS: POINTS_FS's half-pixel splat at its exact place), added.
export const FIELD_K = 128;
export const FIELD_VS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uMap;
uniform vec3 uC, uF, uR, uU; uniform vec2 uCen; uniform float uFoc;
uniform vec2 uSize; uniform float uS;
uniform vec3 uCore; uniform float uMapSize, uTexel, uLodMax;
uniform float uThin, uBulgeH, uBulgeR;
uniform vec2 uTarget; // the camera's target on the plane (ly)
uniform float uCell, uMix; // the finer level's cell (ly), how far toward the coarser (0..1)
uniform float uGain, uSolD, uNear; // the layer's strength; the map's density at Sol (R + 0.55 G); the camera set's reach (ly from the eye)
flat out vec3 vCol;
uvec3 pcg(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
float u01(uint x) { return float(x >> 8u) * (1.0 / 16777216.0); }
void main() {
  int K = ${FIELD_K}, level = gl_VertexID / (K * K), idx = gl_VertexID - level * K * K;
  float cell = uCell * (level == 0 ? 1.0 : 2.0), w = level == 0 ? 1.0 - uMix : uMix;
  ivec2 lc = ivec2(idx % K, idx / K), ci = ivec2(floor(uTarget / cell)) - K / 2 + lc;
  uvec3 h = pcg(uvec3(uint(ci.x), uint(ci.y), uint(int(round(log2(cell)))) * 747796405u + 2891336453u));
  uvec3 h2 = pcg(h ^ uvec3(0x9e3779b9u));
  vec2 xy = (vec2(ci) + vec2(u01(h.x), u01(h.y))) * cell;
  vec2 q = xy - uCore.xy;
  vec3 m = textureLod(uMap, q / uMapSize + 0.5, clamp(log2(cell / uTexel), 0.0, uLodMax)).rgb;
  float dens = (m.r + 0.55 * m.g) / uSolD;
  // (kept by the density's chance, each kept one brighter where the density is over the chance's 1)
  float keep = clamp(dens * 0.55, 0.0, 1.0), boost = sqrt(max(1.0, dens * 0.55));
  float bf = exp(-dot(q, q) / (uBulgeR * uBulgeR)), hh = uThin + (uBulgeH - uThin) * bf;
  float z = (u01(h2.x) < 0.5 ? -1.0 : 1.0) * hh * 0.72 * -log(max(1e-6, u01(h2.y)));
  vec3 p = vec3(xy, z), dd = p - uC;
  // (the grid's edge soft, so its square never shows; past the camera set's reach only, where no drawn system is)
  vec2 off = abs(vec2(lc) - float(K / 2) + 0.5) / float(K / 2);
  w *= 1.0 - smoothstep(0.62, 0.98, max(off.x, off.y));
  w *= smoothstep(uNear * 0.85, uNear * 1.7, length(dd));
  float zc = dot(dd, uF);
  if (u01(h.z) >= keep || w <= 0.002 || zc < 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; vCol = vec3(0.0); return; }
  vec2 at = vec2(uCen.x + uFoc * dot(dd, uR) / zc, uCen.y - uFoc * dot(dd, uU) / zc);
  vec2 pos = at * uS;
  gl_PointSize = 3.0 * uS; // (3 UI units across, as a proxy point's square)
  // the color: blue-white commoner in the arms (young stars), else white, yellow and orange; the brightness a steep spread
  float t = u01(h2.z), arm = clamp(m.g * 1.6, 0.0, 1.0);
  vec3 c = t < 0.07 + 0.3 * arm ? vec3(0.62, 0.74, 1.0) : t < 0.4 + 0.2 * arm ? vec3(1.0, 0.97, 0.92) : t < 0.72 + 0.1 * arm ? vec3(1.0, 0.86, 0.62) : vec3(1.0, 0.68, 0.42);
  float b = (0.3 + 0.7 * pow(u01(h2.x ^ h2.y), 5.0)) * boost * w;
  vCol = c * b * uGain;
  gl_Position = vec4(pos.x / uSize.x * 2.0 - 1.0, 1.0 - pos.y / uSize.y * 2.0, 0.0, 1.0);
}
`;
export const FIELD_FS = `#version 300 es
precision highp float;
flat in vec3 vCol;
uniform float uS;
out vec4 o;
void main() {
  vec2 vL = (gl_PointCoord - 0.5) * 3.0; // (UI units from the sprite's middle, the star's exact place)
  vec2 e = min(vL + 0.5 / uS, vec2(0.25)) - max(vL - 0.5 / uS, vec2(-0.25)); // (its light half a pixel across: POINTS_FS's)
  float cov = max(e.x, 0.0) * max(e.y, 0.0) * uS * uS * 4.0;
  if (cov <= 0.0) discard;
  vec3 c = vCol * cov;
  o = vec4(c, max(c.r, max(c.g, c.b)));
}
`;
