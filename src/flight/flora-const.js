// Numbers the flora's card code and its collision share (flora-collide.js, gpu-flora-glsl.js): a module of its own with no imports, so neither side pulls in the other.

/** A ship clears plants taller than this (m: the ground cover stays under its hull), plus this share of a plant's own reach (its crown). */
export const CLEAR_TALL = 1.2, CLEAR_CROWN = 0.6;
