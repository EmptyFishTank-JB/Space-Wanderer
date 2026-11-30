// CONCEPT, not in the game: the Kra'thul homeworld, from the player's concept
// sheet (assets/concepts/krathul-nelys.webp: red-brown mesas and buttes
// under a low olive overcast, dust on the plain). This turns a world of a
// system already loaded into it, at runtime, so it can be seen in the game's
// own renderer; nothing in the game calls it.
//
// The world (a working name: Gharak): locked to a dim orange star, one face
// always to it. Under the star, the Anvil: bleached rock, salt, old lava. Out
// from it, red desert. Round the line of dusk, where the light is always low,
// the Ember Belt the Kra'thul live in: olive scrub, dark lowland green, and
// mesa country, plateaus of red-brown rock in strata, standing off dusty
// plains. Beyond it, cold steppe, then the night side's ice. Its air: a low
// olive sky, tan haze, the sun orange at the horizon. Its weather: thin haze
// over the Anvil, the heavy overcast of the dusk line (the warm air rising off
// the day side meeting the cold off the night side), dust storms winding along
// it with lightning, and a ring of cloud over the night side's ice.
import { fbm3, noise3 } from '../render/gfx.js';
import { v3, rotate, atLatLon } from '../flight/world3d.js';

const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const HALF = Math.PI / 2;

// the sheet's own colors, more or less: the olive of its sky and scrub, the red-brown of its rock, the dust's tan
const C = {
  anvil: [206, 176, 128], salt: [228, 220, 196], lava: [64, 46, 40],
  desert: [164, 94, 58], dune: [188, 120, 72],
  scrub: [104, 102, 60], lowland: [78, 82, 46], mesa: [134, 70, 48], plain: [158, 122, 84],
  steppe: [104, 98, 86], frost: [150, 150, 146], ice: [198, 208, 216], crack: [118, 138, 160],
};
/** The strata of a cliff (by its height, km): red-brown, darker, tan, in bands some tens of meters deep. */
const STRATA = [[128, 62, 44], [96, 50, 40], [150, 102, 70], [112, 56, 42], [84, 44, 36]];
export const strataAt = (h) => STRATA[((Math.floor(h * 1000 / 45) % STRATA.length) + STRATA.length) % STRATA.length];

export const WEATHER = {
  air: { rim: [168, 150, 96], sky: [40, 50, 34], haze: [110, 102, 72], sunset: [236, 122, 50] },
  height: 7, wind: 0.0004, vis: 60, lightning: 1.4, dust: [150, 104, 68], skylight: 0.3, contrast: 2.3,
  zones: [
    { by: 'mu', at: 0, cover: 0.08, color: [214, 200, 170] }, // over the Anvil, a thin haze
    { by: 'mu', at: 0.9, cover: 0.22, color: [196, 180, 146] },
    { by: 'mu', at: 1.35, cover: 0.62, color: [176, 176, 140] }, // the dusk line's overcast, olive gray
    { by: 'mu', at: HALF, cover: 0.78, color: [160, 166, 128] },
    { by: 'mu', at: 1.85, cover: 0.6, color: [164, 170, 160] },
    { by: 'mu', at: 2.4, cover: 0.3, color: [170, 178, 186] }, // over the ice
    { by: 'mu', at: Math.PI, cover: 0.12, color: [180, 186, 196] },
  ],
};

/**
 * Make a world of the scene the Kra'thul homeworld: locked to its star (so its day side stays where it is), painted,
 * its relief carrying mesas round the dusk line, its air and weather, and the star dimmed to an orange K.
 * Returns { sub (the body-fixed point under the star), dusk(lat) (a body-fixed point on the dusk line) }.
 */
