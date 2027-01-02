// The 3D lightning's pass on the card (docs/lightning/): each lit stretch of a flash's channel (lightning3d.js packFlashes: camera meters) a ribbon facing the camera, drawn
// additively over the frame after the air is laid on. A ribbon is never thinner than a pixel; its core is the channel (white, above white on a float frame, so the glare pass
// blooms it), its glow round it the light scattered in the air near it. Seen through cloud it is dimmed by the march's own transmittance at its distance (the four rays round
// the pixel, gpu-air-glsl.js alongRay), and its glow widens and softens the more cloud lies before it (the lampshade); behind something solid drawn nearer, it is hidden.
// The same pass draws the sprites and elves over the big flashes (tle3d.js), a second draw from row uOff on: their cores colored (uCore, uCore2), not white, and a piece
// whose half-width comes negative is the second color's (a sprite's pink tops).
//
// (2027-01-02, the owner's "little bright dots" where the channel changes direction) Each piece now knows the pieces before and after it (ribbon-rows.js), and keeps only its
// side of each joint's bisector: the pieces of a channel tile it, so the added light is as bright through a kink as along a piece (it was two round caps overlapping there:
// twice as bright, over the glare's threshold, a cross on every kink). The light and width run smoothly from one end to the other, so no joint steps either; a chain's own
// ends stay round. Two draws (uMode): the cores on the finest pieces, the glows on coarser ones (the scattered light does not follow the ~10 m kinks, and a wide glow's cut
// at a short piece's bisectors would cross its neighbors'). A channel inside cloud keeps little of its core (the cloud before it takes it, as T^1.5) and its glow spreads wide:
// crisp only in clear air (that and the glow's width by current and light are the research's look, uLook.x; the classic keeps the old core and glow). The cloud's transmittance before it is worked out at each piece's ends in the vertex shader (four rays' records searched: the pass's dearest part,
// once a piece now instead of at every pixel of its glow).
import { AIR_HEAD, AIR_RECS, AIR_LOOKUP } from './gpu-air-glsl.js';

const GLOW_W = `
// the glow's half-width (px) for the cloud's transmittance T before it, its current (the core's width over a pixel's, 1..3) and light L, at pixel scale sc: wider the more
// cloud spreads it, a little wider for a strong current and a bright stroke, never over uC.w
float glowW(float T, float cur, float L, float sc) { return min((1.3 + 4.5 * (1.0 - T)) * (0.85 + 0.15 * cur) * (0.8 + 0.2 * min(sqrt(L), 1.5)), uC.w) * (1.0 + 0.5 * (sc - 1.0)); }
`;

