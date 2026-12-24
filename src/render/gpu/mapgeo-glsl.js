// The galaxy map's geometry shader (stage 2 of the map's GPU port), GLSL ES 3.00 as text so Node can read its shape. One
// program draws a pass: every instance (mapgeo-pack.js, 12 floats) is a quad built in the vertex shader from the four
// corners gl_VertexID names, and the fragment shader works out the pixel's coverage for the kind of thing it is. Nothing is
// drawn with GL's own lines or points (their rasterization is the card's to choose): each line is a quad of its own and
// every pixel's alpha is worked out here, so the look is the processor's on any card.
//   FINE  a fine stroke (the stems, the grid's lines, the arrows): the area of the pixel the stroke covers, from the
//         trapezoid a unit pixel makes seen along the stroke (the pixel's chord length across it), over the stroke's width
//         and its length, so a 0.5 px line is the alpha-weighted pixel a canvas stroke is
//   HARD  gfx.js's line: the pixel Bresenham lights in each column (row, if steeper) of the rounded ends, which is
//         the slope times the step rounded half away from zero
//   BOX   a rectangle's overlap with the pixel (1 for whole pixels: the stars' dots and the marks)
//   FOOT  a footing: 24 dots 0.5 px across round an ellipse (each its overlap with the pixel, laid over one another) under a
//         faint fill (the ellipse's edge by its distance, about)
//   RING  (stage 3) a disc's fill and its rim's stroke, each the pixel's share of it across the edge (a box filter of the distance)
//   STAR  (stage 3) a star at its exact place: at half a pixel or less, its light a square half a pixel across, shared by the pixels
//         it overlaps (crisp in one pixel most of the time, shared only as it crosses over: the same light wherever it falls, so a
//         turning map doesn't make it twinkle; galmacro.js SPLAT); larger, the processor's soft-rimmed disc; with a soft Gaussian
//         aura round it
// The vertex position is in pixels from the window's top left; the fragment's varying is the pixel's middle in the
// instance's own frame (along and across a stroke, from the line's start, from the rectangle's corner, from the footing's
// center), so a line a thousand pixels long loses nothing to a float's reach.

export const GEO_VS = `#version 300 es
precision highp float;
in vec4 aA; in vec4 aB; in vec4 aC;
uniform vec2 uSize; // the canvas, device pixels
uniform float uS; // device pixels to a UI unit (the map's drawing is in UI units)
flat out vec4 fA; flat out vec4 fB; flat out vec4 fC;
out vec2 vL;
void main() {
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  int k = int(aB.z + 0.5);
  vec2 loc, pos;
  if (k == 0) {
    vec2 p0 = aA.xy * uS, d = (aA.zw - aA.xy) * uS;
    float L = length(d), hw = aB.x * uS * 0.5;
    vec2 t = L > 1e-6 ? d / L : vec2(1.0, 0.0), n = vec2(-t.y, t.x);
    float s = mix(-1.0, L + 1.0, q.x), dd = mix(-(hw + 1.0), hw + 1.0, q.y);
    loc = vec2(s, dd); pos = p0 + t * s + n * dd;
  } else if (k == 1) {
    bool xm = abs(aA.z) >= abs(aA.w);
    float maj = xm ? aA.z : aA.w, mn = xm ? aA.w : aA.z, sl = maj == 0.0 ? 0.0 : mn / maj;
    float u = mix(min(0.0, maj), max(0.0, maj) + 1.0, q.x), v = sl * (u - 0.5) + 0.5 + mix(-1.25, 1.25, q.y);
    loc = xm ? vec2(u, v) : vec2(v, u); pos = (aA.xy + loc) * uS;
  } else if (k == 2) {
    loc = vec2(mix(-1.0, aA.z + 1.0, q.x), mix(-1.0, aA.w + 1.0, q.y)); pos = (aA.xy + loc) * uS;
  } else if (k == 4) {
    float h = aA.z + aA.w + 1.5;
    loc = vec2(mix(-h, h, q.x), mix(-h, h, q.y)); pos = (aA.xy + loc) * uS;
  } else if (k == 5) {
    float h = max(max(aA.z, 0.5), aA.w * 3.0) + 1.5;
    loc = vec2(mix(-h, h, q.x), mix(-h, h, q.y)); pos = (aA.xy + loc) * uS;
  } else {
    float hx = length(vec2(aA.z, aB.x)) + 1.5, hy = length(vec2(aA.w, aB.y)) + 1.5;
    loc = vec2(mix(-hx, hx, q.x), mix(-hy, hy, q.y)); pos = (aA.xy + loc) * uS;
  }
  vL = loc; fA = aA; fB = aB; fC = aC;
  gl_Position = vec4(pos.x / uSize.x * 2.0 - 1.0, 1.0 - pos.y / uSize.y * 2.0, 0.0, 1.0);
}
`;

