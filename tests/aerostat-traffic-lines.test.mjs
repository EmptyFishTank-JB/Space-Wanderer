// An aerostat's traffic control says what its pads are: a spire's on arms, a carrier's down its flight deck (found in the Mavis 1102 play test: the Huygens Carrier
// told its ships to "come in along its arm"). docs/mavis/playtest.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { padTrafficLine } from '../src/ui/pilot/consts.js';
import { AEROSTATS } from '../src/flight/aerostat.js';

test('a carrier\'s lines speak of its deck, never an arm; a spire\'s keep its arms', () => {
  for (const ap of AEROSTATS) for (const ph of ['approach', 'out']) {
    const l = padTrafficLine(ap.kind, ph, 'Tern Drifting Kite', 3);
    assert.ok(l.startsWith('Tern Drifting Kite, cleared to'), l);
    if (ap.kind === 'carrier') assert.ok(!/arm/i.test(l), `${ap.name}: ${l}`);
    else assert.ok(/arm/.test(l), `${ap.name}: ${l}`);
  }
  assert.match(padTrafficLine('carrier', 'approach', 'X', 5), /pad 5/);
});

test('pilot.js speaks the aerostats\' traffic through it', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../src/ui/pilot.js', import.meta.url), 'utf8');
  assert.ok(src.includes('padTrafficLine(sp.kind, n.phase, who, n.pad)'));
  assert.ok(!src.includes('Come in along its arm.'));
});
