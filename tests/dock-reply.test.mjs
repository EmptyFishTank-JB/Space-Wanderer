// A docking request's answer is said once on the HUD: the comms line from the port and, only when it adds something, the pilot's toast (found in the Mavis 1102 play test:
// requesting docking at Sagan Spire put "Sagan Spire: cleared for pad 2. ..." on the message panel twice). docs/mavis/playtest.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dockReply } from '../src/ui/pilot/consts.js';

test('a reply that starts with the port\'s name is the comms line only', () => {
  const r = 'Sagan Spire: cleared for pad 2. Gear down and set down on it; the boarding tube comes out to you';
  const d = dockReply(r, 'Sagan Spire');
  assert.equal(d.toast, null);
  assert.equal(`Sagan Spire: ${d.comm}`, r);
});

test('a reply that is not the same words keeps its toast', () => {
  const r = 'Too far from Moreau Exchange: come within 8 km';
  const d = dockReply(r, 'Moreau Exchange');
  assert.equal(d.toast, r);
  assert.equal(d.comm, 'come within 8 km');
  assert.equal(dockReply('Drop to normal space first', 'you').toast, 'Drop to normal space first');
});
