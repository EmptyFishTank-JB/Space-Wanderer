# Trackside pieces and the first water course, for the game

Two new kinds of file. Nothing in the game reads them yet.

## 1. The pieces: `assets/props/trackside/` (186 files, `materials.json`, `index.json`)
One file a piece, already packed the way `packGeometry` in `tools/model-import.mjs` packs a craft:
- `lods`: three, `{ lod, scale: 1000, vertices: [x, y, z, ...] (whole millimeters), parts: [{ name, faces: [[material, corner, corner, corner, ...]] }] }`. Faces are flat and convex, wound as the craft's are. 0 is everything, 1 about half of it, 2 for far off.
- Frame: meters, +X the way the racers go past the piece, +Y to their right, +Z up from the ground or the water (hulls reach below 0). What was its length in the kit runs along Y.
- `materials`: names, in the order the faces number them; `materials.json` has each one's color, `emissive`, `alpha` and `doubleSided` (clear glass only). Orange is paint here, not a player's color.
- `pivots`: parts of their own to light or move, with the point they turn about: `light_1` to `light_5` on the two start gantries (their lenses are `UnlitLens`), `arm` on `checkpoint`.
- `footprint`: what a racer can hit between 0.1 and 5 m up, as boxes `[x0, y0, x1, y1, top]`. Pieces raced through (tubes, covers, rings) have `through: { halfWidth }` instead.
- `index.json`: id, group, bounds and triangles of every piece, to pick from without opening them.

## 2. The course: `assets/models/harbor-run/course.json`
The frame `watertrack.js` uses (x east, y north, the ocean station at 0, 0). `line`: a point about every 5 m, closed. `gates`: `{ k, s, x, y, hd, halfWidth, prop, role }`. `slots`: `{ x, y, psi }`. `props.place`: 1,088 times `[index into ids, x, y, z, heading, index into kinds]`; the heading turns the piece's +X, radians from east, left positive. Kinds: `gate`, `wall`, `tube`, `dress`. z is from the calm water; tubes and rings are sunk 22.6 and 22 m.

## To do in the game
1. A `waterTrack` made from a file: take its line (resampled to `TRACK.lineStep`), gates and slots, no seeded rocks, buoys, posts or gate meshes of its own.
2. The pieces drawn as instances: one vertex buffer a piece and level, one draw for all its placings. The course shows 45 kinds; at full detail it would be 1.8 million triangles, so the levels matter: try 0 to 120 m, 1 to 450 m, 2 beyond, at 1080p; nearer at smaller pictures. With those distances at most about 850,000 triangles stand round the racer at once, before leaving out what is out of view.
3. `wall`, `gate` and `tube` pieces solid (footprint, halfWidth); floats ride the swell as your own buoys do, tubes and covers stay put.
4. The game's expert driver laps it in about 79 s with the racer, the saucer and the orb, tried on this line outside the game. `node tools/props-check.mjs assets/props/trackside assets/models/harbor-run/course.json` reads all of it and says what is wrong.
