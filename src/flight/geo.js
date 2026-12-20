// Coordinates on the worlds: latitude and longitude, the same everywhere (the HUD under the compass, the system map's
// world view, bookmarks and targets). One frame: the world's own, turning with it (world3d.js's toBody/fromBody), north
// toward its spin axis (body.axis, the poles the map draws), longitude 0 on the first axis of body.basis (the frame
// relief(), the ground's texture and the map's ball all read), east positive, so a place keeps its coordinates as the
// world turns. Degrees out, kilometers for heights (above the world's radius, as relief() has them).
import { v3, latLon, atLatLon, toBody, fromBody, relief, solid } from './world3d.js';

const DEG = 180 / Math.PI;

/** A longitude in degrees brought to (-180, 180]. */
export function wrapLon(d) {
  let x = ((d + 180) % 360 + 360) % 360 - 180;
  if (x === -180) x = 180;
  return x;
}

/** The body-fixed unit direction for a latitude and longitude (degrees): relief(body, n)'s n. */
export const dirOf = (body, lat, lon) => atLatLon(body, lat / DEG, lon / DEG);

/** { lat, lon } (degrees) of a body-fixed unit direction (as relief()'s n). */
export function latLonOfDir(body, n) {
  const q = latLon(body, n);
  return { lat: q.lat * DEG, lon: wrapLon(q.lon * DEG) };
}

/**
 * Where a world-space point (km, the scene's frame) is over a world: { lat, lon (degrees), alt (km above its radius,
 * negative under it) }. Turns with the world, so it holds for a point on the ground as the ground goes round.
 */
export function latLonOf(body, worldPos) {
  const d = v3.sub(worldPos, body.c), len = v3.len(d);
  if (len < 1e-9) return { lat: 0, lon: 0, alt: -body.R };
  return { ...latLonOfDir(body, toBody(body, v3.mul(d, 1 / len))), alt: len - body.R };
}

/** The inverse: the world-space point (km) at a latitude and longitude (degrees), alt km above the world's radius. */
export function posOf(body, lat, lon, alt = 0) {
  return v3.add(body.c, v3.mul(fromBody(body, dirOf(body, lat, lon)), body.R + alt));
}

/**
 * The latitude and longitude under a point on the map's ball: dx, dy the point's place on the disk (the ball's radius
 * 1, y up) as the camera { r, u, f } sees it, as the map paints it (paintBall). null off the ball.
 */
export function latLonOnBall(body, cam, dx, dy) {
  const q = dx * dx + dy * dy;
  if (q > 1) return null;
  const nz = Math.sqrt(1 - q), w = v3.add(v3.add(v3.mul(cam.r, dx), v3.mul(cam.u, dy)), v3.mul(cam.f, -nz));
  return latLonOfDir(body, toBody(body, w));
}

/** How many decimals tell a place to a resolution of resKm on a world (0 to 5: the last, a meter or so on the Earth). */
export function decimalsRes(body, resKm) {
  const kmPerDeg = (body.R * Math.PI) / 180;
  return Math.max(0, Math.min(5, Math.ceil(Math.log10(kmPerDeg / Math.max(1e-4, resKm)) - 1e-9)));
}
/** How many decimals a readout wants at a height over a world: a place told to about a fiftieth of the height, to a meter on the ground. 0 to 5. */
export const decimalsFor = (body, altKm) => decimalsRes(body, Math.max(0.001, Math.max(0, altKm) / 50));

/**
 * "12.345°N 101.230°W" (or "12°N 101°W"): lat and lon in degrees to `dec` decimals. The equator, the prime meridian and
 * the date line (180) carry no letter, as a ship's chart has them; a longitude rounding to 180 reads 180, never -180.
 */
export function fmtLatLon(lat, lon, dec = 2) {
  const f = (v, pos, neg, edge) => {
    let s = Math.abs(v).toFixed(dec);
    if (edge && Number(s) >= edge) s = edge.toFixed(dec);
    return `${s}°${Number(s) === 0 || Number(s) === edge ? '' : v >= 0 ? pos : neg}`;
  };
  return `${f(lat, 'N', 'S', 0)} ${f(lon, 'E', 'W', 180)}`;
}

/** How far out from a world its readout shows, in its radii (Elite-like: from the orbital range down). */
export const COORD_RANGE = 3;

/**
 * What the HUD says under the compass: { text, lat, lon, alt, body } for a point near a world (not a star), else null. In deep space, and
 * beyond COORD_RANGE radii of every world, nothing.
 */
export function coordsAt(scene, p) {
  let best = null, bd = Infinity;
  for (const b of scene.bodies) {
    if (b.kind === 'star') continue;
    const d = v3.len(v3.sub(p, b.c)) - b.R;
    if (d < bd) { bd = d; best = b; }
  }
  if (!best || bd > best.R * (COORD_RANGE - 1)) return null;
  const q = latLonOf(best, p);
  // (the digits by the height over the ground below, not over the world's radius: a meter on the ground, on a mountain too)
  const ground = solid(best) ? Math.max(0, relief(best, dirOf(best, q.lat, q.lon))) : 0, dec = decimalsFor(best, q.alt - ground);
  return { ...q, body: best, text: fmtLatLon(q.lat, q.lon, dec) };
}
