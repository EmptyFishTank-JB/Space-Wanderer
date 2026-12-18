// A city's colors: a palette a world (or a faction's colony): the colors of its lit windows, its neon (trims, signs, crowns) and its
// walls by day. Tamsin's is its own: amber and warm white windows, pink and teal neon. Colors are 0..1 RGB.
const c = (r, g, b) => [r / 255, g / 255, b / 255];
export const PALETTES = {
  tamsin: {
    lit: [c(255, 196, 112), c(255, 228, 168), c(150, 222, 255), c(255, 140, 190), c(206, 255, 188)],
    neon: [c(255, 70, 160), c(40, 232, 255), c(255, 205, 50), c(150, 110, 255), c(70, 255, 170)],
    wall: [c(118, 126, 142), c(150, 144, 138), c(168, 150, 128), c(138, 120, 104), c(122, 132, 120), c(110, 108, 106)], // (towers: steel, stone; blocks: sand, brick, green-gray; sheds: gray)
  },
  default: {
    lit: [c(255, 214, 140), c(255, 238, 190), c(200, 225, 255), c(255, 190, 150), c(235, 255, 215)],
    neon: [c(255, 120, 60), c(80, 200, 255), c(255, 230, 90), c(255, 90, 120), c(120, 255, 170)],
    wall: [c(130, 132, 140), c(150, 146, 140), c(160, 148, 132), c(140, 128, 116), c(126, 132, 124), c(112, 110, 108)],
  },
};
export const paletteOf = (id) => PALETTES[id] || PALETTES.default;
/** How many of a district's windows are lit at deep night (core, mid-rise, industrial, housing): the shader's occupancy. */
export const OCCUPANCY = [0.6, 0.5, 0.14, 0.55];
