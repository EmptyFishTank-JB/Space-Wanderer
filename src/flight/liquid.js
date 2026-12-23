// The liquid of a world's seas: what the waves, the light, the flight's contact and the floating craft read of it (groundwork for Nyxar's methane: docs/worlds/kelvaris-nyxar-plan.md W4). A world names its own
// in its record (body.b.liquid); with none it is water, whose numbers are what the sea has always had (the look unchanged to the byte). Pure.

export const LIQUIDS = {
  water: {
    id: 'water',
    rho: 1025,                    // kg/m3
    n: 1.33, F0: 0.0201,          // refractive index, Fresnel reflectance straight down
    Kd: [0.35, 0.07, 0.03],       // diffuse attenuation (red, green, blue), 1/m
    deep: [7, 30, 84],            // the deep's color, 0..255
    crest: [14, 125, 105],        // the light through a thin crest
    foamA: 0.55,                  // fresh foam's reflectance
    sigMin: 0.002,                // the least mean square slope of its surface (a water sea is never a perfect mirror)
    swell: 1,                     // the ocean swell from distant weather (a share; 0: a lake's)
    windMin: 0,                   // below this wind (m/s) no wind waves at all: a flat mirror
    windMax: Infinity,            // and the wind its waves are raised by is never more than this
    maxDepth: 4000,               // the deepest its beach profile goes (m)
  },
  // liquid methane (Titan's lakes): light (about 450 kg/m3: a ship built to float in water sinks in it), nearly clear to the eye but stained dark orange by tholins, waves only past 0.4 m/s of wind
  // (Hayes et al. 2013), no ocean swell, shallow lakes
  methane: {
    id: 'methane',
    rho: 450, n: 1.29, F0: 0.0161,
    Kd: [0.08, 0.14, 0.3], deep: [30, 18, 8], crest: [120, 80, 30], foamA: 0.4,
    sigMin: 0.00002, swell: 0, windMin: 0.4, windMax: 1.7, maxDepth: 60,
  },
};
export const liquidOf = (body) => LIQUIDS[(body && body.b && body.b.liquid) || 'water'] || LIQUIDS.water;
