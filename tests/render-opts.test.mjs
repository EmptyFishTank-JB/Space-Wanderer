// What the pilot hands the flight renderer each frame: the beams, rounds, impacts and explosions mustn't be lost behind
// a line comment in renderOpts's long object (a `//` mid-line once hid them all, and nothing else failed).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/ui/pilot.js', import.meta.url), 'utf8');

test('renderOpts hands over the beams, rounds, impacts and explosions, none of them commented out', () => {
  for (const key of ['beams: session.beams', 'rounds: [', 'impacts: (session.impacts', 'booms:']) {
    const lines = src.split('\n').filter((l) => l.includes(key) && l.includes('frameToWorld'));
    assert.equal(lines.length, 1, `${key}: on renderOpts's line`);
    const l = lines[0], at = l.indexOf(key), cut = l.indexOf('//');
    assert.ok(cut < 0 || cut > at, `${key}: not after a line comment`);
  }
});
