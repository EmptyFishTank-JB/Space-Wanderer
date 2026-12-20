// The game held still under the main menu and the pause: nothing of the flight advances and the score doesn't read the
// flight's state, so a fight going on behind the menu never plays combat music (src/flight/suspend.js, used by src/ui/pilot.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PAUSED_STATES, isSuspended, musicMood, SUSPENDED_MOOD } from '../src/flight/suspend.js';

test('the main menu, the pause and the screens off them hold the game still; flying and walking do not', () => {
  for (const s of ['menu', 'pause', 'optmenu', 'audio', 'controls', 'options', 'graphics']) assert.ok(isSuspended(s), s);
  for (const s of [null, 'ship', 'skiff', 'rover', 'suit', 'kiosk']) assert.ok(!isSuspended(s), String(s));
  assert.equal(PAUSED_STATES.length, 8); // (8: the in-game benchmark's 'bench' state joined the list, src/bench/; it holds the game still too)
});

test('held still, the music is calm whatever is happening: hostile ships near, a site on alert', () => {
  assert.equal(musicMood({ suspended: true, hostile: true }), SUSPENDED_MOOD);
  assert.equal(musicMood({ suspended: true, hostile: true, site: 'combat' }), SUSPENDED_MOOD);
  assert.notEqual(SUSPENDED_MOOD, 'combat');
});

test('not held still, the mood follows the flight as before', () => {
  assert.equal(musicMood({ hostile: true, atPort: true }), 'combat');
  assert.equal(musicMood({ atPort: true }), 'station');
  assert.equal(musicMood({}), 'explore');
  assert.equal(musicMood({ site: 'combat', hostile: false }), 'combat');
  assert.equal(musicMood({ site: null, hostile: true }), null, 'a quiet site run: no score');
});

test('the flight loop steps nothing while held still, and the music reads the held state', () => {
  const src = readFileSync(new URL('../src/ui/pilot.js', import.meta.url), 'utf8');
  assert.match(src, /const held = PAUSED\.includes\(flying\);/);
  assert.match(src, /walk\.on && !held\) \{ if \(session\.fcam\) fcamStep\(dt\); else step\(dt\); \}/, 'step() only when not held');
  assert.match(src, /musicMood\(\{ suspended: held,/, 'the mood goes through musicMood with the held state');
  assert.match(src, /if \(siteRun\.here\(\) && walk\.on && !flying\) siteRun\.tick\(dt\)/, 'the site run ticks only when not in a menu');
});
