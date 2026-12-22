// Surface waypoints: a mark dropped at a latitude and longitude on a world (from its map, by the reticle, typed coordinates
// or a settlement), kept with the flight, and the one in use is the target (id 'wp:N'). Everything here is pure: the marks'
// list and its limits, parsing what a player types, the great-circle distance and bearing over the ground, where a mark is
// in the world, whether you have arrived, what packs into the save and what unpacks out of one (an old save: none).
// Coordinates are geo.js's: the world's own turning frame, north toward its axis, east positive.
import { v3, relief, solid } from './world3d.js';
import { dirOf, posOf, latLonOf, latLonOfDir, fmtLatLon, wrapLon } from './geo.js';

const RAD = Math.PI / 180, DEG = 180 / Math.PI;
/** The most marks kept. */
export const MAX_MARKS = 12;
/** Arrived: this near it over the ground (km), and no higher than this over it (km). */
export const ARRIVE_KM = 0.05, ARRIVE_H_KM = 0.12;
/** The marks within this of a spot on a map (km on the ground, at least a few degrees' share of the world) are "there": placing there picks the old one, holding over it clears it. */
export const NEAR_DEG = 1.5;
/** A mark's target id, and the reverse: its number, or null. */
export const wpId = (n) => `wp:${n}`;
export const wpNum = (id) => (typeof id === 'string' && /^wp:\d+$/.test(id) ? Number(id.slice(3)) : null);

/** An empty set of marks. */
export const newMarks = () => ({ seq: 0, list: [] });

/**
 * What a player typed as a place: "12.5N 101.2W", "12.5 N, 101.2 W", "-12.5, 101.2", "101.2W 12.5N" (the letters tell
 * which is which), "N12.5 W101.2". Decimal degrees; a letter or a sign, not both. { lat, lon } (lon -180..180) or null.
 */
export function parseLatLon(s) {
  if (typeof s !== 'string') return null;
  const txt = s.trim().replace(/[,;]/g, ' ');
  if (!txt) return null;
  // (the letter goes before each number or after each, not a mix: "N12.5 W101.2" or "12.5N 101.2W")
  const NUM = '([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+))', lead = /^[NSEW]/i.test(txt);
  const re = new RegExp(lead ? `([NSEW])\\s*${NUM}\\s*(?:°|deg)?` : `${NUM}\\s*(?:°|deg)?\\s*([NSEW])?`, 'gi'), got = [];
  let m;
  while ((m = re.exec(txt)) !== null) {
    if (m[0].trim() === '') { re.lastIndex++; continue; }
    const letter = ((lead ? m[1] : m[2]) || '').toUpperCase(), str = lead ? m[2] : m[1], num = Number(str);
    if (!Number.isFinite(num) || (letter && /^[+-]/.test(str))) return null; // (a sign and a letter both: which is it?)
    got.push({ letter, num });
  }
  if (got.length !== 2 || txt.replace(re, '').replace(/\s+/g, '') !== '') return null;
  let [a, b] = got;
  const isLat = (g) => g.letter === 'N' || g.letter === 'S', isLon = (g) => g.letter === 'E' || g.letter === 'W';
  if (isLon(a) || isLat(b)) [a, b] = [b, a]; // ("101.2W 12.5N")
  if (isLon(a) || isLat(b)) return null; // (two latitudes, or two longitudes)
  const val = (g) => (g.letter === 'S' || g.letter === 'W' ? -Math.abs(g.num) : g.letter ? Math.abs(g.num) : g.num);
  const lat = val(a), lon = val(b);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(wrapLon(lon) * 1e6) / 1e6 };
}

/** Whether a world can carry a mark (it has a ground). */
export const markable = (body) => !!body && body.kind !== 'star' && solid(body);

/**
 * The great-circle distance over the world's surface (km) and the initial bearing (degrees from north, clockwise east) from
 * one latitude/longitude to another (degrees), on a sphere of radius R.
 */
