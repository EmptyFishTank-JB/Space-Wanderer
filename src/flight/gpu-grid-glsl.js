// The world's grid on its ground (gpu-grid.js says what it is): one full-screen triangle, the frame's color and depth read; where a pixel's point
// (the eye plus its ray to the frame's depth) is on the world, its latitude and longitude's lines laid over the color, the depth kept.
import { GG, GRID_N } from './gpu-grid.js';

const DEFS = Object.entries(GG).map(([k, v]) => `#define GG_${k} ${v}`).join('\n');

export const GRID_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
${DEFS}
uniform sampler2D uBase;
uniform sampler2D uBaseZ;
uniform vec4 uG[${GRID_N}];
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;

// how much of a line w pixels wide covers a pixel px pixels from its middle
float cover(float px, float w) { return clamp(0.5 * w + 0.5 - px, 0.0, 1.0); }
// a set of lines every L degrees of a coordinate x (g: its degrees a pixel across the screen): the nearest line's cover, faded out where the set's lines come closer than a few pixels
float lines(float x, float g, float L, float w) {
  float d = abs(fract(x / L + 0.5) - 0.5) * L;
  return cover(d / g, w) * smoothstep(4.0, 10.0, L / g);
}

void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec4 base = texelFetch(uBase, P, 0);
  float zb = zDecode(texelFetch(uBaseZ, P, 0));
  oColor = base; oDepth = zEncode(zb);
  float W = uG[GG_VIEW].x, Hh = uG[GG_VIEW].y, FOC = uG[GG_VIEW].z, w = uG[GG_VIEW].w;
  float dx = (gl_FragCoord.x - W * 0.5) / FOC, dy = -(gl_FragCoord.y - Hh * 0.5) / FOC;
  vec3 v = uG[GG_FWD].xyz + uG[GG_RGT].xyz * dx + uG[GG_UPC].xyz * dy;
  // the pixel's point (m, the world's latitude and longitude frame): the depth is 1/z along the view's axis
  vec3 p = uG[GG_EYE].xyz + v * (zb > 0.0 ? 1.0 / zb : 0.0);
  float r = length(p);
  vec3 n = p / max(r, 1.0);
  float lat = degrees(asin(clamp(n.z, -1.0, 1.0))), lon = degrees(atan(n.y, n.x)), lon2 = lon < 0.0 ? lon + 360.0 : lon;
  // (the coordinates' rates across the screen, for every pixel alike before anything is left out; the longitude's from whichever side of the 180th is smooth here)
  float gLat = max(length(vec2(dFdx(lat), dFdy(lat))), 1e-9);
  float gLon = max(min(length(vec2(dFdx(lon), dFdy(lon))), length(vec2(dFdx(lon2), dFdy(lon2)))), 1e-9);
  if (!(zb > 0.0) || r < uG[GG_RAD].x || r > uG[GG_RAD].y) return;
  float k = uG[GG_FWD].w, Lc = uG[GG_RGT].w, Lf = uG[GG_UPC].w, kf = uG[GG_EYE].w;
  // the prime meridian and the 180th, by their distance across in pixels (never crowded out: one line each); the 180th dotted along its latitude
  float aP = cover(abs(lon) / gLon, w), aA = cover((180.0 - abs(lon)) / gLon, w);
  float dots = step(fract(lat / max(uG[GG_RAD].z, 1e-9)), 0.45);
  // the grid's sets: the coarse whole, the fine fading in (not where the two named meridians run)
  float aL = max(max(lines(lat, gLat, Lc, w), lines(lon, gLon, Lc, w)), kf * max(lines(lat, gLat, Lf, w), lines(lon, gLon, Lf, w)));
  aL *= (1.0 - aP) * (1.0 - aA);
  // a ring round each pole and a dot at it
  float dPole = (90.0 - abs(lat)) / gLat, ring = uG[GG_RAD].w * w;
  float aO = max(cover(abs(dPole - ring), w), cover(dPole, 2.0 * w));
  vec3 c = base.rgb;
  c = mix(c, uG[GG_LINE].rgb, aL * uG[GG_LINE].a * k);
  c = mix(c, uG[GG_POLE].rgb, aO * uG[GG_POLE].a * k);
  c = mix(c, uG[GG_PRIME].rgb, aP * uG[GG_PRIME].a * k);
  c = mix(c, uG[GG_ANTI].rgb, aA * dots * uG[GG_ANTI].a * k);
  oColor = vec4(c, base.a);
}`;
