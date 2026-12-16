// GPU stage 5c: the flight frame's leftovers on the card, their shaders. Each is a pass over the whole picture of the shared frame (post-gl.js framePass:
// the newest slot read, the other written), a line-by-line port of the processor's drawer (src/flight/render.js), so a frame that has one of them
// still needs no readback:
//   beltHaze   render.js beltHaze: the dust among a belt's or a ring's rocks glowing toward the star, added over everything drawn
//   spotlight  render.js spotlight: one craft light's beam on everything in the depth buffer (a pass a light: each light adds to what the one before left)
//   jets       render.js neutronDraw: a neutron star's jets (a soft disc a step along each, in the order the processor draws them), its glow, its hard point
// The picture's pixels are bytes; every sum here is made on whole levels (the processor's `pack` truncates, a byte array rounds) and stored by the card's
// own rounding, so the result is the processor's to within a level or two. Nothing here knows the picture's size: it is read from the frame (textureSize),
// and the focal length is a uniform (the render scale and the field of view change it).
//
// Importable in Node: nothing runs on load. The prelude pieces (HEAD, PRE, OUT) are post-gl.js's own, handed in so the programs are built the way its are.
import { GLSL_LIGHT } from '../../flight/lighting.js';

/** The ordered dither's table (lighting.js bayer), as GLSL. */
const BAYER_GLSL = `
const int BAY[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
float bayerAt(ivec2 p) { return (float(BAY[((p.y & 3) << 2) | (p.x & 3)]) + 0.5) / 16.0 - 0.5; }
`;

/** The programs' fragment sources, by name. head, pre, out: post-gl.js's HEAD and PRE, and its OUT(expr). */
export function leftoverShaders(head, pre, out) {
  return {
    // render.js beltHaze: toward the star, the more the thicker the dust and the further the eye's ray runs through it (to what's drawn there, or the reach)
    beltHaze: `${head}
uniform vec4 uL; // the star's direction in the camera's axes (forward, right, up), the focal length
uniform vec4 uK; // the strength (the belt's K times its density), the reach, g, 1 + g g
uniform vec3 uC; // the dust's color
void main() {${pre}
  vec3 c = floor(base.rgb * 255.0 + 0.5);
  float dx = (float(P.x) + 0.5 - float(N.x) * 0.5) / uL.w, dy = -(float(P.y) + 0.5 - float(N.y) * 0.5) / uL.w;
  float cT = (uL.x + uL.y * dx + uL.z * dy) / sqrt(1.0 + dx * dx + dy * dy);
  if (cT >= 0.2) {
    float z = bz > 0.0 ? min(uK.y, 1.0 / (bz * 1000.0)) : uK.y;
    float gl = uK.x * (1.0 - exp(-z / (uK.y / 3.0))) * (pow(uK.w / (uK.w - 2.0 * uK.z * cT), 1.5) - 1.0);
    if (gl >= 0.002) c += uC * gl;
  }
  ${out('c')}
}`,
    // render.js spotlight, one light: lit by its distance from the lamp, how far off the beam's axis, and which way the surface faces (from the depth beside it)
    spotlight: `${head}
${GLSL_LIGHT}
${BAYER_GLSL}
uniform vec4 uS; // range, the nearest depth it reaches, the cosine of its outer angle, of its inner
uniform vec4 uP; // the lamp's place (meters, in the camera's axes), its strength
uniform vec3 uD; // its aim
uniform vec3 uT; // its tint
uniform float uF; // the focal length
vec3 atP(ivec2 p, float z) {
  vec2 n = vec2(textureSize(uBase, 0));
  return vec3((float(p.x) + 0.5 - n.x * 0.5) / uF * z, (n.y * 0.5 - float(p.y) - 0.5) / uF * z, z);
}
void main() {${pre}
  vec3 c = floor(base.rgb * 255.0 + 0.5);
  float iz = bz;
  if (iz > uS.y) {
    vec3 Q = atP(P, 1.0 / iz), v = Q - uP.xyz;
    float dl = length(v);
    if (dl <= uS.x && dl >= 0.5) {
      float cs = dot(v, uD) / dl;
      if (cs > uS.z) {
        float cone = lsCone(cs, uS.z, uS.w), face = 0.6;
        ivec2 qx = ivec2(P.x + 1 < N.x ? P.x + 1 : P.x - 1, P.y), qy = ivec2(P.x, P.y + 1 < N.y ? P.y + 1 : P.y - 1);
        float izx = zDecode(texelFetch(uBaseZ, qx, 0)), izy = zDecode(texelFetch(uBaseZ, qy, 0));
        if (izx > 0.0 && izy > 0.0 && abs(izx - iz) < iz * 0.08 && abs(izy - iz) < iz * 0.08) {
          vec3 Px = atP(qx, 1.0 / izx), Py = atP(qy, 1.0 / izy);
          vec3 n = cross(Px - Q, Py - Q);
          float nl = length(n);
          n /= nl > 0.0 ? nl : 1.0;
          if (dot(n, Q) > 0.0) n = -n; // toward the eye
          face = 0.25 + 0.75 * clamp(-dot(n, v) / dl, 0.0, 1.0);
        }
        float s = uP.w * cone * lsRange(dl, uS.x, 0.3) * face;
        if (s >= 0.0015) {
          float lum = (c.r * 0.3 + c.g * 0.59 + c.b * 0.11) / 255.0, g = s * (1.0 - lum) * (1.0 - lum), bd = bayerAt(P);
          c += vec3(g * (uT.r + c.r * 1.6) + bd, g * (uT.g + c.g * 1.6) + bd, g * (uT.b + c.b * 1.5) + bd);
        }
      }
    }
  }
  ${out('c')}
}`,
    // render.js neutronDraw: the jets' clouds in the order they're drawn (each added where its depth is no nearer than the cloud's, the whole level kept), the star's
    // glow (on the sky only), and the star's one hard white pixel (whatever's there)
    jets: `${head}
uniform ivec2 uN; // how many clouds, and whether the star is in front of the eye (its glow and point)
uniform ivec2 uSt; // the point's pixel (-1 where it is off the picture)
uniform vec3 uJc; // the jets' color
uniform vec3 uGc; // the glow's color
uniform vec4 uGl; // the glow's middle, radius, strength
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec4 base = texelFetch(uBase, P, 0);
  float bz = zDecode(texelFetch(uBaseZ, P, 0));
  vec3 c = floor(base.rgb * 255.0 + 0.5);
  float alpha = base.a;
  vec2 f = vec2(P);
  for (int i = 0; i < uN.x; i++) {
    vec4 d = texelFetch(uA, ivec2(i, 0), 0);
    float iz = texelFetch(uA, ivec2(i, 1), 0).r;
    vec2 dd = (f - d.xy) / d.z;
    float q = dot(dd, dd);
    if (q >= 1.0 || bz > iz) continue;
    float w = (1.0 - q) * (1.0 - q) * d.w;
    c = clamp(floor(c + uJc * w), 0.0, 255.0);
    alpha = 1.0;
  }
  if (uN.y == 1) {
    vec2 dd = (f - uGl.xy) / uGl.z;
    float q = dot(dd, dd);
    if (q < 1.0 && bz <= 0.0) {
      float w = (1.0 - q) * (1.0 - q) * uGl.w;
      c = clamp(floor(c + uGc * w), 0.0, 255.0);
      alpha = 1.0;
    }
    if (P == uSt) { c = vec3(255.0); alpha = 1.0; }
  }
  oColor = vec4(c / 255.0, alpha);
  oDepth = zEncode(bz);
}`,
  };
}
