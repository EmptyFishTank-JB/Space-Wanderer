// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// Gravity drive drops at a targeted resource site: out SITE_GLIDE_KM, then a glide in to SITE_END_KM, nose on the site;
// the rings in general: dropped a few km off the plane, not 150; stations and worlds keep the drops they had.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { neighbors } from '../src/space/galaxy.js';
import { ringOf, sitesInSystem } from '../src/flight/rings.js';
import { makeCraft, flyStep, toWorld, siteGlideFor, glideInfo, SITE_GLIDE_KM, SITE_END_KM, RING_LAND_KM, DROP_KM, safeDropMin } from '../src/flight/craft.js';
import { stationIn } from '../src/space/ports.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0, fwd: 0 };
function ringed() {
  const s = fresh('site-drop-tests'), seed = s.space.galaxySeed;
  for (const c of [{ id: s.space.systemId }, ...neighbors(seed, s.space.pos, 60, data.space)]) {
    const sc = systemScene(seed, c.id, data.space, 3e6), sites = sitesInSystem(sc);
    if (sites.length && ringOf(sc, sites[0].ring.body)) return { sc, site: sites[0], ring: ringOf(sc, sites[0].ring.body) };
  }
  throw new Error('no ringed world near');
}
// a ship in gravitational cruise `h` km over the site (along the ring's axis), heading down at it
function inbound(ring, site, h) {
  const at = v3.add(site.p, v3.mul(ring.axis, h));
  const c = makeCraft('ship', at, v3.mul(ring.axis, -1), ring.e1);
  Object.assign(c, { mode: 'gravity', sc: 30, throttle: 0.5, fuel: 1 });
  return c;
}

test('a drop at a targeted extraction site glides in and ends a few km from it, facing it', () => {
  const { sc, site, ring } = ringed();
  const c = inbound(ring, site, 400);
  c.glideTo = siteGlideFor(sc, { id: site.id, name: site.name, p: site.p });
  for (let i = 0; i < 400 && c.mode === 'gravity'; i++) flyStep(sc, c, I, 0.1);
  assert.equal(c.mode, 'glide', 'the drop is a glide');
  const d0 = v3.len(v3.sub(toWorld(sc, c.fr, c.p), site.p));
  assert.ok(Math.abs(d0 - SITE_GLIDE_KM) < 1, `starts ${d0.toFixed(1)} km out`);
  assert.ok(glideInfo(sc, c).site, 'the HUD has its readout');
  for (let i = 0; i < 4000 && c.mode === 'glide'; i++) flyStep(sc, c, I, 0.1);
  assert.equal(c.mode, 'normal', 'ends by itself');
  const P = toWorld(sc, c.fr, c.p), d = v3.len(v3.sub(P, site.p));
  assert.ok(d >= 3 && d <= 10 && Math.abs(d - SITE_END_KM) < 0.5, `ends ${d.toFixed(2)} km out`);
  const nose = v3.norm(v3.sub(toWorld(sc, c.fr, v3.add(c.p, c.f)), P)), to = v3.norm(v3.sub(site.p, P));
  assert.ok(v3.dot(nose, to) > 0.98, 'facing the site');
  assert.ok(v3.len(c.v) > 0 && v3.len(c.v) <= c.spec.vmax, 'at a sensible speed');
});

test('a new target cancels the site glide gently', () => {
  const { sc, site, ring } = ringed();
  const c = inbound(ring, site, 400);
  c.glideTo = siteGlideFor(sc, { id: site.id, name: site.name, p: site.p });
  for (let i = 0; i < 400 && c.mode === 'gravity'; i++) flyStep(sc, c, I, 0.1);
  assert.equal(c.mode, 'glide');
  c.glideTo = { id: null };
  flyStep(sc, c, I, 0.1);
  assert.equal(c.mode, 'normal');
  assert.match(c.msg, /target changed/);
});

test('into the rings with no site targeted: dropped a few km off the plane, not 150', () => {
  const { sc, ring } = ringed();
  const rr = (ring.inner + ring.outer) / 2;
  let c;
  for (let k = 0.3; k < 0.9; k += 0.05) {
    const at = v3.add(ring.body.c, v3.add(v3.mul(ring.e1, ring.inner + (ring.outer - ring.inner) * k), v3.mul(ring.axis, 120)));
    c = makeCraft('ship', at, v3.mul(ring.axis, -1), ring.e1);
    Object.assign(c, { mode: 'gravity', sc: 30, throttle: 0.5, fuel: 1 });
    flyStep(sc, c, I, 0.05);
    if (c.mode === 'normal') break;
  }
  assert.equal(c.mode, 'normal');
  const z = Math.abs(v3.dot(v3.sub(toWorld(sc, c.fr, c.p), ring.body.c), ring.axis));
  assert.ok(z <= RING_LAND_KM + 1, `${z.toFixed(1)} km off the plane`);
  assert.ok(rr > 0);
});

test('a station drop keeps its exact distance, and a drop over a world is unchanged', () => {
  const s = fresh('site-drop-tests');
  let id = s.space.systemId;
  if (!stationIn(s.space.galaxySeed, id, data.space)) for (const n of neighbors(s.space.galaxySeed, s.space.pos, 150, data.space)) if (stationIn(s.space.galaxySeed, n.id, data.space)) { id = n.id; break; }
  const sc = systemScene(s.space.galaxySeed, id, data.space, 2e6), st = sc.station;
  const km = Math.max(14, safeDropMin(st) + 2);
  assert.ok(km < DROP_KM);
  const c = makeCraft('ship', v3.add(st.c, v3.mul(st.axis, km)), v3.mul(st.axis, -1));
  Object.assign(c, { mode: 'gravity', sc: 3, throttle: 0.5 });
  flyStep(sc, c, { ...I, sc: true }, 0.1);
  assert.equal(c.mode, 'normal');
  assert.ok(Math.abs(v3.len(v3.sub(toWorld(sc, c.fr, c.p), st.c)) - km) < 0.1, 'the exact distance');
  assert.match(c.msg, new RegExp(`${km.toFixed(1)} km from`));
  // a world: heading down at it with nothing targeted, the drop is the ordinary one at its drop altitude
  const b = sc.bodies.find((x) => x.kind !== 'star');
  const p = v3.add(b.c, v3.mul(v3.norm([1, 0.3, 0.2]), b.R + 40000)), w = makeCraft('ship', p, v3.mul(v3.norm([1, 0.3, 0.2]), -1));
  Object.assign(w, { mode: 'gravity', sc: 300, throttle: 1, fuel: 1 });
  for (let i = 0; i < 3000 && w.mode === 'gravity'; i++) flyStep(sc, w, I, 0.1);
  assert.equal(w.mode, 'normal');
  assert.match(w.msg, /Dropped out over|Too close|Emergency|Dropped to normal/);
});
