// Finding the storms in a giant (2026-12-31, the owner: "Is the planet map and the actual planet the same? ... it's a little hard to find a storm"): the
// storms the weather actually has at a moment (atmosphere.js: the weather's storm, drifting at its own rate, and its great storm where it has one,
// greatstorm.js), where they are on the world and in space, how strong, and how much lightning they make (lightning3d.js and render.js storm(): the bolts
// near you, the deep flashes, the walking ones, all by how stormy the air is). The same model the flight's weather, its clouds (giantflow.js vortices)
// and its lightning (render.js stormFlashes) read, at the same mission time; so a storm marked on the system map is where the flight has it.
//
// A storm's target id: `storm:<bodyId>:storm`, `storm:<bodyId>:great` or, for a storm of the giant's lifecycle (storm-life.js: born, living, merging, dying;
// 2027-01-02), `storm:<bodyId>:L<its id>` (gone when it dies: the target is lost). The weather's storm is listed while its life has it (a painted one always). Pure.
import { v3, solid, atLatLon, fromBody } from './world3d.js';
import { weatherOf, greatOf } from './atmosphere.js';
import { greatAt, greatCenter } from './greatstorm.js';
import { lightningOf, deepChance, bgChance, spiderChance } from './lightning3d.js';
import { fmtLatLon } from './geo.js';
import { lifeStorms, mainNow, stormy } from './storm-life.js';

const TAU = Math.PI * 2, DEG = 180 / Math.PI;
const wrap = (a) => ((a % TAU) + TAU) % TAU;
/** The rolls a second the weather's lightning has (render.js storm(): a roll each eighth of a second). */
const ROLLS_S = 8;
/** A near bolt's chance a roll in air this stormy (render.js storm(): 0.05 x stormy, from 0.15 up, under 80 km). */
const BOLT_K = 0.05;

/** Whether a body is a giant with a weather (its clouds are flown through: render.js inClouds). */
export const hasWeather = (b) => !!b && b.kind !== 'star' && !solid(b);

/**
 * Flashes a minute seen and heard from inside a storm's air as stormy as `storm` (0..1) at latitude lat (rad) on a weather W: the near bolts, the deep
 * flashes, the giant's own background and walking lightning (render.js storm(), lightning3d.js GIANT_LIGHTNING), as the flight rolls them.
 */
export function flashesPerMin(W, storm, lat) {
  const L = lightningOf(W), s = Math.max(0, Math.min(1, storm));
  const near = s > 0.15 ? BOLT_K * s : 0;
  return 60 * ROLLS_S * (near + deepChance(s) + bgChance(L, lat, s) + spiderChance(L, s, lat));
}

/**
 * The storms a giant has at mission time mt: [{ id, which ('storm' | 'great'), kind ('storm' | 'great storm'), name, body (its id), lat, lon (rad, the world's
 * own turning frame: geo.js), widthKm (about how far across its clouds are), windMS, storm (0..1, how stormy its air is at its most), perMin (flashes a minute in
 * it), strength (0..1: its lightning against a full storm's) }]. [] for a world with no weather.
 */
