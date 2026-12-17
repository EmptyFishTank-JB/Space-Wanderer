// Race smoke: the numbers of the card's smoke (the dust a hovering racer kicks up, the water's spray, the engine's exhaust), pure data, importable in Node (tests/race-smoke.test.mjs).
// The sim is racesession.js' own puffs (dust(), sprayStep()), extended with a longer smoke life, a drift and a rise; cues() hands each puff to the card with its age, and the card draws it as a lit,
// noise-shaped, alpha-blended puff by depth (gpu-fx-glsl.js SMOKE_*, gpu-fx-draw.js smoke()) with the picture behind it blocky and shimmering where it is thick (a pixelated heat blur).
// Card only: the processor draws the same puffs as it always did (their old life, radius and amplitude).

/** The smoke's own constants. Life in seconds [min, max] a puff lives; growth: meters of radius a puff gains by age^0.7 (it billows, fast at first); drag: 1/s the puff slows by (applied on top of the sim's own);
 *  drift: m/s^2 of wind on a puff (one steady wind a race, from its seed); rise: m/s^2 the warm dust climbs. */
export const SMOKE = {
  max: 1400, // puffs a frame the card draws (nearest kept: the list is cut before sorting), 48 bytes each
  simCap: 420, // puffs the sim keeps alive
  life: { dust: [2.4, 3.8], spray: [0.9, 1.7], exhaust: [1.1, 1.9] },
  growth: { dust: 1.7, spray: 1.0, exhaust: 0.8 },
  drag: { dust: 0.5, spray: 0.4, exhaust: 0.9 },
  drift: 1.1,
  rise: { dust: 0.5, spray: 0.15, exhaust: 0.9 },
  fadeIn: 0.07, // the share of its life a puff takes to come up to its density
  // the obscuring (pixelated heat blur): a block of this many retro (320 x 180) pixels at the thickest, the wobble in retro pixels, how much hotter the exhaust is
  block: 1.2, wobble: 0.8, hotDust: 0.3, gain: 0.3, opacity: 1.5, // gain: one puff's density in the volume; opacity: 1 - exp(-opacity * density)
 
  floor: 0.1, // below this density a puff is not recorded
};
/** The kinds a puff is: 'dust' (ground), 'spray' (water, white), 'exhaust' (gray, warm near the nozzle). */
export const KINDS = ['dust', 'spray', 'exhaust'];
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** A puff's life in seconds for a kind and a random 0..1. */
export const lifeOf = (kind, rnd) => SMOKE.life[kind][0] + (SMOKE.life[kind][1] - SMOKE.life[kind][0]) * rnd;
/** The puff's state at age: radius (m), density 0..1 (the share it covers at its middle), how hot (the heat shimmer: exhaust fresh, dust a little). q: { age, sLife, r0, a0, kind }. */
export function puffState(q) {
  const k = Math.min(1, Math.max(0, q.age / q.sLife)), kind = q.kind || 'dust';
  const r = q.r0 + SMOKE.growth[kind] * Math.pow(q.age, 0.7);
  const dens = Math.min(1, q.a0 * smooth(0, SMOKE.fadeIn, k) * Math.pow(1 - k, 1.5));
  const hot = kind === 'exhaust' ? Math.pow(1 - k, 2) : kind === 'dust' ? SMOKE.hotDust * Math.pow(1 - k, 2) : 0;
  return { r, dens, hot, k };
}
/** The pixelated heat blur's strength at a density: the block's size in retro pixels (1 = none), the wobble's amplitude in retro pixels, and how much of the smoke's own color the picture behind replaces (0..1). */
export function obscure(dens, hot = 0) {
  const d = Math.min(1, Math.max(0, dens)), s = smooth(0.08, 0.55, d);
  return { block: 1 + SMOKE.block * d * (1 + 0.5 * hot), wobble: SMOKE.wobble * d * (0.25 + hot * 2), share: s };
}
/** A record list (3 vec4 per puff: [dx, dy, dz, rm][r, g, b, dens][seed, k, hot, wet]) in back-to-front order for an alpha blend (farthest along the view axis f first), cut to SMOKE.max (the nearest kept). Returns a Float32Array. */
export function sortBack(D, n, f, floats = 12, max = SMOKE.max) {
  const idx = new Uint32Array(n), z = new Float64Array(n);
  for (let i = 0; i < n; i++) { idx[i] = i; z[i] = D[i * floats] * f[0] + D[i * floats + 1] * f[1] + D[i * floats + 2] * f[2]; }
  let order = Array.from(idx).sort((a, b) => z[b] - z[a]); // far first
  if (order.length > max) order = order.slice(order.length - max); // (the near ones kept)
  const out = new Float32Array(order.length * floats);
  order.forEach((i, j) => { for (let c = 0; c < floats; c++) out[j * floats + c] = D[i * floats + c]; });
  return out;
}
/** What a new puff keeps for the smoke: its kind, its life, its first radius and density (times dens and r), a seed for its noise. rnd: a random 0..1 source. */
export function newSmoke(kind, dens = 1, r = 1, rnd = Math.random) {
  return { kind, sLife: lifeOf(kind, rnd()), sr0: (kind === 'dust' ? 1.2 : kind === 'spray' ? 0.5 : 0.45) * r * (0.8 + rnd() * 0.5), sa0: Math.min(1, (kind === 'dust' ? 0.62 : kind === 'spray' ? 0.55 : 0.5) * dens * (0.75 + rnd() * 0.4)), seed: rnd() };
}
/** The card's smoke record for an aged puff { age, sLife, sr0, sa0, kind, seed }: { r, c, dens, seed, k, hot, wet } (p is the caller's), or null where it has thinned away. dust: the ground's tint. */
export function smokeRecord(q, dust = [170, 150, 125]) {
  const st = puffState({ age: q.age, sLife: q.sLife, r0: q.sr0, a0: q.sa0, kind: q.kind });
  if (st.dens < SMOKE.floor * 0.1) return null;
  const w = q.kind === 'exhaust' ? Math.max(0, 1 - st.k * 4) : 0, gray = [128, 128, 134], warm = [255, 175, 95];
  const c = q.kind === 'spray' ? [236, 244, 250] : q.kind === 'exhaust' ? gray.map((g, i) => Math.round(g + (warm[i] - g) * w)) : dust;
  return { r: st.r, c, dens: st.dens, seed: q.seed, k: st.k, hot: st.hot, wet: q.kind === 'spray' ? 1 : 0 };
}
