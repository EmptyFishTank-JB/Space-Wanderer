// A giant's face for the system map, from the flight's own clouds (2026-12-31, the owner: "Is the planet map and the actual planet the same?"). The map's
// ball was painted from the world's texture: a look's painting (the ice giant beside Mavis 1102 has a dark spot at 41°N and white ovals the weather has
// no storm for) or a generated giant's fixed spot, and none of it moved, while the flight draws a giant from its field (giantflow.js: the jets, the
// weather's storm where the weather has it at mission time, the great storm, the seeded ovals). Here the field is sampled once over the texture's
// latitude-longitude grid (the same grid the ball reads), at the weather clock and mission time, as a job a few milliseconds a frame (the whole is
// ~0.4 s: 131 thousand samples), kept and made again every FACE_S of mission time (a storm drifts a twentieth of a degree in that). Until the first is
// made the ball keeps its texture. Its storms are the card's (giant-storm.js stormCard: ovals the bands flow round, their wakes; 2026-12-31), whichever draws the flight.
import { giantField, giantFieldJob, hasGiantField, flowFrame, unlitAt } from './giantflow.js';
import { bodyTextureLater, TEX_W, TEX_H } from '../render/celestial.js';
import { stormCard } from './giant-storm.js';

/** s of mission time a face holds for. */
export const FACE_S = 600;
/** ms of work a call (a frame) at most. */
export const FACE_MS = 6;
/** How high the field is read from (km): the relief drawn at its tallest, as seen from far off (giantflow.js relX). */
const ALT_KM = 1e5;
const faces = new Map();

/** The weather clock for a scene (render.js weatherTime's, for the game's scene: its mission time and the clouds' lead on it). */
export const weatherClock = (scene) => (scene.mt || 0) + (scene.wlead || 0);

function* faceJob(b, tex, sysSeed, wt, mt, out) {
  const GF = hasGiantField(b, sysSeed) ? giantField(b, tex, sysSeed) : yield* giantFieldJob(b, tex, sysSeed);
  const FR = flowFrame(GF, wt, mt, ALT_KM), q = [0, 0, 0, 0], R = GF.R || b.R;
  for (let j = 0; j < TEX_H; j++) {
    const lat = (j / (TEX_H - 1) - 0.5) * Math.PI, cl = Math.cos(lat), sl = Math.sin(lat);
    // (a texel's km across here, and the streaks no finer than 16 of them: none of the face's fine grain at the map's size)
    const kmPx = Math.max(1, (2 * Math.PI * R * Math.max(0.05, cl)) / TEX_W), cr = GF.cr[Math.round((lat / Math.PI + 0.5) * (GF.cr.length - 1))];
    for (let i = 0; i < TEX_W; i++) {
      const lon = ((i + 0.5) / TEX_W) * Math.PI * 2;
      unlitAt(GF, FR, cl * Math.cos(lon), cl * Math.sin(lon), sl, kmPx, kmPx * 16 * cr, q, stormCard); // (its storms the card's: giant-storm.js)
      const o = (j * TEX_W + i) * 3;
      out[o] = q[0]; out[o + 1] = q[1]; out[o + 2] = q[2];
    }
    yield;
  }
}

/**
 * The face of giant b (a scene's body) for the map at weather clock wt and mission time mt: { data (TEX_W x TEX_H x 3, the texture's grid), stamp (changes
 * each time a new one is made) }, or null while the first is being made (or its texture isn't built yet). Each call works on it for up to `ms`.
 */
export function giantMapFace(b, sysSeed, wt, mt, ms = FACE_MS) {
  const key = `${b.id}:${b.seed}:${sysSeed}:${Math.floor(mt / FACE_S)}`;
  let F = faces.get(b.id);
  if (!F) { F = { key: null, data: null, stamp: 0, job: null, jobKey: null, buf: null }; faces.set(b.id, F); if (faces.size > 6) faces.delete(faces.keys().next().value); }
  if (F.key === key && F.data) return F;
  if (F.jobKey !== key) {
    const tex = bodyTextureLater(b.b || b, sysSeed);
    if (!tex) return F.data ? F : null;
    F.buf = new Uint8ClampedArray(TEX_W * TEX_H * 3);
    F.job = faceJob(b, tex, sysSeed, wt, mt, F.buf); F.jobKey = key;
  }
  const t0 = performance.now();
  while (F.job && performance.now() - t0 < ms) {
    if (F.job.next().done) { F.data = F.buf; F.key = key; F.stamp++; F.job = null; F.jobKey = null; F.buf = null; }
  }
  return F.data ? F : null;
}

/** The whole face at once (the tools' and the tests' pictures, which have no frames to spread it over). */
export function giantMapFaceNow(b, sysSeed, wt, mt) {
  let F = null;
  for (let i = 0; i < 1e4 && !(F && faces.get(b.id).key === `${b.id}:${b.seed}:${sysSeed}:${Math.floor(mt / FACE_S)}`); i++) F = giantMapFace(b, sysSeed, wt, mt, 1e4);
  return F;
}