export function makeKrathulWorld(scene, body) {
  const b = body.b, s = body.seed % 991;
  // locked: no turning of its own (over a look round, its orbit's drift is nothing)
  body.period = 1e15;
  body.spin = 0;
  const sub = v3.norm(rotate(v3.mul(body.c, -1), body.axis, -body.spin));
  const angle = (d) => Math.acos(Math.max(-1, Math.min(1, v3.dot(d, sub)))); // from the point under the star
  // where a band's edge lies, jittered so no edge runs round the world like a line of latitude
  const wob = (d, k, f = 3) => (fbm3(d[0] * f + k, d[1] * f, d[2] * f, s + k, 3) - 0.5) * 0.35;

  b.paintKey = `krathul:${body.id}:${scene.sys.id}`;
  b.paint = (lat, lon) => {
    const d = atLatLon(body, lat, lon), th = angle(d) + wob(d, 1);
    const n = fbm3(d[0] * 6, d[1] * 6, d[2] * 6, s + 2, 4), m = fbm3(d[0] * 22, d[1] * 22, d[2] * 22, s + 4, 3);
    // the Anvil: bleached, with salt pans and old lava
    let c = mix(C.anvil, n > 0.6 ? C.salt : C.lava, n > 0.6 ? (n - 0.6) * 2.2 : clamp01((0.42 - n) * 3));
    // the red desert, dunes streaked along it
    const desert = mix(C.desert, C.dune, clamp01(noise3(d[0] * 40, d[1] * 40, d[2] * 4, s + 6) * 1.2 - 0.2));
    c = mix(c, desert, smooth(0.55, 0.95, th));
    // the Ember Belt: scrub, lowland green in the low ground, mesa rock and dusty plain
    let belt = mix(C.plain, C.scrub, smooth(0.5, 0.66, n) * 0.8);
    belt = mix(belt, C.lowland, smooth(0.68, 0.8, n) * 0.8);
    belt = mix(belt, C.mesa, smooth(0.55, 0.7, m) * 0.85);
    c = mix(c, belt, smooth(1.15, 1.4, th) * (1 - smooth(1.8, 2.0, th)));
    // the cold steppe, frosted toward the night, then its ice, cracked
    c = mix(c, mix(C.steppe, C.frost, smooth(1.95, 2.3, th)), smooth(1.8, 2.0, th) * (1 - smooth(2.3, 2.5, th)));
    const ice = Math.abs(noise3(d[0] * 14, d[1] * 14, d[2] * 14, s + 8) - 0.5) < 0.025 ? C.crack : mix(C.ice, C.frost, clamp01((0.5 - n) * 1.5));
    c = mix(c, ice, smooth(2.3, 2.5, th));
    return [c[0] * (0.9 + 0.2 * m), c[1] * (0.9 + 0.2 * m), c[2] * (0.9 + 0.2 * m)];
  };

  // the mesas: round the dusk line, plateaus some kilometers across in two tiers, steep sided, standing off plains
  // (the world's own relief there flattened to rolling ground); the Anvil smoothed by heat, the ice by ice
  const F = body.R / 4.5;
  body.shape = (d, h) => {
    const th = angle(d) + wob(d, 1);
    const band = clamp01(1 - Math.abs(th - HALF) / 0.42);
    const rough = 0.55 + 0.45 * smooth(0.3, 1.0, th) * (1 - smooth(2.2, 2.6, th));
    if (band <= 0) return h * rough;
    const m = fbm3(d[0] * F, d[1] * F, d[2] * F, s + 31, 3), m2 = fbm3(d[0] * F * 3, d[1] * F * 3, d[2] * F * 3, s + 33, 2);
    const mesa = smooth(0.6, 0.62, m) * 0.46 + smooth(0.68, 0.692, m) * 0.28 + smooth(0.74, 0.75, m + m2 * 0.06) * 0.2;
    const k = band * band * (3 - 2 * band);
    return h * rough * (1 - 0.8 * k) + mesa * k;
  };
  b.strata = strataAt;
  b.rock = [98, 58, 44]; // its loose rock: the mesas' red-brown
  // its scrub: low, sparse, olive and rust, no trees; and herds out on the plains
  b.flora = { colors: [[72, 82, 40], [92, 96, 48], [112, 72, 42], [58, 68, 36]], dens: 0.06, trees: false, herds: 0.12 };
  b.signals = { ...(b.signals || {}), bio: 3 };
  b.atmosphere = body.atmosphere = 'thick';
  // a rocky world, named (a working name)
  b.type = body.type = 'rocky';
  b.name = body.name = 'Gharak';
  b.weather = { ...WEATHER, storms: storms(sub, body) };
  // its star: a dim orange K
  if (scene.star && scene.star.b) scene.star.b = { ...scene.star.b, color: '#ffa25a', class: 'K' };
  const dusk = (lat = 0.3, side = 1) => {
    // a body-fixed point on the dusk line: from the point under the star, a right angle round toward the axis' side
    const ax = body.basis[2], east = v3.norm(v3.cross(ax, sub)), north = v3.norm(v3.cross(sub, east));
    return v3.norm(v3.add(v3.mul(east, side * Math.cos(lat)), v3.mul(north, Math.sin(lat))));
  };
  return { sub, dusk };
}

/** The dust storms along the dusk line, winding, a few of them, and one over the ice. */
function storms(sub, body) {
  const ax = body.basis[2], east = v3.norm(v3.cross(ax, sub)), north = v3.norm(v3.cross(sub, east));
  const on = (a, lift = 0) => v3.norm(v3.add(v3.add(v3.mul(east, Math.cos(a)), v3.mul(north, Math.sin(a))), v3.mul(sub, lift)));
  return [
    { n: on(0.9, 0.08), r: 0.32, spin: 4.2, dust: true },
    { n: on(2.6, -0.05), r: 0.22, spin: 3.4, dust: true },
    { n: on(4.4, 0.04), r: 0.27, spin: -3.8, dust: true },
    { n: v3.norm(v3.mul(sub, -1)), r: 0.4, spin: 2.2 }, // the night side's ring of cloud
  ];
}
