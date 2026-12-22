// The city's weather on the card, shared by its passes (city, life, streets, smoke): ONE small block of GLSL (the fog, the low cloud that swallows the towers' tops, the daylight dimmed and grayed under
// overcast) and the few uniforms that feed it, from the frame's conditions (src/city/conditions.js, `hand.cond` and `hand.look` from site.js cityHand). Nothing else: no extra pass, no texture, no readback.
// uWxA: fog density a meter, the cloud base (m over the port), how cloudy (0..1), the daylight's dimming share. uWxC: the fog's color and (w) the lightning's flash. uWxB: wet streets (0..1), gray (the daylight's desaturation), wind (0..1), day (0..1).
// uWxW: the wind's direction in the port's frame (x, y) and the clock (s), rain (0..1).
import { swayClock } from './card-time.js';
export const WX_DECL = `
uniform vec4 uWxA; uniform vec4 uWxC; uniform vec4 uWxB; uniform vec4 uWxW;`;
export const WX_FN = `
vec3 wxApply(vec3 col, float dist, float h) {
  float L = dot(col, vec3(0.3, 0.55, 0.15));
  col = mix(col, vec3(L), uWxB.y);
  col *= 1.0 - uWxA.w * uWxB.w;
  float f = 1.0 - exp(-dist * uWxA.x);
  float hc = smoothstep(uWxA.y, uWxA.y + 80.0, h) * uWxA.z * (1.0 - exp(-dist * 0.004 - 0.35));
  f = clamp(f + (1.0 - f) * hc, 0.0, 0.97);
  col = mix(col, uWxC.rgb + vec3(0.35, 0.4, 0.55) * uWxC.a, f);
  return col + vec3(0.26, 0.3, 0.42) * uWxC.a * (1.0 - f);
}`;
/** The wet road's look (the city's and the streets' fragment shaders, which both have `uniform vec3 uNeon[5]`): the neon of the signs and the lamps' glow smeared along the road (the view's vertical, no reflection pass), the sky's sheen far off. across: m from the road's middle (-9..9), along: m. */
export const WX_SMEAR = `
float wxh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 wxSmear(float across, float along, float night, float day, float wet, float dist) {
  vec3 sm = vec3(0.0);
  for (int k = 0; k < 2; k++) {
    float sc = k == 0 ? 1.3 : 2.1, c = floor(across / sc), seg = floor((along + float(k) * 9.0) / (k == 0 ? 23.0 : 14.0));
    float h1 = wxh(vec2(c * 3.0 + float(k), seg)), h2 = wxh(vec2(seg, c + 17.0 * float(k)));
    float w = smoothstep(0.5, 0.12, abs(fract(across / sc) - 0.5)), al = 0.5 + 0.5 * sin(along * 0.33 + h2 * 6.28);
    sm += uNeon[int(h2 * 4.99)] * step(0.68, h1) * w * al * (k == 0 ? 0.75 : 0.55);
  }
  float e = abs(across) / 9.0, lampA = smoothstep(0.45, 0.85, e) * smoothstep(0.5, 0.15, abs(fract(across / 1.6) - 0.5)) * (0.45 + 0.55 * sin(along * 0.28 + 1.0 + 4.0 * wxh(vec2(floor(along / 22.0), 3.0))));
  sm += vec3(1.0, 0.72, 0.38) * lampA * 0.7;
  return sm * night * wet * (0.55 + 0.45 * smoothstep(8.0, 60.0, dist)) + vec3(0.2, 0.24, 0.3) * day * wet * (0.1 + 0.6 * smoothstep(12.0, 200.0, dist));
}`;
export const WX_NAMES = ['uWxA', 'uWxC', 'uWxB', 'uWxW'];
export const wxLocs = (gl, p) => Object.fromEntries(WX_NAMES.map((n) => [n, gl.getUniformLocation(p, n)]));
const CLEAR = { dens: 0.00004, base: 9999, cloudy: 0, dim: 1, gray: 0, col: [0.5, 0.55, 0.6], wet: 0, wind: 0.1, rain: 0 };
/** The hand's conditions as the uniforms (the program must be in use). `o.wind`: the wind's direction [x, y]. */
export function wxBind(gl, u, hand, o = {}) {
  const L = hand.look || CLEAR, c = hand.cond || {}, day = Math.min(1, Math.max(0, (hand.sunEl + 0.06) / 0.28)), w = o.windDir || hand.windDir || [0.8, 0.6];
  if (u.uWxA) gl.uniform4f(u.uWxA, L.dens, L.base, L.cloudy, 1 - L.dim);
  if (u.uWxC) gl.uniform4f(u.uWxC, L.col[0], L.col[1], L.col[2], c.flash || 0);
  if (u.uWxB) gl.uniform4f(u.uWxB, c.wet ?? L.wet ?? 0, L.gray * day, c.wind ?? L.wind, day);
  if (u.uWxW) gl.uniform4f(u.uWxW, w[0], w[1], swayClock(hand.time || 0), c.rain ?? 0);
}
