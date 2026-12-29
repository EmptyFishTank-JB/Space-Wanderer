# meshoptimizer encoder (vendored, tools only)

`meshopt_encoder.mjs` is the unmodified encoder of [meshoptimizer](https://github.com/zeux/meshoptimizer) 1.3.0 (npm `meshoptimizer@1.3.0`,
`meshopt_encoder.js` renamed to `.mjs` so Node loads it as a module), by Arseny Kapoulkine, under the MIT License (`LICENSE.md`). Only the
tools use it (`tools/glb-write.mjs`, `tools/glb-export.mjs`, `tools/glb-pack.mjs`): the game never loads it.