export const FLASH_VS = `${AIR_HEAD}${AIR_RECS}${AIR_LOOKUP}
uniform sampler2D uSeg;   // (n x 5 RGBA32F) a x y z (camera m), half-width at a (m); b x y z, light at b; the point before a, light at a; the point after b, warmth; half-width at b
uniform vec4 uV;          // the frame's width, height, the focal length (px), the pixel scale (the picture's width over 320)
uniform vec4 uC;          // the picture's middle x y, the core's gain, the glow's widest (px at 320)
uniform int uOff;         // the first row this draw reads
uniform int uMode;        // 0 the cores, 1 the glows
uniform vec4 uLook;       // 1 the research's look (lightning3d.js BOLT.real), 0 the classic; the far channel's dimmest
flat out vec4 vS;         // the piece's ends on the picture (px)
flat out vec4 vM;         // its joints' bisectors (the normal at a, the normal at b; zero where a chain ends: a round end)
flat out vec4 vK;         // its light at a, at b, its core's half-width at a, at b (px)
flat out vec2 vH;         // its color: 0 the first, 1 the second; its warmth
flat out vec2 vT;         // the cloud's transmittance before each end (the march's, at its distance: worked out here, once a piece, not at every pixel)
out vec2 vP;              // this corner (px)
out float vZ;             // camera depth (m)
${GLOW_W}
vec2 toPx(vec3 p, float F) { return vec2(uC.x + F * p.x / p.z, uC.y - F * p.y / p.z); }
// (the march's transmittance at d km along the rays round the picture's point px, as the air's own over pass reads it)
float cloudT(vec2 px, float d) {
  ivec2 r00, r10, r01, r11; vec2 f;
  raysAt(clamp(px, vec2(0.5), uV.xy - 0.5), r00, r10, r01, r11, f);
  return (alongRay(r00, d).T * (1.0 - f.x) + alongRay(r10, d).T * f.x) * (1.0 - f.y) + (alongRay(r01, d).T * (1.0 - f.x) + alongRay(r11, d).T * f.x) * f.y;
}
void main() {
  int row = gl_InstanceID + uOff;
  vec4 a = texelFetch(uSeg, ivec2(row, 0), 0), b = texelFetch(uSeg, ivec2(row, 1), 0), pv = texelFetch(uSeg, ivec2(row, 2), 0), nx = texelFetch(uSeg, ivec2(row, 3), 0), e2 = texelFetch(uSeg, ivec2(row, 4), 0);
  vH = vec2(a.w < 0.0 ? 1.0 : 0.0, nx.w); a.w = abs(a.w);
  vec3 p0 = a.xyz, p1 = b.xyz;
  const float near = 2.0;
  vS = vec4(0.0); vM = vec4(0.0); vK = vec4(0.0); vT = vec2(1.0); vP = vec2(0.0); vZ = 1.0;
  if (p0.z < near && p1.z < near) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }
  bool hasP = distance(pv.xyz, p0) > 1e-4 && pv.z >= near && p0.z >= near, hasN = distance(nx.xyz, p1) > 1e-4 && nx.z >= near && p1.z >= near;
  if (p0.z < near) p0 = mix(p1, p0, (p1.z - near) / (p1.z - p0.z));
  if (p1.z < near) p1 = mix(p0, p1, (p0.z - near) / (p0.z - p1.z));
  float F = uV.z, sc = max(uV.w, 1.0);
  vec2 s0 = toPx(p0, F), s1 = toPx(p1, F), dv = s1 - s0;
  float len = length(dv);
  vec2 dir = len > 1e-4 ? dv / len : vec2(1.0, 0.0), nrm = vec2(-dir.y, dir.x);
  // (the joints' bisectors: the same numbers the piece on the other side works out, so the two keep exactly complementary halves; a turn near 180 degrees cut square)
  vec2 m0 = vec2(0.0), m1 = vec2(0.0);
  if (hasP) { vec2 sp = toPx(pv.xyz, F), dp = s0 - sp; float lp = length(dp); vec2 h = (lp > 1e-4 ? dp / lp : dir) + dir; m0 = length(h) > 0.2 ? normalize(h) : dir; }
  if (hasN) { vec2 sn = toPx(nx.xyz, F), dn = sn - s1; float ln = length(dn); vec2 h = dir + (ln > 1e-4 ? dn / ln : dir); m1 = length(h) > 0.2 ? normalize(h) : dir; }
  // (the core: the channel's glowing sheath, a pixel at least)
  float mn = 0.55 * (1.0 + 0.5 * (sc - 1.0)), c0 = max(F * a.w / p0.z, mn), c1 = max(F * e2.x / p1.z, mn);
  float lmax = max(pv.w, b.w), cw = max(c0, c1) * (1.0 + 0.6 * min(lmax, 1.5));
  // (the cloud before each end, and so how wide its glow spreads: the quad only as wide as that; uC.w the widest, inside thick cloud)
  vT = vec2(cloudT(s0, length(p0) * 0.001), cloudT(s1, length(p1) * 0.001));
  float pad = uMode == 0 ? 3.0 * cw + 1.0 : uLook.x > 0.5 ? 2.6 * glowW(min(vT.x, vT.y), 3.0, max(lmax, 0.0), sc) + 1.0 : uC.w * (1.0 + 0.5 * (sc - 1.0)) + cw; // (classic: the old quad, the glow cut at its edge)
  int id = gl_VertexID % 6;
  vec2 uv = vec2((id == 1 || id == 4 || id == 5) ? 1.0 : 0.0, (id == 2 || id == 3 || id == 5) ? 1.0 : 0.0);
  vec2 q = s0 - dir * pad + dir * (len + 2.0 * pad) * uv.x + nrm * pad * (uv.y * 2.0 - 1.0);
  vec3 pc = mix(p0, p1, clamp(uv.x, 0.0, 1.0));
  // (a far channel a little fainter, as a line far under a pixel is; the research's look not much (0.55): its light is far over white, so even a sliver of a pixel still blazes)
  float far = clamp(2.5 / max(length(pc) * 0.001, 0.1), uLook.y, 1.0);
  vS = vec4(s0, s1); vM = vec4(m0, m1);
  vK = vec4(pv.w * far, b.w * far, c0, c1);
  vP = q; vZ = pc.z;
  gl_Position = vec4(q.x / uV.x * 2.0 - 1.0, q.y / uV.y * 2.0 - 1.0, 0.0, 1.0);
}`;

