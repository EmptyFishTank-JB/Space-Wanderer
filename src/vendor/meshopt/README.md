# meshoptimizer decoder (vendored)

`meshopt_decoder.mjs` is the unmodified decoder of [meshoptimizer](https://github.com/zeux/meshoptimizer) 1.3.0 (npm `meshoptimizer@1.3.0`),
by Arseny Kapoulkine, under the MIT License (`LICENSE.md`, kept beside it). It is a WebAssembly build embedded in the file (about 29 KB, no
network, no other files) and decodes the `EXT_meshopt_compression` / `KHR_meshopt_compression` buffers of a `.glb` (`src/models/glb/`).

To update: take `meshopt_decoder.mjs` and `LICENSE.md` from a newer npm package, unchanged, and run `node --test tests/glb-*.test.mjs`.
SHA-256 of the 1.3.0 file: see `docs/engine/glb-loader.md` (vendored code).
