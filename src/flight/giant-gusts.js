// Gusts in a gas giant's air: the turbulent part of the wind that the mean winds (atmosphere.js sampleAir) leave out, felt
// by a craft whether it flies through the air or drifts with it. Built on atmosphere.js turbulenceAt (the shear between the
// cloud layers, the jets' edges, the storms, the great storm's eyewall and bands), grown by depth (the denser the air, the
// harder each gust shoves), by how fast the wind blows and by the storms. Pure and deterministic: a function of the world,
// the place and mission time, so a replay or another reader (the Redline Burn's guidance, the camera) gets the same gusts.
//
//   gustAt(body, p, mt, air?) -> { gust, gustMS, intensity, couple, turb, storm, depthK, windMS, airK }
//     body: the giant (a scene body: R, g, axis, basis, seed); p: body-fixed km from its middle (the frame the flight is in near
//     a giant, as atmosphere.js airAt takes); mt: mission time (s); air: airAt(body, p, mt) if the caller has it already.
//     gust      the gust's velocity, a body-fixed vector in km/s (add it to the wind: what the air does to a craft right now)
//     gustMS    its size in m/s
//     intensity 0..1, how rough the air is here: 0 out of the air; ~0.1 to 0.2 in calm cloud-top air; 0.5 and up along a
//               storm's wall or deep down; 1 in the great storm's eyewall far down
//     couple    1/s: how fast the gust drags a craft at rest in the air toward it (its acceleration is gust * couple), by the
//               density; a craft moving through the air feels it more (couplingAt)
//     turb, storm (atmosphere.js's, 0..1), depthK (0 at a tenth of a bar, 1 at a hundred), windMS (the mean wind's speed),
//     airK (0..1: how much air there is to gust at all)
//   couplingAt(g, vrelMS) -> 1/s: a gust's coupling at an airspeed (a craft through the air at speed is shoved harder).
//   gustShakeCam(cam, k, t, seed) -> the camera turned by a small smooth shake of strength k (0..1): the view's own share.
import { airAt, weatherOf, turbulenceAt, PA_PER_BAR } from './atmosphere.js';
import { latLon, v3, rotate } from './world3d.js';

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** The gusts' frequencies (Hz) and weights: a slow shove of several seconds, the lurches, the chop, the rumble. */
export const GUST_HZ = [0.11, 0.27, 0.63, 1.5, 3.7], GUST_W = [1, 0.75, 0.5, 0.28, 0.14];
/** km: how far through the air a gust's pattern changes (flying through it, the gusts come faster). */
export const GUST_KM = 2.5;
/** kg/m³: the density the coupling is measured against (Mavis 1102's at its 1-bar level). */
const RHO0 = 0.17;

/** A smooth zero-mean noise in time and along a path (each axis its own phases), about -1..1. */
function noise(seed, axis, t, s) {
  let n = 0, wsum = 0;
  for (let i = 0; i < GUST_HZ.length; i++) {
    const ph = ((Math.imul(seed + 977 * axis + 131 * i, 2654435761) >>> 0) / 4294967296) * Math.PI * 2;
    n += GUST_W[i] * Math.sin(Math.PI * 2 * GUST_HZ[i] * t + s * (1 + 0.6 * i) + ph);
    wsum += GUST_W[i];
  }
  return (n / wsum) * 1.6;
}

/** The gust's coupling (1/s) at a density (kg/m³) and an airspeed (m/s): at rest 0.4/s at Mavis 1102's 1-bar air. */
export function couplingAt(density, vrelMS = 0) {
  return 0.4 * Math.max(0.3, Math.min(3, Math.sqrt(density / RHO0))) * (1 + Math.min(2, Math.max(0, vrelMS) / 150));
}

/** The gusts at a place: see the header. Pure. */
export function gustAt(body, p, mt, air = null) {
  const a = air || airAt(body, p, mt), bar = a.pressurePa / PA_PER_BAR;
  const airK = clamp01((Math.log10(Math.max(1e-9, bar)) + 3) / 1.7); // (none above a thousandth of a bar, all of it by a twentieth)
  const n = v3.norm(p), { lat, lon } = latLon(body, n);
  const T = turbulenceAt(weatherOf(body), body.g || 24, lat, lon, a.altKm, mt);
  const depthK = clamp01((Math.log10(Math.max(1e-9, bar)) + 1) / 3), windMS = v3.len(a.wind) * 1000;
  // (some roughness wherever there's air; the shear and the storms most of it; deeper and in fast wind rougher still)
  const intensity = clamp01((0.1 + 0.3 * depthK + 0.6 * T.turb + 0.3 * T.storm + 0.12 * Math.min(1, windMS / 200)) * (0.65 + 0.55 * depthK)) * airK;
  const amp = intensity * (6 + 30 * intensity); // m/s
  // the noise in the world's east, north and up there, its pattern carried with the place (so flying through it, it comes faster)
  const ax = body.axis || [0, 0, 1], e0 = v3.cross(ax, n), el = v3.len(e0);
  const east = el > 1e-9 ? v3.mul(e0, 1 / el) : v3.norm(v3.cross([1, 0, 0], n)), north = v3.cross(n, east);
  const seed = (body.seed || 1) % 100003, s = (p[0] * 0.7 + p[1] * 1.3 + p[2] * 0.9) / GUST_KM;
  const upK = 0.55 + 0.45 * T.storm; // (the storms' up- and downdrafts as strong as their sideways gusts)
  const ge = noise(seed, 0, mt, s) * amp, gn = noise(seed, 1, mt, s * 1.1) * amp, gu = noise(seed, 2, mt, s * 0.9) * amp * upK;
  const gust = v3.mul(v3.add(v3.add(v3.mul(east, ge), v3.mul(north, gn)), v3.mul(n, gu)), 0.001);
  return { gust, gustMS: Math.hypot(ge, gn, gu), intensity, couple: couplingAt(a.density, 0), turb: T.turb, storm: T.storm, depthK, windMS, airK };
}

/**
 * The camera shaken by the air (k 0..1, gustAt's intensity as the craft felt it): small smooth turns about its own axes, a
 * slow lurch and a fast chop (up to about 0.9° and 0.25°), at time t (s). Returns a new camera, or cam itself at k 0.
 */
export function gustShakeCam(cam, k, t, seed = 7) {
  if (!cam || !(k > 0.005)) return cam;
  const RAD = Math.PI / 180, a = (axis, hz, amp) => noise(seed + 17 * axis, axis, t * hz, 0) * amp * k * RAD;
  const yaw = a(0, 1, 0.5) + a(3, 4, 0.12), pitch = a(1, 1, 0.7) + a(4, 4, 0.18), roll = a(2, 1, 0.4) + a(5, 4, 0.1);
  const f1 = rotate(cam.f, cam.u, -yaw), r1 = rotate(cam.r, cam.u, -yaw);
  const f2 = rotate(f1, r1, pitch), u2 = rotate(cam.u, r1, pitch);
  const u3 = rotate(u2, f2, roll), r3 = v3.cross(f2, u3);
  return { ...cam, f: f2, r: r3, u: u3 };
}