export const GEO_FS = `#version 300 es
precision highp float;
flat in vec4 fA; flat in vec4 fB; flat in vec4 fC;
in vec2 vL;
uniform float uAdd;
uniform float uS;
out vec4 o;
// the share of a unit pixel's area below offset x from its middle, seen along a direction whose components are (a, b)
float tz(float x, float a, float b) {
  float M = (a + b) * 0.5, m = abs(a - b) * 0.5, h = 1.0 / max(max(a, b), 1e-6), r = max(M - m, 1e-6);
  if (x <= -M) return 0.0;
  if (x >= M) return 1.0;
  if (x < -m) return h * (x + M) * (x + M) / (2.0 * r);
  if (x <= m) return h * r * 0.5 + h * (x + m);
  return 1.0 - h * (M - x) * (M - x) / (2.0 * r);
}
// the share of the pixel (a device pixel: 1/uS of a UI unit) a rectangle of UI units covers
float overlap(vec2 mid, vec2 lo, vec2 hi) {
  vec2 e = min(mid + 0.5 / uS, hi) - max(mid - 0.5 / uS, lo);
  return max(e.x, 0.0) * max(e.y, 0.0) * uS * uS;
}
// an additive pixel (the stars' and the lanes': laid on whatever is under them, as 'lighter' lays them) in the map's one frame, whose
// canvas is then drawn into the map's context over its own picture: a premultiplied color must not be over its alpha (a
// compositor may clamp it), so its alpha is its brightest channel, which adds up to at least the sum's
vec4 addOut(vec3 c) { return vec4(c, max(c.r, max(c.g, c.b))); }
void main() {
  int k = int(fB.z + 0.5);
  float cov = 0.0;
  if (k == 0) {
    vec2 d = fA.zw - fA.xy;
    float L = length(d) * uS;
    vec2 t = L > 1e-6 ? normalize(d) : vec2(1.0, 0.0);
    float a = abs(t.x), b = abs(t.y), w = fB.x * uS;
    cov = (tz(vL.y + w * 0.5, a, b) - tz(vL.y - w * 0.5, a, b)) * (tz(L - vL.x, a, b) - tz(-vL.x, a, b));
  } else if (k == 1) {
    vec2 ij = floor(vL);
    bool xm = abs(fA.z) >= abs(fA.w);
    float maj = xm ? fA.z : fA.w, mn = xm ? fA.w : fA.z;
    float im = xm ? ij.x : ij.y, jm = xm ? ij.y : ij.x;
    float j = maj == 0.0 ? 0.0 : sign(mn * im * maj) * floor((2.0 * abs(mn * im) + abs(maj)) / (2.0 * abs(maj)));
    cov = (im >= min(0.0, maj) && im <= max(0.0, maj) && jm == j) ? 1.0 : 0.0;
  } else if (k == 2) {
    cov = overlap(vL, vec2(0.0), fA.zw);
  } else if (k == 4) {
    float dd = (length(vL) - fA.z) * uS, wd = fA.w * uS;
    float f = fB.x * clamp(0.5 - dd, 0.0, 1.0), s = fC.a * max(0.0, min(dd + wd * 0.5, 0.5) - max(dd - wd * 0.5, -0.5));
    float al = s + (1.0 - s) * f;
    if (al <= 0.0) discard;
    o = vec4(fC.rgb * al, al);
    return;
  } else if (k == 5) {
    float r = fA.z, core = r < 0.0 ? 0.0 : r <= 0.5 ? 4.0 * overlap(vL, vec2(-0.25), vec2(0.25)) : clamp(r + 0.5 - length(vL), 0.0, 1.0); // (r < 0: the aura alone; a dot, its light half a pixel across: galmacro.js SPLAT)
    float aura = fA.w > 0.0 ? fB.x * exp(-dot(vL, vL) / (2.0 * fA.w * fA.w)) : 0.0;
    float al = (core + aura) * fC.a;
    if (al <= 0.0) discard;
    o = uAdd > 0.5 ? addOut(fC.rgb * al) : vec4(fC.rgb * min(al, 1.0), min(al, 1.0));
    return;
  } else {
    vec2 ex = fA.zw, ey = fB.xy;
    float keep = 1.0, det = ex.x * ey.y - ex.y * ey.x;
    if (fB.w > 0.0 && abs(det) > 1e-6) {
      vec2 uv = vec2(vL.x * ey.y - vL.y * ey.x, ex.x * vL.y - ex.y * vL.x) / det;
      float r = max(length(uv), 1e-6);
      vec2 g = vec2(ey.y * uv.x - ex.y * uv.y, -ey.x * uv.x + ex.x * uv.y) / (det * r);
      keep *= 1.0 - fB.w * clamp(0.5 - (r - 1.0) / max(length(g), 1e-6) * uS, 0.0, 1.0);
    }
    for (int i = 0; i < 24; i++) {
      float an = float(i) * 0.2617993877991494;
      vec2 p = ex * cos(an) + ey * sin(an);
      keep *= 1.0 - fC.a * overlap(vL, p - 0.25, p + 0.25);
    }
    float al = 1.0 - keep;
    if (al <= 0.0) discard;
    o = uAdd > 0.5 ? addOut(fC.rgb * al) : vec4(fC.rgb * al, al);
    return;
  }
  float al = cov * fC.a;
  if (al <= 0.0) discard;
  o = uAdd > 0.5 ? addOut(fC.rgb * al) : vec4(fC.rgb * al, al);
}
`;
