// Stage 5's look on the card (terrain version 3, card only; no height changes): the height pass leaves two marks a vertex (rivers.js applyRivers: water where a channel is cut down to its bed, a dry
// bed where a dry world's or an arid land's channel runs), and the pixel shades them. The water is drawn on the carved channel itself (the sea's own passes draw only at the sea's level, so a river's
// surface, which stands above it, is the channel's bed made to look wet): dark and a little blue-green, the sky's color laid over it at a grazing look, flat (its normal the ground's up) and smooth (the
// sun's glint on it, through the materials' sheen). A dry bed is paler, sandy gravel. GLSL for gpu-terrain-glsl.js TERRAIN_FS (it uses its noise values and uG).
export const RIV_LOOK_LIB = `
struct RivShade { vec3 c; vec3 n; float rough; };
RivShade riverShade(vec3 c, vec3 nP, vec2 m, vec3 dd, float foot, float n16, float n64, float n256) {
  RivShade r; r.c = c; r.n = nP; r.rough = 1.0;
  float dy = clamp(m.y, 0.0, 1.0);
  if (dy > 0.0) {
    float lum = dot(c, vec3(0.299, 0.587, 0.114));
    vec3 gravel = mix(vec3(lum), c, 0.45) * 1.18 + vec3(14.0, 12.0, 8.0);
    r.c = mix(r.c, gravel * (0.9 + 0.2 * (n16 - 0.5) + 0.15 * (n64 - 0.5)), dy * 0.6);
  }
  float w = clamp(m.x, 0.0, 1.0);
  if (w > 0.0) {
    vec3 sky = uG[SH_AER1].w > 0.0 ? uG[SH_AER1].xyz : vec3(90.0, 110.0, 130.0);
    vec3 water = mix(vec3(34.0, 52.0, 58.0), sky * 0.5, 0.25) * (0.94 + 0.08 * (n256 - 0.5));
    // (the bank: wet, darker ground before the water itself)
    r.c = mix(r.c, r.c * 0.72, smoothstep(0.0, 0.35, w));
    float k = smoothstep(0.25, 0.75, w);
    r.c = mix(r.c, water, k);
    r.n = normalize(mix(nP, dd, k));
    r.rough = mix(1.0, 0.06, k);
  }
  return r;
}
`;