export function giantStorms(b, mt = 0) {
  if (!hasWeather(b)) return [];
  const W = weatherOf(b), out = [];
  if (!W) return out;
  const full = flashesPerMin(W, 1, 0);
  const S = W.storm, M = S ? mainNow(W, mt) : null;
  if (S && M.alive) {
    // (as its life has it: a painted storm always full and where its drift takes it; one that cycles only while alive, as strong as it is; storm-life.js)
    const st = Math.min(1, Math.max(M.k, M.ob)), lat = M.lat, lon = wrap(M.lon), perMin = flashesPerMin(W, st, lat);
    out.push({ id: `storm:${b.id}:storm`, which: 'storm', kind: 'storm', name: W.storm.name || (b.type === 'ice_giant' ? 'Dark storm' : 'Storm'), body: b.id, lat, lon, widthKm: Math.round(2 * 1.5 * M.w * b.R), windMS: Math.abs(S.windMS) * st, storm: st, perMin, strength: Math.min(1, perMin / full), ...(S.life === 'cycle' ? { ageS: M.age } : null) });
  }
  const G = greatOf(W);
  if (G) {
    // (how stormy its air is at its most: the eyewall and the bands, not the clear eye; atmosphere.js airAt's own sum, sampled out along a radius)
    const c = greatCenter(G, mt);
    // (its middle is its clear eye, calm and dark: the lightning is in the eyewall, so a target aims there, on its poleward side)
    let st = 0, rBest = G.wall;
    for (let r = 0.1; r <= 2.2; r += 0.05) { const g = greatAt(G, c.lat + Math.sign(c.lat || 1) * r * G.width, c.lon, mt), v = Math.min(1, g.core * (1 - g.eye) * 0.7 + 0.5 * g.wall + 0.3 * g.arm); if (v > st) { st = v; rBest = r; } }
    const perMin = flashesPerMin(W, st, c.lat);
    out.push({ id: `storm:${b.id}:great`, which: 'great', kind: 'great storm', name: G.name || 'Great storm', body: b.id, lat: c.lat, lon: wrap(c.lon), aimLat: c.lat + Math.sign(c.lat || 1) * rBest * G.width, aimLon: wrap(c.lon), where: 'in its eyewall', widthKm: Math.round(2 * 2 * G.width * b.R), windMS: Math.abs(G.windMS), storm: st, perMin, strength: Math.min(1, perMin / full) });
  }
  // the storms of its lifecycle (storm-life.js): white ovals, barges, cyclones, dark spots, outbreaks, a great white storm; each with its age
  for (const L of lifeStorms(W, mt)) {
    if (Math.max(L.k, L.ob) < 0.2) continue; // (too faint to find: forming or gone)
    const st = stormy(L), perMin = flashesPerMin(W, st, L.lat), ns = L.lat < 0 ? 'S' : 'N';
    out.push({ id: `storm:${b.id}:L${L.id}`, which: `L${L.id}`, kind: L.name.toLowerCase(), name: `${L.name} ${Math.round(Math.abs(L.lat) * DEG)}${ns}`, body: b.id, lat: L.lat, lon: wrap(L.lon), widthKm: Math.round(2 * 1.25 * L.w * b.R), windMS: Math.abs(L.windMS), storm: st, perMin, strength: Math.min(1, perMin / full), ageS: L.age, phase: L.phase, life: true });
  }
  return out;
}
/** A storm's age for its lines: "3 days old" (a storm of the lifecycle, or the weather's storm where it cycles), '' for a permanent one. */
export const ageText = (s) => (s.ageS == null ? '' : s.ageS < 86400 ? `${Math.max(1, Math.round(s.ageS / 3600))} hours old` : `${Math.round(s.ageS / 86400)} days old`);

/**
 * A storm's place: its body-fixed direction (n, as relief()'s) and where it is in space now (p, km: at the 1 bar level over it, turned with the world). aim: where
 * its lightning is (a great storm's eyewall; another storm's middle) rather than its middle.
 */
export function stormPlace(b, s, aim = false) {
  const n = aim && s.aimLat != null ? atLatLon(b, s.aimLat, s.aimLon) : atLatLon(b, s.lat, s.lon);
  return { n, p: v3.add(b.c, v3.mul(fromBody(b, n), b.R)) };
}

/** The giants' storms in a scene (known(b): whether a world is found; all if none given), for the nav list. */
export function stormsIn(scene, known = null) {
  const out = [];
  for (const b of scene.bodies) if (hasWeather(b) && (!known || known(b))) out.push(...giantStorms(b, scene.mt || 0));
  return out;
}

/** A storm's lines for the map's panel and the target: [name, kind, its lightning, its winds and size, where it is]. */
export function stormLines(b, s) {
  return [
    s.name, `${s.kind}${s.phase && s.phase !== 'mature' ? ` (${s.phase})` : ''}${ageText(s) ? ` · ${ageText(s)}` : ''} · ${b.name}`,
    `lightning about ${Math.max(1, Math.round(s.perMin))} a minute ${s.where || 'inside'}`,
    `winds ${Math.round(s.windMS)} m/s · ${s.widthKm.toLocaleString('en-US')} km across`,
    `at ${fmtLatLon(s.lat * DEG, ((s.lon * DEG + 180) % 360) - 180, 1)}`,
  ];
}

/** A storm target's info, as the pilot's targetInfo gives a target ({ name, kind, kindLabel, p, R, storm }), or null (no such world or storm). */
export function stormTarget(scene, id) {
  const m = /^storm:(.+):(storm|great|L[0-9a-z]+)$/.exec(String(id || ''));
  const b = m && scene.byId[m[1]];
  const s = b ? giantStorms(b, scene.mt || 0).find((x) => x.which === m[2]) : null;
  if (!s) return null;
  const { p } = stormPlace(b, s, true); // (where its lightning is: a great storm's eyewall)
  return { name: s.name, kind: 'storm', kindLabel: `${s.kind}${ageText(s) ? ` (${ageText(s)})` : ''} · lightning ${Math.max(1, Math.round(s.perMin))} a minute${s.where ? ` ${s.where}` : ''} · in the clouds of ${b.name}`, p, R: 0, storm: s };
}
