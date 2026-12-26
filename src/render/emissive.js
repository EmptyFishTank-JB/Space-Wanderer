// How much brighter than paint the game's light sources are, on the float frame (docs/float-frame/README.md): multipliers on LINEAR light (1 is diffuse white), applied by
// the passes that draw them when the frame is 'hdr' (frame.js colorMode) and only then, so a byte frame is as it was. The float frame spec's starting table
// (claude_review/Space-Wanderer_Grok_Bot_Float_Frame_Spec_2026-12-21.md §3.3: star 12, glare 3, lamp 3, beacon 4, screen 1.2) was tried and turned down: at 320 x 180 a
// boost over 2 makes colored lamps and the reactor's blue go white, washes a lit hall out and widens the star's white disc (before and after shots). The star's face
// is left at its paint (12 turns it flat white, granules and all). All for the owner's review.
// Phase 2 (hdr-look.js): the star's face and its far point are brighter than paint too, now that the glare is made of the light over white and the eye stops down for a star
// that fills the view (where its granules come back); EMISSIVE_P1 is phase 1's table, used where hdr-look.js HDR_LOOK.look is off (the before pictures).
import { HDR_LOOK } from './hdr-look.js';
export const EMISSIVE = {
  star: 1.8,   // a star's face (gpu-worlds-glsl.js starColor, by uStar): its middle over white, its limb under (the limb darkening keeps it a disc, not a flat white coin)
  point: 4,    // a star too far to be a disc, drawn as a white point (gpu-worlds-glsl.js speck): the glare's cross is made of it
  glare: 2,    // the middle of the star's glare (gpu-overlays-glsl.js GLOW_FS)
  lamp: 1.4,   // a lit lamp polygon (gpu-models-glsl.js): the Beetle's switched lamps, thruster glows, sparkles
  beacon: 2.5, // a lit beacon or navigation light
  station: 1.6, // a station's own lit lamps (its hull's lights, the hall's strips): phase 1 left them at paint; the glare (light over white only) now carries them, at a hall's strips' cost checked by shots
  screen: 1,   // a cockpit's screen and its HUD panels: left at their paint (any boost doubled the glow round the HUD's text and dimmed its reading)
};
/** Phase 1's numbers (docs/float-frame/README.md): the star's face and point and the station's lamps at their paint. */
export const EMISSIVE_P1 = { ...EMISSIVE, star: 1, point: 1, station: 1 };
/** A linear multiplier as the factor on the frame's gamma-encoded value. */
export const inGamma = (k) => Math.pow(k, 1 / 2.2);
/** The factor for a kind on a frame: 1 on a byte frame. */
export const emissiveFor = (kind, hdr) => (hdr ? inGamma((HDR_LOOK.look ? EMISSIVE : EMISSIVE_P1)[kind]) : 1);
