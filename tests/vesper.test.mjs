// The Vesper Ray (fauna.js): Mavis 1102's 9 m flyer of the main cloud deck. Its pods keep to the 0.6–1.4 bar band, one
// under each aerostat; its rays wheel within the pod; its wingbeat closes up into one shape, frame to frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3, latLon } from '../src/flight/world3d.js';
import { aerostatsOf } from '../src/flight/aerostat.js';
import { sampleAir, weatherOf, PA_PER_BAR } from '../src/flight/atmosphere.js';
import { VESPER, vesperPodsNear, vesperRaysOf, vesperRaysNear, vesperMesh, altForBar, hasVesperRays, FLAP_FRAMES } from '../src/flight/fauna.js';

const setup = () => { const s = fresh('vesper-a'), seed = s.space.galaxySeed, at = mavisAt(seed, data.space); const sc = systemScene(seed, at.systemId, data.space, 0); return { sc, mavis: aerostatsOf(sc)[0].body }; };
const barAt = (body, n, alt) => { const { lat, lon } = latLon(body, n); return sampleAir(weatherOf(body), body.g || 24, lat, lon, alt, 0).pressurePa / PA_PER_BAR; };

test('altForBar finds the height of a pressure', () => {
  const { mavis } = setup();
  for (const bar of [0.6, 1, 1.4]) assert.ok(Math.abs(barAt(mavis, mavis.basis[0], altForBar(mavis, bar)) - bar) < 0.01);
});

test('a pod under each aerostat, below it, in the band', () => {
  const { sc, mavis } = setup();
  assert.ok(hasVesperRays(mavis));
  for (const sp of aerostatsOf(sc)) {
    const pods = vesperPodsNear(sc, mavis, sp.P), pod = pods.find((q) => q.id === `vesper:${sp.id}`);
    assert.ok(pod, sp.id);
    assert.ok(pod.altKm < sp.altKm, 'under it');
    const bar = barAt(mavis, pod.n, pod.altKm);
    assert.ok(bar >= VESPER.bar[0] && bar <= VESPER.bar[1], `${bar}`);
    for (const q of pods) { const b = barAt(mavis, q.n, q.altKm); assert.ok(b >= VESPER.bar[0] - 0.01 && b <= VESPER.bar[1] + 0.01, `${q.id} ${b}`); }
  }
});

test('the rays wheel within their pod and turn with the world', () => {
  const { sc, mavis } = setup(), sp = aerostatsOf(sc)[0], pod = vesperPodsNear(sc, mavis, sp.P)[0];
  const C = v3.mul(pod.n, mavis.R + pod.altKm);
  for (const t of [0, 40, 300]) for (const r of vesperRaysOf(mavis, pod, t)) {
    assert.ok(v3.len(v3.sub(r.p, C)) < 0.7, 'within 700 m');
    assert.ok(Math.abs(v3.dot(r.f, r.u)) < 1e-6 && Math.abs(v3.len(r.f) - 1) < 1e-6);
    assert.ok(r.frame >= 0 && r.frame < FLAP_FRAMES);
  }
  const a = vesperRaysOf(mavis, pod, 10)[0], b = vesperRaysOf(mavis, pod, 11)[0];
  const v = v3.len(v3.sub(a.p, b.p)) * 1000;
  assert.ok(v > 3 && v < 14, `glides at ${v} m/s`);
  const near = vesperRaysNear(sc, mavis, C, 10);
  assert.ok(near.length >= pod.size);
  assert.equal(vesperRaysNear(sc, sc.bodies.find((b) => b.kind === 'planet' && b !== mavis) || mavis, [1e9, 0, 0], 0).length, 0);
});

test('its wingbeat: 9 m across, closed up at the root, the tips moving', () => {
  const tips = [];
  for (let f = 0; f < FLAP_FRAMES; f += 6) {
    const M = vesperMesh(f), ys = M.flatMap((p) => p.pts.map((q) => q[1]));
    assert.ok(Math.abs(Math.max(...ys) - VESPER.span / 2) < 0.05);
    tips.push(Math.max(...M.flatMap((p) => p.pts.filter((q) => q[1] > 4.4).map((q) => q[2]))));
  }
  assert.ok(Math.max(...tips) - Math.min(...tips) > 1.5, 'the tips sweep');
});
