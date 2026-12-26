// Stage 4's look on the card (terrain version 3, card only; no height changes): the height pass leaves two marks a vertex (impacts.js applyImpacts: bright for a young crater's rays and fresh
// ejecta, dark for the maria, lava plains, lava channels and cinders), and the pixel shades the ground's color with them: the rays and blankets pale and a little blue-white (fresh, unweathered
// rock), the basalt dark and gray with a faint blue, mottled at the scales a pixel can show. GLSL for gpu-terrain-glsl.js TERRAIN_FS (it uses its lnoise values).
export const IMP_LOOK_LIB = `
vec3 impactShade(vec3 c, vec2 m, vec3 loc, vec3 K, float foot, float n16, float n64, float n256) {
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  // the dark: basalt, its own mottle, only partly the map's color
  float dk = clamp(m.y, 0.0, 1.0);
  if (dk > 0.0) {
    vec3 basalt = vec3(lum) * vec3(0.5, 0.51, 0.55) * (0.9 + 0.22 * (n64 - 0.5) + 0.14 * (n256 - 0.5));
    c = mix(c, mix(basalt, c * 0.6, 0.3), dk * 0.7);
  }
  // the bright: rays and fresh blankets, streaky where a pixel can show it
  float br = clamp(m.x, 0.0, 1.0);
  if (br > 0.0) {
    float st = 0.75 + 0.5 * (n16 - 0.5) * smoothstep(foot * 1.5, foot * 5.0, 16.0) + 0.3 * (n64 - 0.5);
    c = mix(c, c * 1.35 + vec3(30.0, 31.0, 34.0), br * 0.55 * st);
  }
  return c;
}
`;
