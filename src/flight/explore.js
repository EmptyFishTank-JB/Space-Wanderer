// Exploration: what the ship's scanners learn about a system, and what that
// knowledge is worth to the cartographers at a station. A discovery scan
// sounds out the system and lays its worlds out as signals along a band; each
// signal, tuned in and resolved, identifies its world; a close pass maps it in
// detail. The data is kept with the pilot's record until it's sold: the rare
// worlds pay most (an earth-like above all), a mapped world several times its
// scan, a system nobody lives in pays for being first, and the survey ship,
// built for this, gets more out of every scan. Pure: no DOM.
import { hash } from '../render/gfx.js';

/** What a scan of each kind of world is worth (cr), and its color on the scanner's band. */
export const WORLD = {
  earth_like: { value: 64000, c: [110, 200, 140], label: 'Earth-like world' },
  water_world: { value: 32000, c: [90, 150, 230], label: 'Water world' },
  ammonia: { value: 26000, c: [200, 180, 110], label: 'Ammonia world' },
  metal_rich: { value: 6500, c: [180, 130, 90], label: 'Metal-rich body' },
  high_metal: { value: 4200, c: [170, 140, 110], label: 'High metal content world' },
  gas_giant: { value: 3800, c: [230, 160, 90], label: 'Gas giant' },
  ice_giant: { value: 3400, c: [140, 200, 220], label: 'Ice giant' },
  icy: { value: 1400, c: [190, 220, 240], label: 'Icy body' },
  rocky: { value: 1100, c: [150, 140, 130], label: 'Rocky body' },
};
const worldOf = (type) => WORLD[type] || WORLD.rocky;
export const HONK_VALUE = 1500; // the discovery scan itself, for the star
export const MAP_K = 3.5; // a mapped world beside a resolved one
export const FIRST_K = 1.5; // first to chart an uninhabited system
export const SURVEY_K = 1.5; // the survey ship's long-range sensors

/** A world's signal on the scanner's band: where along it (0..1), its color, what it'll turn out to be. */
export function signalOf(body) {
  const w = worldOf(body.type);
  return { id: body.id, at: 0.04 + 0.92 * hash(body.seed || 1, 3, 911), c: w.c, label: w.label };
}

/** The record of what you've charted: carto[sysId] = { honk, bodies: { id: 1 (resolved) | 2 (mapped) }, sold: { id: level }, first, survey }. */
const rec = (p, sys) => ((p.carto = p.carto || {})[sys] = (p.carto[sys] = p.carto[sys] || { honk: false, bodies: {}, sold: {}, first: false, survey: false }));
export const chartOf = (p, sys) => (p.carto && p.carto[sys]) || null;

/** The discovery scan: the system charted as sounded (first, if nobody lives there), the ship that did it noted. */
export function honk(p, sys, { first = false, survey = false } = {}) {
  const r = rec(p, sys);
  if (r.honk) return false;
  r.honk = true; r.first = first; r.survey = r.survey || survey;
  return true;
}
/** A world resolved (1) or mapped (2): kept at the best you've done. Returns whether it's new. */
export function chart(p, sys, bodyId, level, { survey = false } = {}) {
  const r = rec(p, sys);
  if ((r.bodies[bodyId] || 0) >= level) return false;
  r.bodies[bodyId] = level;
  if (survey) r.survey = true;
  return true;
}

/** What a charted world is worth at a level (cr). */
export function worldValue(type, level, { first = false, survey = false } = {}) {
  if (!level) return 0;
  return Math.round(worldOf(type).value * (level >= 2 ? MAP_K : 1) * (first ? FIRST_K : 1) * (survey ? SURVEY_K : 1));
}
/**
 * What's unsold, system by system: [{ sys, worlds (resolved or mapped, unsold), value }].
 * typeOf(sys, bodyId): the world's type (the record keeps only ids).
 */
export function unsold(p, typeOf) {
  const out = [];
  for (const [sys, r] of Object.entries(p.carto || {})) {
    let value = 0, worlds = 0;
    const o = { first: r.first, survey: r.survey };
    if (r.honk && !r.sold.star) value += Math.round(HONK_VALUE * (r.first ? FIRST_K : 1));
    for (const [id, lv] of Object.entries(r.bodies)) {
      const had = r.sold[id] || 0;
      if (lv <= had) continue;
      const t = typeOf(sys, id);
      value += worldValue(t, lv, o) - worldValue(t, had, o);
      worlds++;
    }
    if (value > 0) out.push({ sys, worlds, value });
  }
  return out.sort((a, b) => b.value - a.value);
}
/** Sell everything unsold: paid, marked sold. Returns the total. */
export function sellData(p, typeOf) {
  const all = unsold(p, typeOf);
  let total = 0;
  for (const u of all) {
    const r = p.carto[u.sys];
    if (r.honk) r.sold.star = 1;
    for (const [id, lv] of Object.entries(r.bodies)) r.sold[id] = Math.max(r.sold[id] || 0, lv);
    total += u.value;
  }
  p.credits += total;
  p.earned = (p.earned || 0) + total;
  return total;
}
