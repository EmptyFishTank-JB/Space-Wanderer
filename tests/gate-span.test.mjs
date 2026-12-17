// A water gate counts across its whole structure (the user: passing a gate near its outer ends was missed).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { WATER, gateSpan } from '../src/flight/watertrack.js';
import { ringGateMesh, archGateMesh } from '../src/flight/watermesh.js';

const halfSpan = (poly) => Math.max(...poly.flatMap((p) => p.pts).map((v) => Math.abs(v[1])));

test('the seeded courses\' gates count out to the ends of the ring and the arch', () => {
  assert.ok(WATER.halfWidth >= halfSpan(ringGateMesh('next', 0, 0)), 'the ring');
  assert.ok(WATER.halfWidth >= halfSpan(archGateMesh('next', 0, 0, 'check')), 'the arch');
});

test('a file course\'s gates count across their piece\'s whole width', () => {
  const table = JSON.parse(fs.readFileSync('data/harbor-run-pieces.json', 'utf8'));
  const course = JSON.parse(fs.readFileSync('assets/models/harbor-run/course.json', 'utf8'));
  for (const g of course.gates) {
    const P = (table.pieces || table)[g.prop];
    const w = Math.max(Math.abs(P.bounds[0][1]), Math.abs(P.bounds[1][1]));
    assert.ok(gateSpan(g, table) >= w - 1e-9, `${g.prop}: ${gateSpan(g, table)} against ${w}`);
    assert.ok(gateSpan(g, table) >= g.halfWidth);
  }
});
