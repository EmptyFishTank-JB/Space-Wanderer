// The cloud map's shader (gas giants stage 4; gpu-cloudmap.js): the giant's face shader's own functions (gpu-giant-glsl.js: the same streamlines, vortices, cat's eyes, noise,
// colors, the card's storms: giant-storm.js), run for the places of a tangent square instead of the pixels of a ball. Out: the color before it is lit (rgb, 0..1) and the cloud tops' height (a, in units of the
// giant's layer scale k, km at Mavis 1102): bright zones piled high and dark belts sunk (the bands as decks at different heights), the billows, a storm's puffs towering, an
// anticyclone's dome raised and a dark spot's hollow sunk, the cat's eyes rolled up.
import { GIANT_FS, GIANT_VS } from './gpu-giant-glsl.js';

export const MAP_VS = GIANT_VS;
const head = GIANT_FS.slice(0, GIANT_FS.indexOf('void main()'));
export const MAP_FS = `${head}uniform vec4 uM[4]; // the square: [its middle's direction, half km], [east, R], [north, km a texel], [its texels, the deck's and the edge's lightness]
void main() {
  vec4 geo = uG[H_GEO], fld = uG[H_FLD];
  gR = geo.x; gRelX = geo.y; gNrm = geo.z; gMer = geo.w;
  gKh = fld.x; gK = fld.y; gSeed = int(fld.z); gGp = 1.0; gScale = 1.0; gFocal = 200.0;
  gLook = uG[H_LOOK];
  vec4 pal = uG[H_PAL], pol = uG[H_POL];
  gChi0 = pal.x; gISpan = pal.y; gSPol0 = pal.z; gSPol1 = pal.w; gPolN = pol.x; gPolS = pol.y; gKhT = pol.z;
  gNV = int(uG[H_EDGE].w); gNC = int(uG[H_TROUGH].w);
  vec2 q = (gl_FragCoord.xy / uM[3].x * 2.0 - 1.0) * uM[0].w;
  vec2 dv = q / uM[1].w;
  vec3 bv = normalize(uM[0].xyz * sqrt(max(0.0, 1.0 - dot(dv, dv))) + uM[1].xyz * dv.x + uM[2].xyz * dv.y);
  float texel = uM[2].w;
  Cn c = corner(bv, texel, true);
  float gxs = dFdx(c.chi), gys = dFdy(c.chi), fw = max(max(abs(gxs), abs(gys)), texel * 0.25);
  vec3 rgb; float glow, ridge;
  // (sw, the km of chi a texel spans, then the texel's km as the footprint: compose's arguments as the face passes them since the ripples work added sw; the map's call had been
  // left with the old five, so it failed to build on every backend and the air was marched without the map)
  compose(c, bv, fw, abs(gxs) + abs(gys), texel, rgb, glow, ridge);
  float lum = dot(rgb, vec3(0.3, 0.5, 0.2)) / 255.0, lo = uM[3].y * 0.55;
  float bright = clamp01((lum - lo) / max(0.05, uM[3].z - lo));
  float h = (bright - 0.45) * 11.0 + clamp(c.bill, -1.0, 1.0) * 3.5 + c.wall * 10.0 + c.pf * 10.0 + c.dome * 4.0 * sign(stormDomeK(c.near >= 0 ? stormP(c.near).x : 0.0)) - c.eye * 9.0 + c.kh * 3.0;
  oColor = vec4(clamp(rgb / 255.0, 0.0, 1.0), clamp(h, -9.0, 16.0));
  oDepth = vec4(0.0);
}`;
