// The pure parts of tools/approach-snaps.mjs (no browser): the altitude schedule, the camera's pitch and glide along it, the flagging of steps that change far more than their
// neighbors, and the naming of what switched there from the renderer's read-outs. tests/approach-snaps.test.mjs checks them.

/** n altitudes (km) from `from` down to `to`, each the same ratio lower than the one before (a log schedule). */
export function logSchedule(from, to, n) {
  if (n < 2) return [from];
  const r = Math.log(to / from) / (n - 1);
  return Array.from({ length: n }, (_, i) => from * Math.exp(r * i));
}

/** The camera's pitch under the horizon (rad) at `km` over the ground, the golden approach's: straight down far out, easing to a few degrees near the ground (log-interpolated between the knots). */
export const PITCH_KNOTS = [[3000, 1.5], [300, 0.95], [40, 0.5], [3, 0.27], [0.3, 0.14], [0.05, 0.08]];
export function pitchAt(km, knots = PITCH_KNOTS) {
  if (km >= knots[0][0]) return knots[0][1];
  for (let i = 0; i < knots.length - 1; i++) {
    const [a, pa] = knots[i], [b, pb] = knots[i + 1];
    if (km <= a && km >= b) { const t = Math.log(a / km) / Math.log(a / b); return pa + (pb - pa) * t; }
  }
  return knots[knots.length - 1][1];
}

/** How far back of the site (km, along the ground) the eye is at `km` up: none far out (it falls straight at it), then a glide of up to 3 heights near the ground. */
export function glideBack(km) {
  const g = km >= 1000 ? 0 : km <= 10 ? 3 : 3 * (Math.log(1000 / km) / Math.log(100));
  return km * g;
}

const median = (a) => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };

/**
 * The flagged steps from per-step, per-region changes (d[i]: the change from step i-1 to i, an array of regions; d[0] null). A region of step i is flagged where its change is over
 * k times the median of the same region over the `win` steps each side (i excluded) and over that median by `min` (levels of 255). A step's ratio is its worst region's.
 * Returns [{ step, ratio, value, base, regions: [region indices] }], in step order.
 */
export function flagSteps(d, { k = 2.6, min = 1.2, win = 6, floor = 0.4 } = {}) {
  const out = [];
  for (let i = 1; i < d.length; i++) {
    if (!d[i]) continue;
    const regs = [];
    let best = null;
    for (let r = 0; r < d[i].length; r++) {
      const nb = [];
      for (let j = Math.max(1, i - win); j <= Math.min(d.length - 1, i + win); j++) if (j !== i && d[j]) nb.push(d[j][r]);
      if (nb.length < 3) continue;
      const base = median(nb), v = d[i][r], ratio = v / Math.max(floor, base);
      if (ratio > k && v - base > min) { regs.push(r); if (!best || ratio > best.ratio) best = { ratio, value: v, base }; }
    }
    if (best) out.push({ step: i, ...best, regions: regs });
  }
  return out;
}

/** An object's leaves as { 'a.b.c': value } (short arrays as one value, long ones left out). */
export function flatten(o, pre = '', out = {}) {
  if (o === null || typeof o !== 'object') { if (pre) out[pre] = o; return out; }
  if (Array.isArray(o)) { if (o.length <= 8 && o.every((x) => x === null || typeof x !== 'object')) out[pre] = JSON.stringify(o); return out; }
  for (const [k, v] of Object.entries(o)) flatten(v, pre ? `${pre}.${k}` : k, out);
  return out;
}

/** Read-outs that are timings or counts of work, which change every frame and name nothing. */
const NOISE = /(^|\.)(ms|[a-z]*Ms|wait[a-z]*|fps|time[a-z]*|t|frame[s]?|visited|culled|px|tris|calls|bytes|uploads?|draws?|n)$/i;

/**
 * The read-outs (reads[i]: flatten()ed stats of step i) that changed at step i and held still for `hold` steps either side: a switch, not a number that moves with the eye.
 * Numbers that drift every step are left out by that rule; timings by NOISE. Returns [{ key, from, to }].
 */
export function discreteChanges(reads, i, hold = 2) {
  const a = reads[i - 1] || {}, b = reads[i] || {}, keys = new Set([...Object.keys(a), ...Object.keys(b)]), out = [];
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  for (const key of keys) {
    if (NOISE.test(key) || same(a[key], b[key])) continue;
    let still = true;
    for (let j = Math.max(1, i - hold); j < i && still; j++) if (!same((reads[j - 1] || {})[key], (reads[j] || {})[key])) still = false;
    for (let j = i + 1; j <= Math.min(reads.length - 1, i + hold) && still; j++) if (!same((reads[j - 1] || {})[key], (reads[j] || {})[key])) still = false;
    if (still) out.push({ key, from: a[key], to: b[key] });
  }
  return out;
}

/** The systems a read-out's key belongs to (its first part), in words. */
export const SYSTEMS = {
  gpuGround: 'near-ground rings (gpu-ground)', ground: 'near-ground mesh plan (ground.js)', groundTris: 'near-ground mesh plan (ground.js)', gpuSea: 'sea and cloud sheet (gpu-sea)', sea: 'sea (processor)',
  gpuWorlds: 'world ball (gpu-worlds)', gpuRun: 'world ball run (gpu-worlds)', terrain: 'unified terrain (gpu-terrain)', gpuOcean: 'water world pass (gpu-ocean)', gpuOceanRun: 'water world pass (gpu-ocean)',
  gpuLakes: 'lakes (gpu-lakes)', gpuAir: 'air (gpu-air)', air: 'air', alienAir: 'alien air', scatter: 'rocks and plants (scatter)', detail: 'material detail', wisps: 'cloud wisps',
  gpuUnder: 'under the sea (gpu-under)', gpuCity: 'cities', gpuCityLife: 'cities', gpuStreets: 'cities', gpuLights: 'lights', gpuProps: 'props', gpuModels: 'models', gpuScene: 'scene models', gpuFrame: 'the card frame',
};
export function nameSystems(changes) {
  const out = [];
  for (const c of changes) {
    const top = c.key.split('.')[0], name = SYSTEMS[top] || top, leaf = c.key.split('.').slice(1).join('.');
    const s = `${name}${leaf ? ` [${leaf}]` : ''}`;
    if (!out.includes(s)) out.push(s);
  }
  return out;
}