export function greatCircle(R, a, b) {
  const p1 = a.lat * RAD, p2 = b.lat * RAD, dl = (b.lon - a.lon) * RAD;
  const s = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  const c = 2 * Math.asin(Math.min(1, Math.sqrt(s)));
  const y = Math.sin(dl) * Math.cos(p2), x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return { d: c * R, ang: c, bearing: c < 1e-12 ? 0 : (Math.atan2(y, x) * DEG + 360) % 360 };
}

/** The ground's height at a mark (km over the world's radius; the sea's level where there's sea). */
const groundCache = new WeakMap();
export function groundKm(body, lat, lon) {
  if (!solid(body)) return 0;
  // (kept: a mark's place is fixed, and the HUD asks its height every frame)
  let c = groundCache.get(body);
  if (!c) groundCache.set(body, (c = new Map()));
  const key = `${lat},${lon},${body.terrainVersion || 1}`;
  let v = c.get(key);
  if (v === undefined) { v = Math.max(0, relief(body, dirOf(body, lat, lon))); if (c.size > 256) c.clear(); c.set(key, v); }
  return v;
}

/** Where a mark is in the scene (km, world frame) now: on the ground, going round with its world. null if its world isn't in the scene. */
export function markPos(scene, m) {
  const b = scene.byId[m.body];
  return b ? posOf(b, m.lat, m.lon, groundKm(b, m.lat, m.lon)) : null;
}

/** The marks in a system, on a world (id) if given. */
export const marksOn = (marks, sys, body = null) => marks.list.filter((m) => m.sys === sys && (body == null || m.body === body));
export const markById = (marks, id) => marks.list.find((m) => m.id === id) || null;

/**
 * Drop a mark: { sys, body, lat, lon, name? }. Returns { ok: true, mark, fresh } (fresh false when there was one there
 * already, within `nearKm`: that one is returned) or { ok: false, why: 'full' | 'bad' }. Named "MARK n" unless named.
 */
