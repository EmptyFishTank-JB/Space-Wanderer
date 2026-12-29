// The 3D lightning's pass on the card (docs/lightning/): each lit stretch of a flash's channel (lightning3d.js packFlashes: camera meters) a ribbon facing the camera, drawn
// additively over the frame after the air is laid on. A ribbon is never thinner than a pixel; its core is the channel (white, above white on a float frame, so the glare pass
// blooms it), its glow round it the light scattered in the air near it. Seen through cloud it is dimmed by the march's own transmittance at its distance (the four rays round
// the pixel, gpu-air-glsl.js alongRay), and its glow widens and softens the more cloud lies before it (the lampshade); behind something solid drawn nearer, it is hidden.
// The same pass draws the sprites and elves over the big flashes (tle3d.js), a second draw from row uOff on: their cores colored (uCore, uCore2), not white, and a piece
// whose half-width comes negative is the second color's (a sprite's pink tops).
import { AIR_HEAD, AIR_RECS, AIR_LOOKUP } from './gpu-air-glsl.js';

export const FLASH_VS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uSeg;   // (n x 2 RGBA32F) a x y z (camera m), half-width (m); b x y z, light
uniform vec4 uV;          // the frame's width, height, the focal length (px), the pixel scale (the picture's width over 320)
uniform vec4 uC;          // the picture's middle x y, the core's gain, the glow's widest (px at 320)
uniform int uOff;         // the first row this draw reads
flat out vec4 vS;         // the stretch's ends on the picture (px)
flat out vec2 vK;         // its light, its core's half-width (px)
flat out float vH;        // its color: 0 the first, 1 the second
out vec2 vP;              // this corner (px)
out float vZ;             // camera depth (m)
out float vD;             // distance from the eye (km)
void main() {
  vec4 a = texelFetch(uSeg, ivec2(gl_InstanceID + uOff, 0), 0), b = texelFetch(uSeg, ivec2(gl_InstanceID + uOff, 1), 0);
  vH = a.w < 0.0 ? 1.0 : 0.0; a.w = abs(a.w);
  vec3 p0 = a.xyz, p1 = b.xyz;
  const float near = 2.0;
  vS = vec4(0.0); vK = vec2(0.0); vP = vec2(0.0); vZ = 1.0; vD = 0.0;
  if (p0.z < near && p1.z < near) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }
  if (p0.z < near) p0 = mix(p1, p0, (p1.z - near) / (p1.z - p0.z));
  if (p1.z < near) p1 = mix(p0, p1, (p0.z - near) / (p0.z - p1.z));
  float F = uV.z, sc = max(uV.w, 1.0);
  vec2 s0 = vec2(uC.x + F * p0.x / p0.z, uC.y - F * p0.y / p0.z), s1 = vec2(uC.x + F * p1.x / p1.z, uC.y - F * p1.y / p1.z), dv = s1 - s0;
  float len = length(dv), z = 0.5 * (p0.z + p1.z);
  // (the core: the channel's glowing sheath, a pixel at least; a far one a little fainter, as a line far under a pixel is)
  float core = max(F * a.w / z, 0.55 * (1.0 + 0.5 * (sc - 1.0)));
  float pad = uC.w * (1.0 + 0.5 * (sc - 1.0)) + core;
  vec2 dir = len > 1e-3 ? dv / len : vec2(1.0, 0.0), nrm = vec2(-dir.y, dir.x);
  int id = gl_VertexID % 6;
  vec2 uv = vec2((id == 1 || id == 4 || id == 5) ? 1.0 : 0.0, (id == 2 || id == 3 || id == 5) ? 1.0 : 0.0);
  vec2 q = s0 - dir * pad + dir * (len + 2.0 * pad) * uv.x + nrm * pad * (uv.y * 2.0 - 1.0);
  vec3 pc = mix(p0, p1, clamp(uv.x, 0.0, 1.0));
  vS = vec4(s0, s1);
  vK = vec2(b.w * clamp(2.5 / max(length(pc) * 0.001, 0.1), 0.4, 1.0), core);
  vP = q; vZ = pc.z; vD = length(pc) * 0.001;
  gl_Position = vec4(q.x / uV.x * 2.0 - 1.0, q.y / uV.y * 2.0 - 1.0, 0.0, 1.0);
}`;

export const FLASH_FS = `${AIR_HEAD}${AIR_RECS}
uniform sampler2D uBaseZ;
${AIR_LOOKUP}
uniform vec4 uV;
uniform vec4 uC;
uniform vec3 uTint;       // the glow's color
uniform vec3 uTint2;      // the second color's glow
uniform vec3 uCore;       // the core's color (a flash's white)
uniform vec3 uCore2;      // the second color's core
flat in vec4 vS;
flat in vec2 vK;
flat in float vH;
in vec2 vP;
in float vZ;
in float vD;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
void main() {
  vec2 p0 = vS.xy, dv = vS.zw - p0;
  float l2 = dot(dv, dv), t = l2 > 1e-6 ? clamp(dot(vP - p0, dv) / l2, 0.0, 1.0) : 0.0, d = length(vP - (p0 + dv * t)), sc = max(uV.w, 1.0);
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec2 px = vec2(P) + 0.5;
  ivec2 r00, r10, r01, r11; vec2 f;
  raysAt(px, r00, r10, r01, r11, f);
  // (hidden behind something solid drawn nearer; the air's own depth, where its cloud is too thick to see through, is not solid: its transmittance below says how much shows)
  float dep = zDecode(texelFetch(uBaseZ, P, 0));
  if (dep * vZ > 1.0005) {
    float dx = (px.x - U_GRID3.x) / U_GRID.w, dy = -(px.y - U_GRID3.y) / U_GRID.w, ln = sqrt(1.0 + dx * dx + dy * dy);
    ivec2 rn = f.y <= 0.5 ? (f.x <= 0.5 ? r00 : r10) : (f.x <= 0.5 ? r01 : r11);
    float hf = halfOf(rn);
    bool air = hf > 0.0 && abs(dep - ln / (hf * 1000.0)) < 2e-4 * dep;
    if (!air) discard;
  }
  // the cloud before it: the march's transmittance at its distance, from the four rays round the pixel
  float T = (alongRay(r00, vD).T * (1.0 - f.x) + alongRay(r10, vD).T * f.x) * (1.0 - f.y) + (alongRay(r01, vD).T * (1.0 - f.x) + alongRay(r11, vD).T * f.x) * f.y;
  // (a bright stroke reads wider than its channel: the eye's and the lens's spread of a light far above white)
  float L = vK.x, cw = vK.y * (1.0 + 0.6 * min(L, 1.5));
  // the core: sharp, the channel itself, as much as the cloud lets through
  float core = exp(-0.5 * (d * d) / (cw * cw)) * T;
  // the glow: the air near it lit, and the cloud before it spreading it (wider and softer the thicker; a thick cloud swallows it, the march's own light taking over)
  float hw = (1.3 + 5.0 * (1.0 - T)) * (1.0 + 0.5 * (sc - 1.0)), glow = exp(-0.5 * (d * d) / (hw * hw)) * (0.4 + 0.3 * (1.0 - T)) * sqrt(T) * 1.3 / (1.0 + 0.25 * (hw - 1.3));
  vec3 c = mix(uCore, uCore2, vH) * (core * L * uC.z) + mix(uTint, uTint2, vH) * (glow * L);
  if (max(c.r, max(c.g, c.b)) < 0.002) discard;
  oColor = vec4(c, 0.0);
  oDepth = vec4(0.0);
}`;
