// Tamsin's coast and its port: the land meets the sea at sea level (no cliff of hundreds of meters over the water),
// Port Merrow stands low by the sea, and a craft that meets a wall of rising ground bounces off it rather than being lifted onto it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, relief, wetAt, v3 } from '../src/flight/world3d.js';
import { makeCraft, flyStep, placeOnGround, altitude } from '../src/flight/craft.js';

const at = mavisAt(MW1_SEED, data.space);
const scene = systemScene(MW1_SEED, at.systemId, data.space, 0);
const body = scene.byId.pw, site = scene.bases.find((b) => b.city);
const frame = (n) => { const e = v3.norm(v3.cross(Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], n)); return [e, v3.cross(n, e)]; };
const along = (n, e, f, a, km) => { const t = v3.add(v3.mul(e, Math.cos(a)), v3.mul(f, Math.sin(a))); return v3.norm(v3.add(v3.mul(n, Math.cos(km / body.R)), v3.mul(t, Math.sin(km / body.R)))); };

test('Tamsin has plates, so its coast is the contour of its own ground', () => {
  assert.ok(body.seas && body.relief > 0);
  assert.ok(relief(body, site.nb) < 0.06, `Port Merrow sits ${(relief(body, site.nb) * 1000).toFixed(0)} m up`);
});

test('Port Merrow is a port: low ground with the sea within 40 km', () => {
  const [e, f] = frame(site.nb);
  let near = Infinity;
  for (let a = 0; a < 32; a++) for (let d = 0; d <= 40; d += 0.5) if (wetAt(body, along(site.nb, e, f, (a / 32) * Math.PI * 2, d))) { near = Math.min(near, d); break; }
  assert.ok(near < 40, `the nearest sea is ${near} km off`);
});

test('the land meets the sea low: the ground a few hundred meters in from any shore is within 60 m of the sea', () => {
  const [e, f] = frame(site.nb);
  let shores = 0, worst = 0;
  for (let a = 0; a < 48; a++) {
    let prev = null;
    for (let d = 0; d <= 120; d += 0.25) {
      const n = along(site.nb, e, f, (a / 48) * Math.PI * 2, d), w = wetAt(body, n);
      if (prev === false && w) { shores++; worst = Math.max(worst, relief(body, prev_n)); }
      var prev_n = n; prev = w;
    }
  }
  assert.ok(shores > 3, `shores found: ${shores}`);
  assert.ok(worst < 0.06, `the highest ground a step from the water is ${(worst * 1000).toFixed(0)} m`);
});

test('a craft meeting ground that rises a few hundred meters at once is stopped, not lifted onto it', () => {
  const sc = systemScene(MW1_SEED, at.systemId, data.space, 0), b = sc.byId.pw, s = sc.bases.find((x) => x.city);
  const c = makeCraft('ship', [0, 0, 0]);
  placeOnGround(sc, c, b.id, s.nb);
  c.mode = 'normal'; c.gear = true; c.p = v3.mul(v3.norm(c.p), v3.len(c.p) + 0.02);
  const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
  flyStep(sc, c, I, 0.05);
  const r0 = v3.len(c.p);
  b.flats = [...(b.flats || []), { n: v3.norm(c.p), r: 5, h: relief(b, v3.norm(c.p)) + 0.5 }]; // (a cliff: 500 m of ground under it at a stroke)
  c.v = v3.add(c.v, [0.05, 0, 0]);
  flyStep(sc, c, I, 0.05);
  assert.ok(v3.len(c.p) - r0 < 0.05, `lifted ${((v3.len(c.p) - r0) * 1000).toFixed(0)} m onto the ledge`);
  assert.ok(/cliff/i.test(c.msg || ''), c.msg);
});
