// The score generator (stage 1): a seeded, directable generator. See plan.js for what the settings do.
export * from './plan.js';
export * from './theory.js';
export { rng, rngFor, hashSeed } from './rng.js';
export { GeneratedScore, flatten } from './score.js';

/** The level id generated pieces play through (the music bus's table entry below; the piece's own gain comes from its plan). */
export const GENERATED_LEVEL_ID = 'generated';
export const GENERATED_TABLE = Object.freeze({ [GENERATED_LEVEL_ID]: Object.freeze({ gain: 1, bass: 0.1 }) });

/** A preset is { name, seed, settings }; its plan is generated from it. */
export { generatePlan as planFromPreset } from './plan.js';
