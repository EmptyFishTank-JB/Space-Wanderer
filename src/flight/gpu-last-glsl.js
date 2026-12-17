// The last processor-drawn parts of the flight frame on the card (GLSL ES 3.00, WebGL2): gpu-last.js's points and the cab drawn into the one GPU frame. The vertex shaders project from eye-relative meters with the camera's
// axes in uniforms and the view's size, focal length and render scale (no picture size in the text: a second eye is another set of uniforms); the cab's polygons are in the angles of the view (the reference picture's pixels
// over its focal length) and land where the processor's canvas drew them at the reference focal length.
import { REF } from './gpu-last.js';

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
export const LAST_HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
uniform sampler2D uBaseZ;
uniform vec4 uView;   // W, H, focal, the render scale
uniform vec3 uF, uR, uU;
vec2 project(vec3 d, float z) { return vec2(uView.x * 0.5 + uView.z * dot(d, uR) / z, uView.y * 0.5 - uView.z * dot(d, uU) / z); }
`;

/**
 * A point: an instanced quad. aA = place (eye-relative m), kind (0 mixed in, 1 a point that takes the depth, 2 a smudge); aB = color, alpha (a smudge: its strength); aC = size (m: a creature's, for the smudge's reach),
 * the pixel it is shifted by (x, y), how hazed it is (T). A mixed point or a point is one pixel of the render scale (the pixel the place falls in, the processor's floor); a smudge a disc whose radius is the processor's own
 * (render.js glowSmudge: at least 1.5 scale pixels, the body's width and what the haze spreads it by), tested at 1 / (z - 20 m).
 */
export const POINT_VS = `${LAST_HEAD}
layout(location = 0) in vec4 aA;
layout(location = 1) in vec4 aB;
layout(location = 2) in vec4 aC;
flat out vec4 vA;   // the center's pixel (x, y), the radius (a point: 0), the depth to test (1 / z)
flat out vec4 vB;   // color, alpha
flat out float vK;
void main() {
  float z = dot(aA.xyz, uF);
  vA = vec4(0.0); vB = vec4(0.0); vK = aA.w;
  if (z < 0.05) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }
  vec2 s = project(aA.xyz, z);
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
  if (aA.w > 1.5) {
    float S = uView.w, px = uView.z * aC.x / z, r = max(1.5 * S, px * 0.8 + S * (1.5 + 4.0 * (1.0 - aC.w)));
    vec2 lo = max(floor(s - r), 0.0), hi = min(ceil(s + r) + 1.0, uView.xy), p = mix(lo, hi, c);
    gl_Position = vec4(p / uView.xy * 2.0 - 1.0, 0.0, 1.0);
    vA = vec4(s, r, 1.0 / max(1.0, z - 20.0)); vB = aB;
    return;
  }
  vec2 pix = floor(s) + aC.yz;
  vec2 p = pix + c;
  gl_Position = vec4(p / uView.xy * 2.0 - 1.0, 0.0, 1.0);
  vA = vec4(pix + 0.5, 0.0, 1.0 / z); vB = aB;
}`;
export const POINT_FS = `${LAST_HEAD}
flat in vec4 vA;
flat in vec4 vB;
flat in float vK;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oZ;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  float bz = zDecode(texelFetch(uBaseZ, P, 0));
  if (bz > vA.w) discard;              // (something nearer stands there)
  if (vK > 1.5) {
    float q = dot(gl_FragCoord.xy - vA.xy, gl_FragCoord.xy - vA.xy) / (vA.z * vA.z);
    if (q >= 1.0) discard;
    oColor = vec4(floor(vB.rgb * vB.a * (1.0 - q) * (1.0 - q)) / 255.0, 0.0); // (added: the whole levels, as the processor's blend list keeps them)
    oZ = zEncode(bz);
    return;
  }
  if (vK > 0.5) { oColor = vec4(floor(vB.rgb + 0.5) / 255.0, 1.0); oZ = zEncode(vA.w); return; } // (a point of light: replaces the pixel and takes the depth)
  oColor = vec4(vB.rgb * vB.a / 255.0, vB.a); // (mixed: toward the color by the share, premultiplied for the frame's blender)
  oZ = zEncode(bz);
}`;

/**
 * The cab (the visor, the struts, the rover's dash): triangles in the reference picture's pixels, each vertex x, y, r, g, b, a. A vertex lands where the reference focal length would put it at the view's own focal length
 * (the picture's middle is the origin), so at the reference lens it is the processor's canvas pixel for pixel, at another lens it is where a thing in front of the eye would be. The depth pass writes the cab's own: nearer than
 * anything, so the haze, the depth of field and the air leave it alone.
 */
export const CAB_VS = `${LAST_HEAD}
uniform vec4 uRef;     // the reference focal length, the middle of the reference picture (x, y), pinned (1: the art keeps its size on the screen at any lens)
layout(location = 0) in vec2 aP;
layout(location = 1) in vec4 aC;
flat out vec4 vC;
void main() {
  float k = uRef.w > 0.5 ? uView.y / (2.0 * uRef.z) : uView.z / uRef.x; // (pinned: the screen's scale to the reference picture's, whatever the lens)
  vec2 p = uView.xy * 0.5 + (aP - uRef.yz) * k;
  gl_Position = vec4(p / uView.xy * 2.0 - 1.0, 0.0, 1.0);
  vC = aC;
}`;
export const CAB_FS = `${LAST_HEAD}
uniform int uDepth;
flat in vec4 vC;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oZ;
void main() {
  if (uDepth == 1) { if (vC.a < 0.5) discard; oColor = vec4(0.0); oZ = zEncode(${f(1000)}); return; }
  oColor = vec4(vC.rgb * vC.a, vC.a);
  oZ = vec4(0.0);
}`;
/** An image on the cab (the rover's aft camera): a rectangle of the reference picture, its texels as they are (nearest). */
export const CABIMG_VS = `${LAST_HEAD}
uniform vec4 uRef;
uniform vec4 uRect;    // x, y, w, h (reference pixels)
out vec2 vUV;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
  float k = uRef.w > 0.5 ? uView.y / (2.0 * uRef.z) : uView.z / uRef.x;
  vec2 p = uView.xy * 0.5 + (uRect.xy + uRect.zw * c - uRef.yz) * k;
  gl_Position = vec4(p / uView.xy * 2.0 - 1.0, 0.0, 1.0);
  vUV = c;
}`;
export const CABIMG_FS = `${LAST_HEAD}
uniform sampler2D uImg;
uniform int uDepth;
in vec2 vUV;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oZ;
void main() {
  if (uDepth == 1) { oColor = vec4(0.0); oZ = zEncode(${f(1000)}); return; }
  oColor = vec4(texture(uImg, vUV).rgb, 1.0);
  oZ = vec4(0.0);
}`;
export const REF_VIEW = REF;