export function placeMark(marks, spec, nearKm = 0.2) {
  const lat = Number(spec.lat), lon = Number(spec.lon);
  if (!spec.sys || !spec.body || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return { ok: false, why: 'bad' };
  const R = spec.R || 1000;
  const old = marks.list.find((m) => m.sys === spec.sys && m.body === spec.body && greatCircle(R, m, { lat, lon }).d <= nearKm);
  if (old) return { ok: true, mark: old, fresh: false };
  if (marks.list.length >= MAX_MARKS) return { ok: false, why: 'full' };
  const n = ++marks.seq, mark = { n, id: wpId(n), name: spec.name ? String(spec.name).slice(0, 24) : `MARK ${n}`, sys: spec.sys, body: spec.body, lat: round5(lat), lon: round5(wrapLon(lon)) };
  marks.list.push(mark);
  return { ok: true, mark, fresh: true };
}
const round5 = (x) => Math.round(x * 1e5) / 1e5;

/** Take a mark off. Returns the mark that was, or null. */
export function removeMark(marks, id) {
  const i = marks.list.findIndex((m) => m.id === id);
  return i < 0 ? null : marks.list.splice(i, 1)[0];
}

/**
 * The mark nearest a spot on a world (within `km` over the ground), for the hold that clears it: the world's radius R, the spot's
 * latitude and longitude (degrees).
 */
export function markNear(marks, sys, bodyId, R, lat, lon, km) {
  let best = null, bd = km;
  for (const m of marksOn(marks, sys, bodyId)) { const d = greatCircle(R, m, { lat, lon }).d; if (d <= bd) { bd = d; best = m; } }
  return best;
}

/**
 * Where a point in the scene (km) stands to a mark: { d (km along the ground, great circle), bearing (degrees from north),
 * lat, lon, h (km over the ground at the mark, or over the sea), here: where it is } or null.
 */
export function surfaceTo(scene, m, p) {
  const b = scene.byId[m.body];
  if (!b || !markable(b)) return null;
  const here = latLonOf(b, p), gc = greatCircle(b.R, here, m);
  return { d: gc.d, bearing: gc.bearing, ang: gc.ang, lat: m.lat, lon: m.lon, h: here.alt, here };
}

/** Whether a point (km) has arrived at a mark: within ARRIVE_KM over the ground, and no higher than ARRIVE_H_KM over it. */
export function arrivedAt(scene, m, p) {
  const s = surfaceTo(scene, m, p);
  if (!s) return false;
  const b = scene.byId[m.body], g = groundKm(b, s.here.lat, s.here.lon);
  return s.d <= ARRIVE_KM && s.here.alt - g <= ARRIVE_H_KM;
}

/**
 * The compass heading to a mark (degrees from north) as the HUD's tape takes it: from the local north and east at a point
 * above the world (up: its unit vector from the world's middle, axis: the world's), toward the world point `to`.
 */
export function headingTo(axis, up, from, to) {
  let north = v3.sub(axis, v3.mul(up, v3.dot(axis, up)));
  if (v3.len(north) < 1e-6) return null;
  north = v3.norm(north);
  const east = v3.cross(north, up), d = v3.sub(to, from), h = v3.sub(d, v3.mul(up, v3.dot(d, up)));
  if (v3.len(h) < 1e-12) return null;
  return (Math.atan2(v3.dot(h, east), v3.dot(h, north)) * DEG + 360) % 360;
}

/** The world's settlements, as places to mark: [{ name, kind, lat, lon }], by name. (Aerostats float, stations orbit: neither is ground.) */
export function placesOn(scene, body) {
  if (!markable(body)) return [];
  return scene.bases.filter((x) => x.bodyId === body.id).map((x) => ({ name: x.name, kind: 'settlement', id: x.id, ...latLonOfDir(body, x.nb) })).sort((a, b) => a.name.localeCompare(b.name));
}

/** The line a mark's readout gives: "12.345°N 101.230°W". */
export const markText = (m, dec = 3) => fmtLatLon(m.lat, m.lon, dec);

/** A distance over the ground in words: meters under a kilometer, then km. */
export function fmtGround(km) {
  if (!Number.isFinite(km)) return '';
  if (km < 1) return `${Math.max(0, Math.round(km * 1000))} M`;
  if (km < 100) return `${km.toFixed(1)} KM`;
  return `${Math.round(km).toLocaleString('en-US')} KM`;
}

// ───────── the save ─────────
/** The marks as plain data for the save. */
export function packMarks(marks) {
  const m = marks || newMarks();
  return { seq: m.seq, list: m.list.map((x) => ({ n: x.n, name: x.name, sys: x.sys, body: x.body, lat: x.lat, lon: x.lon })) };
}
/** The marks from a save: whole ones kept, the rest dropped; a save from before them (or a bad one) has none. */
export function unpackMarks(o) {
  const out = newMarks();
  if (!o || !Array.isArray(o.list)) return out;
  const seen = new Set();
  for (const x of o.list) {
    if (!x || !Number.isInteger(x.n) || x.n < 1 || seen.has(x.n) || typeof x.sys !== 'string' || typeof x.body !== 'string') continue;
    if (!Number.isFinite(x.lat) || !Number.isFinite(x.lon) || Math.abs(x.lat) > 90 || Math.abs(x.lon) > 180) continue;
    if (out.list.length >= MAX_MARKS) break;
    seen.add(x.n);
    out.list.push({ n: x.n, id: wpId(x.n), name: typeof x.name === 'string' && x.name ? x.name.slice(0, 24) : `MARK ${x.n}`, sys: x.sys, body: x.body, lat: x.lat, lon: x.lon });
  }
  out.seq = Math.max(Number.isInteger(o.seq) ? o.seq : 0, ...out.list.map((x) => x.n), 0);
  return out;
}
