// The underwater pass's shader (gpu-under.js says what it is): one full-screen triangle, the frame's color and depth read. Each pixel's ray starts on the lens's dome: where that start is over the waves the
// frame is left as it is (the split at the waterline, with its meniscus), where it is under them the ray goes through the water to what the frame holds, or to the waves' underside first.
import { UH, NWAVE, UNDER_LAMPS, PART_CELL, PART_WRAP } from './gpu-under.js';

const DEFS = Object.entries(UH).filter(([k]) => k !== 'N').map(([k, v]) => `#define UH_${k} ${v}`).join('\n');

export const UNDER_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
${DEFS}
#define NW ${NWAVE}
#define NLAMP ${UNDER_LAMPS}
const float P_CELL = ${PART_CELL.toFixed(4)}, P_WRAPN = ${(PART_WRAP / PART_CELL).toFixed(1)};
uniform sampler2D uBase;
uniform sampler2D uBaseZ;
uniform vec4 uU[${UH.N}];
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
// the caustic's bright net: three drifting ridge patterns (the lines where the ripples focus the star's light), 0 .. 1 (its mean a third)
float caustic(vec2 q, float t) {
  float a = sin(q.x * 0.9 + t * 0.7 + 1.7 * sin(q.y * 0.6 - t * 0.4)), b = sin(q.y * 1.1 - t * 0.6 + 1.3 * sin(q.x * 0.7 + t * 0.5)), c = sin((q.x + q.y) * 0.65 + t * 0.45 + sin((q.x - q.y) * 0.8));
  float r = 1.0 - min(abs(a + b + c) * 0.55, 1.0);
  return r * r;
}
// the capillary ripple on the waves, a slope (x, y) at a point of the plane (its strength the wind's: LW.w)
vec2 ripple(vec2 q, float t) {
  return vec2(cos(q.x * 2.1 + t * 1.3 + sin(q.y * 1.7 - t * 0.9)) * 0.5 + cos(q.x * 5.3 - q.y * 3.1 + t * 2.1) * 0.25,
              cos(q.y * 1.9 - t * 1.1 + sin(q.x * 1.3 + t * 0.7)) * 0.5 + cos(q.y * 4.7 + q.x * 2.9 - t * 1.8) * 0.25) * 0.045;
}
float rippleH(vec2 q, float t) { return sin(q.x * 2.1 + t * 1.3 + sin(q.y * 1.7 - t * 0.9)) * 0.5 + sin(q.y * 1.9 - t * 1.1 + sin(q.x * 1.3 + t * 0.7)) * 0.5; }
// the caustic net on what the light falls on: two of the ridge patterns crossing (the second turned and finer), the brighter of them, sharpened (its mean 0.25)
float causNet(vec2 q, float t) {
  float a = caustic(q, t), b = caustic(mat2(0.8, 0.6, -0.6, 0.8) * q * 1.37 + vec2(3.1, 1.7), t * 1.2), m = max(a, b);
  return m * m * m;
}
// the sea's waves at a point p (m east, north of the eye): x the height over the sea's at the eye, yz its slope
vec3 waves(vec2 p, int nw) {
  float h = 0.0; vec2 g = vec2(0.0);
  for (int i = 0; i < NW; i++) {
    if (i >= nw) break;
    vec4 w = uU[UH_WV + i];
    float ph = dot(w.xy, p) + w.w, s = sin(ph), c = cos(ph);
    h += w.z * s; g += (w.z * c) * w.xy;
  }
  return vec3(h - (nw >= NW ? uU[UH_SEA].z : uU[UH_WAT].w), g); // (taken from their own sum at the eye: all sixteen's, or the eight tallest's)
}
float tm, hSea, Rm, ripA, day;
// the sky seen along a direction in the air (e, n, up): the horizon's paler band to the zenith's color, dimmed by night
vec3 skyCol(vec3 ra) {
  float el = clamp(ra.z, 0.0, 1.0);
  vec3 sky = uU[UH_SKY].xyz;
  vec3 zen = sky * (0.55 + 0.45 * day) * 0.95, hor = mix(sky, vec3(215.0, 225.0, 235.0), 0.35) * (0.5 + 0.5 * day);
  return mix(hor, zen, pow(el, 0.6)) * (0.25 + 0.75 * day);
}
// the surface's height over the mean level at p, the curve of the world taken off
// (nw: how many of the waves, the tallest first: the search along a ray takes the eight tallest, the surface's own normal all of them)
float surfAt(vec2 p, out vec2 g, int nw) {
  vec3 w = waves(p, nw);
  g = w.yz;
  return hSea + w.x + ripA * (rippleH(p * 0.9 + vec2(11.0, 5.0), tm) - rippleH(vec2(11.0, 5.0), tm)) - dot(p, p) * 0.5 / Rm; // (the ripple, like the waves, taken from its own at the eye: the sea's height there is the processor's)
}
vec3 KD, KC, WS;
float lum, dBlack;
// the light at depth z (m): what reaches it of the star's and the sky's, none past the black depth
vec3 amb(float z) { return exp(-KD * max(z, 0.0)) * (smoothstep(dBlack, dBlack * 0.8, z) * lum); }
// the light scattered toward the eye along a ray from depth z0, its up share u, over t m (the single scatter of the light at the ray's depths, in the water's own color)
vec3 inscat(float z0, float u, float t) {
  vec3 a = max(KC - KD * u, vec3(1e-3));
  return WS * amb(z0) * (KC / a) * (vec3(1.0) - exp(-a * min(t, 4000.0)));
}
// (the oceans rework) a lamp's light at a point q (the camera's axes, m from the eye) on a face turned n (0: none, as in the water itself), through the water from the lamp: its cone, its fall with distance,
// the beam's loss on the way (per channel: a white lamp goes blue-green with range)
vec3 lampAt(int i, vec3 q, vec3 n, out float dl) {
  vec4 A = uU[UH_LAMP + 3 * i], B = uU[UH_LAMP + 3 * i + 1], C = uU[UH_LAMP + 3 * i + 2];
  dl = 1e9;
  if (C.w <= 0.0) return vec3(0.0);
  vec3 a = q - A.xyz;
  dl = length(a);
  if (dl > A.w || dl < 1e-3) return vec3(0.0);
  float cone = smoothstep(B.w, B.w + (1.0 - B.w) * 0.35, dot(a / dl, B.xyz)), face = dot(n, n) > 0.5 ? max(0.0, -dot(n, a / dl)) : 1.0;
  return C.rgb * (C.w * cone * face / (1.0 + dl * dl * 0.04)) * exp(-KC * dl) * (1.0 - smoothstep(A.w * 0.7, A.w, dl));
}
// the particles' hash: a cell's point in it (0..1 each way) and its brightness
vec4 pHash(vec3 c) { c = mod(c, P_WRAPN); return vec4(h31(c), h31(c + 17.3), h31(c + 41.9), h31(c + 73.1)); }
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec4 base = texelFetch(uBase, P, 0);
  float zb = zDecode(texelFetch(uBaseZ, P, 0));
  float W = uU[UH_VIEW].x, Hh = uU[UH_VIEW].y, FOC = uU[UH_VIEW].z;
  tm = uU[UH_VIEW].w;
  float dx = (gl_FragCoord.x - W * 0.5) / FOC, dy = -(gl_FragCoord.y - Hh * 0.5) / FOC;
  vec3 v = vec3(1.0, dx, dy);
  float vl = length(v);
  vec3 rd = v / vl;                                            // the ray in the camera's axes (forward, right, up)
  float hE = uU[UH_EYE].x, hW = uU[UH_EYE].z, D = uU[UH_EYE].w;
  Rm = uU[UH_EYE].y; hSea = hE - hW; ripA = uU[UH_LW].w;
  vec3 upC = uU[UH_UP].xyz, eC = uU[UH_EA].xyz, nC = uU[UH_NO].xyz;
  float u = dot(rd, upC), rx = dot(rd, eC), ry = dot(rd, nC); // the ray in the world's up and a horizontal pair
  vec2 rh = vec2(rx, ry);
  KD = uU[UH_KD].xyz; KC = uU[UH_KC].xyz; WS = uU[UH_WAT].xyz;
  day = uU[UH_SUN].w;
  float sunUp = uU[UH_SUN].z, sunOn = smoothstep(0.0, 0.12, sunUp);
  vec3 Ls = normalize(uU[UH_SUN].xyz), Lw = uU[UH_LW].xyz;
  lum = 0.12 + 0.88 * day;
  dBlack = log(1024.0) / max(min(KD.x, min(KD.y, KD.z)), 1e-4);
  // the ray's start: on the lens's dome (D m out along it; none without the split), and how far over the waves there it is (under them: negative)
  vec2 p0 = rh * D;
  float z0 = hE + D * u;
  vec2 g0;
  float hq = D > 0.0 ? z0 - surfAt(p0, g0, NW) : hW;            // (no dome: the start is the eye, the sea's height there the processor's)
  float cov = 1.0, men = 0.0;
  if (D > 0.0) {
    float fw = max(fwidth(hq), 1e-5);
    cov = clamp(0.5 - hq / fw, 0.0, 1.0);                       // (the pixel's share under the water: the line anti-aliased over a pixel)
    men = exp(-(hq / (1.4 * fw)) * (hq / (1.4 * fw)));           // (the meniscus: the film of water the line is, a pixel or so wide)
  }
  // the path to what the frame holds (m along the ray from the dome; none where the frame is empty), and the height it is met at
  float tG = zb > 0.0 ? (1.0 / zb) * vl - D : 1e9, zG = z0 + tG * u, amp = uU[UH_SEA].w;
  vec3 above = base.rgb * 255.0;
  // (over the line with the eye at the waves: what the frame holds along a climbing ray at the waves' height over the eye is the sea's own mesh met from under it, where the drawn waves (the whole spectrum)
  // stand a little over the processor's (its biggest waves): the frame itself says the lens is in the water there, and the water's view is drawn)
  if (D > 0.0 && cov < 1.0 && u > 0.0 && zb > 0.0 && tG < 60.0 && zG > z0 + 0.02) { vec2 gn; if (abs(zG - surfAt(p0 + rh * tG, gn, 8)) < 0.3 + 0.5 * amp) { cov = 1.0; men = 0.0; hq = min(hq, -0.01); } }
  if (D > 0.0 && cov <= 0.0 && men < 0.004) { oColor = base; oDepth = zEncode(zb); return; }
  float depS = max(0.0, -hq);                                   // (the start's depth under the waves over it)
  // the waves' underside along the ray: climbing, Newton's steps from where the level over the start would be met; level or down, a short march near the surface (a crest over the eye) and halving
  float tS = 1e9;
  if (u > 0.03) {
    float t = depS / u;
    for (int i = 0; i < 4; i++) {
      vec2 g; float f = z0 + t * u - surfAt(p0 + rh * t, g, 8);
      t = max(0.0, t - f / max(u - dot(g, rh), 0.5 * u));
    }
    vec2 g; if (abs(z0 + t * u - surfAt(p0 + rh * t, g, 8)) < 0.25 + 0.02 * t) tS = t;
    else tS = (depS + amp) / u;
  } else if (depS < amp * 2.0 + 0.5) {
    float ta = 0.0, tb = -1.0;
    for (int i = 1; i <= 12; i++) {
      float t = float(i) * float(i) * 0.25;                      // (0.25 m to 36 m, finer near)
      vec2 g; if (z0 + t * u - surfAt(p0 + rh * t, g, 8) > 0.0) { tb = t; break; }
      ta = t;
    }
    if (tb > 0.0) {
      for (int i = 0; i < 4; i++) { float m = 0.5 * (ta + tb); vec2 g; if (z0 + m * u - surfAt(p0 + rh * m, g, 8) > 0.0) tb = m; else ta = m; }
      tS = tb;
    }
  }
  // what the frame holds near the waves along a climbing ray is the waves themselves (the sea pass's surface from its other side): the underside is drawn there instead
  bool surf = tS < 1e8 && (tS < tG * 1.02 + 3.0 || (u > 0.0 && zG > hSea - amp - 1.0));
  float tEnd = surf ? tS : min(tG, 4000.0);
  vec3 col;
  if (surf) {
    // the waves' underside where the ray meets them: their normal (the waves', the ripple's, fading with the distance), Snell's law to the air
    vec2 pS = p0 + rh * tS, g;
    surfAt(pS, g, NW);
    g += ripple(pS * 0.9 + vec2(11.0, 5.0), tm) * (ripA / 0.03) * exp(-tS / 60.0);
    vec3 nrm = normalize(vec3(-g, 1.0));                        // (in e, n, up)
    vec3 rdw = vec3(rx, ry, u);
    float cosi = dot(rdw, nrm);
    if (cosi < 0.0) { nrm = -nrm; cosi = -cosi; }               // (a wave's far face, steep: met from its other side)
    cosi = clamp(cosi, 0.0, 1.0);
    float sin2 = 1.0 - cosi * cosi, k = 1.0 - 1.7769 * sin2;    // (n = 1.333, squared 1.7769)
    vec3 rr = reflect(rdw, nrm);
    vec3 mirror = inscat(0.0, rr.z, 1e4) * 0.92;                // (the mirror: the water under the surface, darker looking down into it)
    vec3 under = mirror;
    if (k > 0.0) {
      float cost = sqrt(k);                                     // (the air's angle from the normal)
      vec3 ra = normalize(1.333 * rdw - (1.333 * cosi - cost) * nrm);
      float F0 = 0.02, fr = F0 + (1.0 - F0) * pow(1.0 - cost, 5.0), tr = 1.0 - fr;
      vec3 skyc = skyCol(ra);
      // the star, refracted in through each facet: a hard bright disc and a soft glow round it, broken up by the waves
      float sd = max(0.0, dot(ra, Ls)), disc = smoothstep(0.9993, 0.99985, sd) * 38.0, glow = pow(sd, 90.0) * 2.4 + pow(sd, 8.0) * 0.18;
      skyc += vec3(255.0, 246.0, 220.0) * (disc + glow) * sunOn;
      // the shimmer: the light focused by the ripples on the surface itself, brightest toward the star
      float sh = caustic(pS * 2.2, tm * 1.6);
      skyc += vec3(255.0, 250.0, 236.0) * (0.16 * sh * sh * (0.25 + 0.75 * pow(sd, 6.0))) * day * sunOn;
      vec3 win = skyc * vec3(0.95, 1.02, 1.1) * 1.35;
      vec3 seen = mirror * fr + win * tr;
      under = mix(mirror, seen, smoothstep(0.0, 0.18, k));      // (the window's edge: the sky thins into the mirror as the facet reaches the critical angle)
    }
    col = under * exp(-KC * tS) + inscat(depS, u, tS);
  } else if (zb > 0.0 && tG < 4000.0) {
    vec3 bc = base.rgb * 255.0;
    // the caustics on what stands in the water: the star's light focused by the waves above it, on faces turned to it (the face's normal from the frame's depth)
    vec2 pG = p0 + rh * tG;
    float dG = hSea - zG;                                        // (its depth under the sea's height at the eye: near enough for the net's fade)
    if (dG > 0.05 && day * sunOn > 0.0) {
      vec3 Pc = v / zb;
      ivec2 Px = P + ivec2(P.x + 1 < int(W) ? 1 : -1, 0), Py = P + ivec2(0, P.y + 1 < int(Hh) ? 1 : -1);
      float zx = zDecode(texelFetch(uBaseZ, Px, 0)), zy = zDecode(texelFetch(uBaseZ, Py, 0));
      vec3 vx = vec3(1.0, (float(Px.x) + 0.5 - W * 0.5) / FOC, -(gl_FragCoord.y - Hh * 0.5) / FOC), vy = vec3(1.0, dx, -(float(Py.y) + 0.5 - Hh * 0.5) / FOC);
      float kc = 0.0;
      if (zx > 0.0 && zy > 0.0) {
        vec3 N = normalize(cross(vx / zx - Pc, vy / zy - Pc));
        if (dot(N, Pc) > 0.0) N = -N;
        vec3 LwC = Lw.x * eC + Lw.y * nC + Lw.z * upC;
        float ndl = max(0.0, dot(N, LwC)), px = (1.0 / zb) / FOC;   // (the pixel's size there, m)
        vec2 pc = pG + Lw.xy / max(Lw.z, 0.2) * dG;              // (where its light came down through the surface)
        float c3 = causNet(pc * 2.6, tm * 1.3);
        float fade = smoothstep(0.15, 1.8, dG) * exp(-dG / 9.0) * clamp((0.75 / px - 3.0) / 5.0, 0.0, 1.0);
        kc = 0.7 * fade * ndl * day * sunOn * (c3 / 0.252 - 1.0);
      }
      bc *= max(0.2, 1.0 + kc);
    }
    // (the oceans rework) what stands in the water is lit by the light that reaches its depth, not the air's (the frame drew it as if in air): red goes first, nothing past the black depth; and by the lamps
    vec3 alb = bc / 255.0;
    if (dG > 0.0) bc *= exp(-KD * dG) * smoothstep(dBlack, dBlack * 0.8, dG);
    vec3 Pc = v / zb, Nl = vec3(0.0);
    {
      ivec2 Px = P + ivec2(P.x + 1 < int(W) ? 1 : -1, 0), Py = P + ivec2(0, P.y + 1 < int(Hh) ? 1 : -1);
      float zx = zDecode(texelFetch(uBaseZ, Px, 0)), zy = zDecode(texelFetch(uBaseZ, Py, 0));
      if (zx > 0.0 && zy > 0.0) {
        vec3 vx = vec3(1.0, (float(Px.x) + 0.5 - W * 0.5) / FOC, -(gl_FragCoord.y - Hh * 0.5) / FOC), vy = vec3(1.0, dx, -(float(Py.y) + 0.5 - Hh * 0.5) / FOC);
        Nl = normalize(cross(vx / zx - Pc, vy / zy - Pc)); if (dot(Nl, Pc) > 0.0) Nl = -Nl;
      }
    }
    for (int i = 0; i < NLAMP; i++) { float dl; vec3 lc = lampAt(i, Pc, Nl, dl); if (dl < 1e8) bc += alb * lc * 255.0 * 1.4; }
    col = bc * exp(-KC * tG) + inscat(depS, u, tG);
  } else {
    col = inscat(depS, u, 1e4);
  }
  // the star's shafts: a few samples along the ray, each the caustic net where its sunlight came down through the surface, scattered toward the eye (the phase, strongest looking up at the star)
  if (day > 0.02 && sunUp > 0.02) {
    float tmax = min(tEnd, 70.0), shaft = 0.0;
    float cosS = dot(vec3(rx, ry, u), Lw);
    float phase = 0.35 + 0.65 * pow(max(0.0, cosS), 3.0);
    float j = h31(vec3(gl_FragCoord.xy, tm * 11.0));            // (a jitter per pixel and frame: the few samples blend into smooth shafts)
    for (int i = 0; i < 12; i++) {
      float s = tmax * (float(i) + j) / 12.0;
      float dp = max(0.0, depS - s * u);                        // the sample's depth
      vec2 px = rh * s - Lw.xy / max(Lw.z, 0.1) * dp;           // where its star ray crossed the surface
      float cs = caustic(px * 0.8, tm);
      shaft += cs * exp(-KD.y * 2.2 * dp) * exp(-KC.y * s) * smoothstep(dBlack, dBlack * 0.8, dp);
    }
    shaft *= tmax / 12.0 * 0.014 * phase * day;
    col += vec3(0.55, 0.9, 1.0) * 255.0 * shaft * sunOn;
  }
  // (the oceans rework) the lamps' beams: their light scattered toward the eye along the ray (8 steps over the lamp's reach), in the water's own color
  for (int i = 0; i < NLAMP; i++) {
    vec4 A = uU[UH_LAMP + 3 * i];
    if (uU[UH_LAMP + 3 * i + 2].w <= 0.0) continue;
    float tm2 = min(tEnd, A.w), bm = 0.0; vec3 bl = vec3(0.0);
    for (int k = 0; k < 8; k++) { float s = tm2 * (float(k) + 0.5) / 8.0, dl; vec3 lc = lampAt(i, rd * s, vec3(0.0), dl); bl += lc * exp(-KC * s); }
    col += bl * (tm2 / 8.0) * (WS / 255.0) * 255.0 * 0.045;
  }
  // (the oceans rework) particles in the water (marine snow): points of the world's own lattice (a cell of P_CELL m each, one point in most), single pixels lit by the light at their depth and by
  // the lamps, fading with the distance; past the black depth only the lamps show them
  if (uU[UH_PEYE].w > 0.0 && cov > 0.0) {
    vec3 E = uU[UH_PEYE].xyz, F = uU[UH_PF].xyz, R = uU[UH_PR].xyz, U = uU[UH_PU].xyz, rb = F * rd.x + R * rd.y + U * rd.z;
    float pk = 0.0; vec3 pc = vec3(0.0);
    for (int i = 0; i < 10; i++) {
      float t = (float(i) + 0.5) * P_CELL;
      if (t > tEnd) break;
      vec3 c = floor((E + rb * t) / P_CELL);
      vec4 h = pHash(c);
      if (h.w < 0.35) continue;
      vec3 rel = (c + h.xyz) * P_CELL - E, q = vec3(dot(rel, F), dot(rel, R), dot(rel, U));
      if (q.x < 0.3) continue;
      vec2 sp = vec2(W * 0.5 + FOC * q.y / q.x, Hh * 0.5 - FOC * q.z / q.x) - gl_FragCoord.xy;
      float a = clamp(0.9 - length(sp), 0.0, 1.0) * (0.35 + 0.65 * h.w) * exp(-KC.y * q.x * 1.5);
      if (a <= 0.0) continue;
      float zq = max(0.0, depS - q.x * u), dl;
      vec3 lit = WS * amb(zq) * 1.3;
      for (int j = 0; j < NLAMP; j++) lit += lampAt(j, q, vec3(0.0), dl) * 255.0 * 0.9;
      pc += lit * a; pk += a;
    }
    if (pk > 0.0) col = mix(col, pc / pk, min(pk, 1.0) * 0.75 * uU[UH_PEYE].w);
  }
  // the waterline: under the line the water's view, over it the frame as drawn, the meniscus between (a bright film over the line, its dark underside below)
  vec3 c2 = mix(above, col, cov);
  if (men > 0.0) {
    vec3 film = hq > 0.0 ? min(above * 1.15 + uU[UH_SKY].xyz * 0.25, vec3(255.0)) : col * 0.45;
    c2 = mix(c2, film, men * 0.8);
  }
  oColor = vec4(floor(clamp(c2, 0.0, 255.0)) / 255.0, base.a);
  // (the water's underside, and the water itself where the ray meets nothing, stand in the depth now: what is drawn after by depth, the star's glare among it, is hidden behind them as it would be; the
  // star is seen only through the window, refracted)
  float zOut = zb;
  if (cov >= 0.5) { if (surf) zOut = vl / (tS + D); else if (!(zb > 0.0 && tG < 4000.0)) zOut = vl / 4000.0; }
  oDepth = zEncode(zOut);
}`;
