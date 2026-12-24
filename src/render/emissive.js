// How much brighter than paint the game's light sources are, on the float frame (docs/float-frame/README.md): multipliers on LINEAR light (1 is diffuse white), applied by
// the passes that draw them when the frame is 'hdr' (frame.js colorMode) and only then, so a byte frame is as it was. The float frame spec's starting table
// (claude_review/Space-Wanderer_Grok_Bot_Float_Frame_Spec_2026-12-21.md §3.3: star 12, glare 3, lamp 3, beacon 4, screen 1.2) was tried and turned down: at 320 x 180 a
// boost over 2 makes colored lamps and the reactor's blue go white, washes a lit hall out and widens the star's white disc (before and after shots). The star's face
// is left at its paint (12 turns it flat white, granules and all). All for the owner's review.
export const EMISSIVE = {
  glare: 2,    // the middle of the star's glare (gpu-overlays-glsl.js GLOW_FS)
  lamp: 1.4,   // a lit lamp polygon (gpu-models-glsl.js): the Beetle's switched lamps, thruster glows, sparkles
  beacon: 2.5, // a lit beacon or navigation light
  screen: 1,   // a cockpit's screen and its HUD panels: left at their paint (any boost doubled the glow round the HUD's text and dimmed its reading)
};
/** A linear multiplier as the factor on the frame's gamma-encoded value. */
export const inGamma = (k) => Math.pow(k, 1 / 2.2);
/** The factor for a kind on a frame: 1 on a byte frame. */
export const emissiveFor = (kind, hdr) => (hdr ? inGamma(EMISSIVE[kind]) : 1);
