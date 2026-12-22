// The ship's HUD at the survey ship's helm after the Beetle is stowed (2026-12-22, found by the golden run on the real card): the Beetle's glass-HUD
// options of the last rover frame (session.cabGlass) were only cleared on the flight-view path, so at the helm they stayed and held the screen HUD,
// its banners and the mode chip off (no BEETLE STOWED, no LIFT OFF or GRAVITY CRUISE). The helm path clears them now.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../src/ui/pilot.js', import.meta.url), 'utf8');

test('the helm view clears the Beetle glass-HUD options before the screen HUD is decided', () => {
  const at = src.indexOf("if (flying === 'ship' && view === 'bridge' && bridge && survey()) {");
  assert.ok(at > 0, 'the helm branch is there');
  const branch = src.slice(at, src.indexOf('} else {', at));
  assert.match(branch, /session\.cabGlass = null;/);
  const hud = src.indexOf('!(draw && session.cabGlass)', at);
  assert.ok(hud > at, 'the screen HUD is decided after the helm branch');
});
