// The galaxy's density map (milkyway.js bakeGalaxyMap: 512 x 512 texels, ~0.15 to 0.6 s of arithmetic) baked off the main thread. index.html starts this worker
// before the game's modules are even fetched, so the bake runs while the main thread loads and runs them; src/load.js hands the bytes to milkyway.js
// (adoptGalaxyMap) before the sim boots, so galaxyMap() finds the map made. The same function makes the same bytes on either thread. The default model only:
// an old career on another model bakes its own on the main thread, as before.
import { bakeGalaxyMap, MW_MODEL_DEFAULT } from './milkyway.js';

const data = bakeGalaxyMap(MW_MODEL_DEFAULT);
self.postMessage({ model: MW_MODEL_DEFAULT, data }, [data.buffer]);
