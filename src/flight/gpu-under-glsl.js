// The underwater pass's shader (gpu-under.js says what it is): one full-screen triangle, the frame's color and depth read, each pixel's ray fogged by the water it goes through, or, where it climbs to the sea's level first, the surface seen from below.
import { UH } from './gpu-under.js';

const DEFS = Object.entries(UH).filter(([k]) => k !== 'N').map(([k, v]) => `#define UH_${k} ${v}`).join('\n');

export const UNDER_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
${DEFS}
uniform sampler2D uBase;
uniform sampler2D uBaseZ;
uniform vec4 uU[${UH.N}];
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
// the caustic's bright net on the surface: three drifting ridge patterns (the lines where the ripples focus the star's light), 0 .. 1
float caustic(vec2 q, float t) {
  float a = sin(q.x * 0.9 + t * 0.7 + 1.7 * sin(q.y * 0.6 - t * 0.4)), b = sin(q.y * 1.1 - t * 0.6 + 1.3 * sin(q.x * 0.7 + t * 0.5)), c = sin((q.x + q.y) * 0.65 + t * 0.45 + sin((q.x - q.y) * 0.8));
  float r = 1.0 - min(abs(a + b + c) * 0.55, 1.0);
  return r * r;
}
// the surface's ripple, a slope (x, y) at a point of the plane
vec2 ripple(vec2 q, float t) {
  return vec2(cos(q.x * 2.1 + t * 1.3 + sin(q.y * 1.7 - t * 0.9)) * 0.5 + cos(q.x * 5.3 - q.y * 3.1 + t * 2.1) * 0.25,
              cos(q.y * 1.9 - t * 1.1 + sin(q.x * 1.3 + t * 0.7)) * 0.5 + cos(q.y * 4.7 + q.x * 2.9 - t * 1.8) * 0.25) * 0.045;
}
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec4 base = texelFetch(uBase, P, 0);
  float zb = zDecode(texelFetch(uBaseZ, P, 0));
  float W = uU[UH_VIEW].x, Hh = uU[UH_VIEW].y, FOC = uU[UH_VIEW].z, tm = uU[UH_VIEW].w;
  float dx = (gl_FragCoord.x - W * 0.5) / FOC, dy = -(gl_FragCoord.y - Hh * 0.5) / FOC;
  vec3 v = vec3(1.0, dx, dy);
  float vl = length(v);
  vec3 rd = v / vl;                                            // the ray in the camera's axes (forward, right, up)
  float hE = uU[UH_EYE].x, Rm = uU[UH_EYE].y, depE = -hE;
  vec3 upC = uU[UH_UP].xyz, eC = uU[UH_EA].xyz, nC = uU[UH_NO].xyz;
  float u = dot(rd, upC), rx = dot(rd, eC), ry = dot(rd, nC); // the ray in the world's up and a horizontal pair
  vec3 KD = uU[UH_KD].xyz, KC = uU[UH_KC].xyz, WS = uU[UH_WAT].xyz;
  float day = uU[UH_SUN].w, sunUp = uU[UH_SUN].z;
  vec3 Ls = vec3(uU[UH_SUN].x, uU[UH_SUN].y, uU[UH_SUN].z);
  // the path to what the frame holds (meters along the ray; none where the frame is empty), and to the sea's level above (the sphere, to a curve's first term)
  float tG = zb > 0.0 ? (1.0 / zb) * vl : 1e9;
  float a = 0.5 / Rm, tS = 1e9;
  if (u > 0.0) tS = -2.0 * hE / (u + sqrt(u * u - 4.0 * a * hE));
  bool surf = u > 0.0 && tS < tG * 1.02 + 3.0;
  float tEnd = surf ? tS : min(tG, 4000.0);
  // the light at the depth: the star's, by the sky above, what reaches down to the middle of the path
  float dmid = max(0.0, depE - 0.5 * min(tEnd, 14.0) * u); // (the scatter that reaches the eye comes from the first ten or so meters of the path: the light is the depth's there)
  float lum = 0.12 + 0.88 * day;
  vec3 fogC = WS * exp(-KD * dmid) * lum + vec3(1.2, 3.0, 8.0) * day; // (a faint blue that the deep keeps: the scattered light never quite goes out by day)
  vec3 T = exp(-KC * tEnd);
  vec3 col;
  if (surf) {
    // the surface's underside at the point the ray meets it: a ripple bends the ray, Snell's law takes it to the air, the window shows the sky and the star, outside it the water is a mirror of itself
    vec2 hxy = vec2(rx, ry) * tS;                              // where on the plane (m)
    vec2 sl = ripple(hxy * 0.9 + vec2(11.0, 5.0), tm);
    vec3 nrm = normalize(vec3(-sl, 1.0));                       // the surface's normal in (e, n, up)
    vec3 rdw = vec3(rx, ry, u);
    float cosi = clamp(dot(rdw, nrm), 0.0, 1.0), sin2 = 1.0 - cosi * cosi, k = 1.0 - 1.7769 * sin2; // (n = 1.333: 1 / n squared is 0.5627, 1.333 squared 1.7769)
    vec3 under = fogC * 0.9;
    if (k > 0.0) {
      float cost = sqrt(k);                                     // the air's angle from the normal
      vec3 ra = normalize(1.333 * rdw - (1.333 * cosi - cost) * nrm);
      float F0 = 0.02, fr = F0 + (1.0 - F0) * pow(1.0 - cosi, 5.0), tr = 1.0 - fr;
      float el = clamp(ra.z, 0.0, 1.0);
      vec3 sky = uU[UH_SKY].xyz;
      vec3 zen = sky * (0.55 + 0.45 * day) * 0.95, hor = mix(sky, vec3(215.0, 225.0, 235.0), 0.35) * (0.5 + 0.5 * day);
      vec3 skyc = mix(hor, zen, pow(el, 0.6)) * (0.25 + 0.75 * day);
      // the star, refracted in: a hard bright disc and a soft glow round it
      float sd = max(0.0, dot(ra, normalize(Ls))), disc = smoothstep(0.9993, 0.99985, sd) * 38.0, glow = pow(sd, 90.0) * 2.4 + pow(sd, 8.0) * 0.18;
      skyc += vec3(255.0, 246.0, 220.0) * (disc + glow) * smoothstep(0.0, 0.12, sunUp);
      vec3 win = skyc * vec3(0.95, 1.02, 1.1) * 1.35;
      vec3 seen = under * fr * 0.6 + win * tr;
      // (the window's edge: the sky thins into the mirror as the ray reaches the critical angle)
      float edge = smoothstep(0.0, 0.18, k);
      under = mix(under, seen, edge);
    }
    // through the water to the surface
    vec3 Tw = exp(-KD * depE / max(u, 0.35)); // (the radiance of the window and the mirror falls with the depth by the diffuse attenuation, slanted)
    col = mix(fogC, under, Tw);
  } else if (zb > 0.0 && tG < 4000.0) {
    col = base.rgb * 255.0 * T + fogC * (1.0 - T);
  } else {
    col = fogC;
  }
  // the star's shafts: a few samples along the ray, each the caustic net where its sunlight came down through the surface, scattered toward the eye (the phase, strongest looking up at the star)
  if (day > 0.02 && sunUp > 0.02) {
    float tmax = min(tEnd, 70.0), shaft = 0.0;
    float cosS = dot(vec3(rx, ry, u), normalize(Ls));
    float phase = 0.35 + 0.65 * pow(max(0.0, cosS), 3.0);
    float j = h31(vec3(gl_FragCoord.xy, tm * 11.0));            // (a jitter per pixel and frame: the few samples blend into smooth shafts)
    for (int i = 0; i < 12; i++) {
      float s = tmax * (float(i) + j) / 12.0;
      float dp = max(0.0, depE - s * u);                        // the sample's depth
      vec2 px = vec2(rx, ry) * s - Ls.xy / max(Ls.z, 0.1) * dp; // where its star ray crossed the surface
      float cs = caustic(px * 0.8, tm);
      shaft += cs * exp(-KD.y * 2.2 * dp) * exp(-KC.y * s);
    }
    shaft *= tmax / 12.0 * 0.014 * phase * day;
    col += vec3(0.55, 0.9, 1.0) * 255.0 * shaft * smoothstep(0.0, 0.2, sunUp);
  }
  oColor = vec4(floor(clamp(col, 0.0, 255.0)) / 255.0, base.a);
  oDepth = zEncode(zb);
}`;
