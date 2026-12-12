import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { buildIndex, render } from '../tools/scores-index.mjs';
import { deliveredEntries, inputSpec } from '../src/dev/audio-catalog.js';

test('dev/scores.json lists every folder in proposals/scores/ (run node tools/scores-index.mjs)', () => {
  const file = readFileSync(new URL('../dev/scores.json', import.meta.url), 'utf8');
  assert.equal(file, render(buildIndex()), 'dev/scores.json is out of date: run node tools/scores-index.mjs');
  const dirs = readdirSync(new URL('../proposals/scores/', import.meta.url));
  assert.deepEqual(JSON.parse(file).map((s) => s.id), dirs.sort());
  assert.ok(dirs.includes('far-shore'));
});

test('each delivered score is a class with setActive and dispose, and the page can list it', () => {
  for (const s of buildIndex()) {
    const js = readFileSync(new URL(`../${s.module}`, import.meta.url), 'utf8');
    assert.match(js, /export\s+class\s+\w+/, `${s.id}: exports a class`);
    assert.match(js, /\bsetActive\s*\(/, `${s.id}: setActive`);
    assert.match(js, /\bdispose\s*\(/, `${s.id}: dispose`);
    for (const i of s.inputs) {
      const spec = inputSpec(i);
      assert.ok(spec, `${s.id}: input ${JSON.stringify(i)} is understood`);
      assert.match(js, new RegExp(`\\b${spec.method}\\s*\\(`), `${s.id}: ${spec.method}`);
    }
  }
  const es = deliveredEntries(buildIndex());
  assert.ok(es.length >= 1 && es.every((e) => e.group === 'delivered' && e.use.length > 20 && e.how.type === 'delivered'));
});

test('input declarations: names, methods and ranges', () => {
  assert.deepEqual(inputSpec('setDepth(0..1)'), { id: 'depth', label: 'depth', method: 'setDepth', min: 0, max: 1, value: 0.5 });
  assert.equal(inputSpec('depth').method, 'setDepth');
  assert.equal(inputSpec({ id: 'tension', min: 0, max: 100, default: 20 }).value, 20);
  assert.equal(inputSpec({ method: 'setWind' }).id, 'wind');
  assert.equal(inputSpec(7), null);
});
