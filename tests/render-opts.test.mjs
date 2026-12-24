// What the pilot hands the flight renderer each frame: the beams, rounds, impacts and explosions mustn't be lost behind
// a line comment in renderOpts's long object (a `//` mid-line once hid them all, and nothing else failed).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = ['pilot.js', 'pilot/view.js'].map((f) => readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8')).join('\n'); // (the pilot.js split: the code this reads is in src/ui/pilot/view.js too)

test('renderOpts hands over the beams, rounds, impacts and explosions, none of them commented out', () => {
  for (const key of ['beams: pl.session.beams', 'rounds: [', 'impacts: (pl.session.impacts', 'booms:']) { // (the pilot.js split: renderOpts, in src/ui/pilot/view.js, reaches the session through pl)
    const lines = src.split('\n').filter((l) => l.includes(key) && l.includes('frameToWorld'));
    assert.equal(lines.length, 1, `${key}: on renderOpts's line`);
    const l = lines[0], at = l.indexOf(key), cut = l.indexOf('//');
    assert.ok(cut < 0 || cut > at, `${key}: not after a line comment`);
  }
});
