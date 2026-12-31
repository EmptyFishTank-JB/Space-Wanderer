// Finding the storms in a giant (2026-12-31, the owner: "Is the planet map and the actual planet the same? ... it's a little hard to find a storm"): the
// storms the weather actually has at a moment (atmosphere.js: the weather's storm, drifting at its own rate, and its great storm where it has one,
// greatstorm.js), where they are on the world and in space, how strong, and how much lightning they make (lightning3d.js and render.js storm(): the bolts
// near you, the deep flashes, the walking ones, all by how stormy the air is). The same model the flight's weather, its clouds (giantflow.js vortices)
// and its lightning (render.js stormFlashes) read, at the same mission time; so a storm marked on the system map is where the flight has it.
//
// A storm's target id: `storm:<bodyId>:storm` or `storm:<bodyId>:great`. Pure.
import { v3, solid, atLatLon, fromBody } from './world3d.js';
import { weatherOf, greatOf } from './atmosphere.js';
import { greatAt, greatCenter } from './greatstorm.js';
import { lightningOf, deepChance, bgChance, spiderChance } from './lightning3d.js';
import { fmtLatLon } from './geo.js';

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
  const S = W.storm;
  if (S) {
    const lat = S.latitude, lon = wrap(S.longitude + S.driftRadS * mt), perMin = flashesPerMin(W, 1, lat);
    out.push({ id: `storm:${b.id}:storm`, which: 'storm', kind: 'storm', name: W.storm.name || (b.type === 'ice_giant' ? 'Dark storm' : 'Storm'), body: b.id, lat, lon, widthKm: Math.round(2 * 1.5 * S.width * b.R), windMS: Math.abs(S.windMS), storm: 1, perMin, strength: Math.min(1, perMin / full) });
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
  return out;
}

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
    s.name, `${s.kind} · ${b.name}`,
    `lightning about ${Math.max(1, Math.round(s.perMin))} a minute ${s.where || 'inside'}`,
    `winds ${Math.round(s.windMS)} m/s · ${s.widthKm.toLocaleString('en-US')} km across`,
    `at ${fmtLatLon(s.lat * DEG, ((s.lon * DEG + 180) % 360) - 180, 1)}`,
  ];
}

/** A storm target's info, as the pilot's targetInfo gives a target ({ name, kind, kindLabel, p, R, storm }), or null (no such world or storm). */
export function stormTarget(scene, id) {
  const m = /^storm:(.+):(storm|great)$/.exec(String(id || ''));
  const b = m && scene.byId[m[1]];
  const s = b ? giantStorms(b, scene.mt || 0).find((x) => x.which === m[2]) : null;
  if (!s) return null;
  const { p } = stormPlace(b, s, true); // (where its lightning is: a great storm's eyewall)
  return { name: s.name, kind: 'storm', kindLabel: `${s.kind} · lightning ${Math.max(1, Math.round(s.perMin))} a minute${s.where ? ` ${s.where}` : ''} · in the clouds of ${b.name}`, p, R: 0, storm: s };
}