export const FLASH_FS = `${AIR_HEAD}${AIR_RECS}
uniform sampler2D uBaseZ;
${AIR_LOOKUP}
uniform vec4 uV;
uniform vec4 uC;
uniform int uMode;
uniform vec4 uLook;
uniform vec3 uTint;       // the glow's color
uniform vec3 uTint2;      // the second color's glow
uniform vec3 uCore;       // the core's color (a flash's white)
uniform vec3 uCore2;      // the second color's core
uniform vec3 uWarmCore;   // the cooling channel's core (warmth 1)
uniform vec3 uWarmTint;   // and its glow
${GLOW_W}
flat in vec4 vS;
flat in vec4 vM;
flat in vec4 vK;
flat in vec2 vH;
flat in vec2 vT;
in vec2 vP;
in float vZ;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
void main() {
  vec2 p0 = vS.xy, p1 = vS.zw, dv = p1 - p0;
  // (only this piece's side of each joint: the neighbor draws the rest)
  if (dot(vM.xy, vM.xy) > 0.0 && dot(vP - p0, vM.xy) < 0.0) discard;
  if (dot(vM.zw, vM.zw) > 0.0 && dot(vP - p1, vM.zw) >= 0.0) discard;
  float l2 = dot(dv, dv), t = l2 > 1e-6 ? clamp(dot(vP - p0, dv) / l2, 0.0, 1.0) : 0.0, d = length(vP - (p0 + dv * t)), sc = max(uV.w, 1.0);
  float L = mix(vK.x, vK.y, t), cw = mix(vK.z, vK.w, t) * (1.0 + 0.6 * min(L, 1.5));
  // (past the profile's reach: nothing to add, before the costly lookups)
  bool real = uLook.x > 0.5;
  float T = mix(vT.x, vT.y, t), cur = clamp(mix(vK.z, vK.w, t) / max(0.55 * (1.0 + 0.5 * (sc - 1.0)), 1e-3), 1.0, 3.0);
  float hw = real ? glowW(T, cur, L, sc) : (1.3 + 5.0 * (1.0 - T)) * (1.0 + 0.5 * (sc - 1.0)); // (classic: the old glow's width)
  if (d > (uMode == 0 ? 3.0 * cw : real ? 2.6 * hw : uC.w * (1.0 + 0.5 * (sc - 1.0)) + cw)) discard;
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec2 px = vec2(P) + 0.5;
  // (hidden behind something solid drawn nearer; the air's own depth, where its cloud is too thick to see through, is not solid: its transmittance below says how much shows)
  float dep = zDecode(texelFetch(uBaseZ, P, 0));
  if (dep * vZ > 1.0005) {
    float dx = (px.x - U_GRID3.x) / U_GRID.w, dy = -(px.y - U_GRID3.y) / U_GRID.w, ln = sqrt(1.0 + dx * dx + dy * dy);
    ivec2 r00, r10, r01, r11; vec2 f;
    raysAt(px, r00, r10, r01, r11, f);
    ivec2 rn = f.y <= 0.5 ? (f.x <= 0.5 ? r00 : r10) : (f.x <= 0.5 ? r01 : r11);
    float hf = halfOf(rn);
    bool air = hf > 0.0 && abs(dep - ln / (hf * 1000.0)) < 2e-4 * dep;
    if (!air) discard;
  }
  // (T: the cloud before it, the march's transmittance at its distance, at its ends (vertex shader: the rays are blocks apart, so it changes little along a few pixels))
  vec3 c;
  if (uMode == 0) {
    // the core: sharp, the channel itself, as much as the cloud lets through (inside cloud little of it: the cloud's scattering takes the sharp line first)
    // (a bright stroke reads wider than its channel: the eye's and the lens's spread of a light far above white)
    float core = exp(-0.5 * (d * d) / (cw * cw)) * T * (real ? sqrt(T) : 1.0);
    c = mix(mix(uCore, uCore2, vH.x), uWarmCore, vH.y) * (core * L * uC.z);
  } else {
    // the glow: the air near it lit, and the cloud before it spreading it (wider and softer the thicker; a thick cloud swallows it, the march's own light taking over);
    // wider for a strong current (the struck path's) than a thin branch's
    float glow = exp(-0.5 * (d * d) / (hw * hw)) * (0.4 + 0.3 * (1.0 - T)) * sqrt(T) * 1.3 / (1.0 + 0.25 * (hw - 1.3));
    c = mix(mix(uTint, uTint2, vH.x), uWarmTint, vH.y) * (glow * L);
  }
  if (max(c.r, max(c.g, c.b)) < 0.002) discard;
  oColor = vec4(c, 0.0);
  oDepth = vec4(0.0);
}`;
