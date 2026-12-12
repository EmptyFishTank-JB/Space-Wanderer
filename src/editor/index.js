// The ship and prefab editor's core, all in one import for the editor's page: each module as a namespace
// (import * as E from '../src/editor/index.js'; E.design.createDesign(), E.chamfer.chamfer(mesh, ...)). Pure: no DOM.
export * as vec from './vec.js';
export * as mesh from './mesh.js';
export * as primitives from './primitives.js';
export * as sweep from './sweep.js';
export * as chamfer from './chamfer.js';
export * as design from './design.js';
export * as scene from './scene.js';
export * as transform from './transform.js';
export * as coords from './coords.js';
export * as snaps from './snaps.js';
export * as axes from './axes.js';
export * as prefabs from './prefabs.js';
export * as history from './history.js';
export * as textures from './textures.js';
export * as io from './io.js';
export * as proposal from './proposal.js';
export * as ops from './ops.js';
export * as spar from './spar.js';
export * as references from './references.js';
