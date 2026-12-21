// The survey ship's command deck, simplified: no helm, nav or scanner consoles, a plain bollard on the centerline ahead of the helm seat,
// and no mullions in the canopy glass.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { data } from './helpers.mjs';
import { buildWorld, roomPoint, walkable } from '../src/walk/world.js';
import { BOLLARD, HELM_SEAT_D } from '../src/walk/furniture.js';

const S = JSON.parse(readFileSync(new URL('../data/ship3d.json', import.meta.url)));
const w = buildWorld(S, data), br = w.rooms.bridge;

test('the bridge has no helm, nav or scanner console blocks (the log terminal stays)', () => {
  const kinds = br.items.map((i) => i.kind);
  for (const k of ['helm', 'nav', 'scanner']) assert.ok(!kinds.includes(k), `${k} is gone`);
  assert.ok(kinds.includes('terminal'));
});

test('one bollard stands on the bridge centerline, ahead of the seat, sized as asked', () => {
  const bs = br.solids.filter((s) => s.kind === 'bollard');
  assert.equal(bs.length, 1);
  const b = bs[0], mid = (br.y[0] + br.y[1]) / 2, seat = roomPoint(br, br.len / 2, HELM_SEAT_D);
  assert.ok(Math.abs(b.y - mid) < 1e-9, 'on the centerline');
  assert.ok(Math.abs(seat[1] - b.y) < 1e-9 && b.x > seat[0], 'straight ahead of the seat');
  assert.ok(BOLLARD.r * 2 >= 0.1 && BOLLARD.r * 2 <= 0.12 && BOLLARD.h >= 0.9 && BOLLARD.h <= 1.0 && BOLLARD.ball * 2 >= 0.18 && BOLLARD.ball * 2 <= 0.2);
  assert.ok(Math.abs(b.z[1] - b.z[0] - BOLLARD.h) < 1e-9);
  // the ball's top is under the seated eye (the horizon of the view)
  assert.ok(b.z[1] + BOLLARD.ball * 1.8 < br.z[0] + 1.6);
});

test('you can sit at the seat and walk the bridge, but not through the bollard', () => {
  const seat = roomPoint(br, br.len / 2, HELM_SEAT_D), b = br.solids.find((s) => s.kind === 'bollard');
  assert.ok(walkable(w, br.deck, seat[0], seat[1]), 'the seat is clear');
  assert.ok(!walkable(w, br.deck, b.x, b.y), 'the column blocks');
  assert.ok(walkable(w, br.deck, -25.6, 2.6), 'the navigator has a place');
});

test('the canopy glass has no mullions', () => {
  const cap = br.openings.x1.find((o) => o.kind === 'canopy');
  assert.equal(cap.bare, true);
});
