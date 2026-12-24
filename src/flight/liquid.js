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
  // liquid methane (Titan's lakes): light (about 450 kg/m3: a ship built to float in water sinks in it: floatRho), nearly clear to the eye but stained dark orange by tholins, waves only past 0.4 m/s of wind
  // (Hayes et al. 2013), no ocean swell, shallow lakes
  methane: {
    id: 'methane',
    rho: 450, n: 1.27, F0: 0.0141,
    rough: { F90: 0.62 },         // the rough surface's reflectance grazing (Schlick from F0 to this: roughFresnel)
    // THE METHANE FLOAT OUTCOME, in one place: the density a ship's float rating is judged by. null: the real one (450), so with today's ratings every ship sinks. 1025: ships float as they do on water.
    floatRho: null,
    Kd: [0.08, 0.14, 0.3], deep: [11, 7, 4], crest: [120, 80, 30], foamA: 0.4,
    sigMin: 0.00002, swell: 0, windMin: 0.4, windMax: 1.7, maxDepth: 60,
  },
};
// (a world names its liquid as an id, or as a record { kind } (authored.js); an ethane-methane mix is the methane record)
const KINDS = { 'methane-ethane': 'methane' };
export function liquidOf(body) {
  const L = body && body.b && body.b.liquid, id = L && typeof L === 'object' ? L.kind : L;
  return LIQUIDS[KINDS[id] || id || 'water'] || LIQUIDS.water;
}
/** The density (kg/m3) a hull floats by in a liquid: its own, unless the record says otherwise (methane's floatRho). */
export const floatRho = (liq) => liq.floatRho ?? liq.rho;
/** The reflectance of a rough liquid surface seen at view cosine c (methane's own; water's keeps the sea's table). */
export function roughFresnel(liq, c) {
  const f90 = liq.rough ? liq.rough.F90 : 1, m = 1 - Math.max(0, Math.min(1, c));
  return liq.F0 + (f90 - liq.F0) * m ** 5;
}
