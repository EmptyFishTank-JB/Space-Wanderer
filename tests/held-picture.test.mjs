// The picture held still behind a screen that covers the game or holds it still (src/render/hold.js: the galaxy map,
// the pause screen and the screens off it): the 3D drawn a few frames, then kept and not drawn again each frame; drawn
// afresh when a setting (or the window, or the scale: the key) changes, and once the screen closes. The frames here go
// as the app's and the scene's do: the app begins a frame with its key, the scene asks drawBehind (as src/ui/pilot.js
// does under the galaxy map and the pause screen), and the app ends it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PictureHold, HOLD_FRAMES, drawBehind } from '../src/render/hold.js';

/** A game's frames: covered (the map open, or paused) or not, the settings as text; counts the 3D drawn. */
function game() {
  const hold = new PictureHold(), g = { settings: 'scale 1|fog ground', drawn: 0, shown: [] };
  g.frame = (covered, ms = 10) => {
    const h = hold.begin(() => g.settings);
    if (!covered || drawBehind(h)) g.drawn++;
    const what = hold.end(h);
    hold.took(ms);
    g.shown.push(what);
    return what;
  };
  g.hold = hold;
  return g;
}

test('behind the galaxy map the 3D is drawn a few frames, then kept: not drawn again frame after frame', () => {
  const g = game();
  for (let i = 0; i < 10; i++) assert.equal(g.frame(false), 'none');
  assert.equal(g.drawn, 10);
  for (let i = 0; i < 120; i++) g.frame(true);
  assert.equal(g.drawn, 10 + HOLD_FRAMES, 'two seconds of the map open: only the first few frames drawn');
  assert.deepEqual(g.shown.slice(10, 10 + HOLD_FRAMES), Array(HOLD_FRAMES).fill('keep'));
  assert.ok(g.shown.slice(10 + HOLD_FRAMES).every((w) => w === 'use'), 'the kept picture shown after');
});

test('a setting changed behind it: drawn afresh (a few frames), then kept again', () => {
  const g = game();
  for (let i = 0; i < 30; i++) g.frame(true);
  const before = g.drawn;
  g.settings = 'scale 2|fog ground'; // (the render scale, or the window's size: all in the key)
  for (let i = 0; i < 30; i++) g.frame(true);
  assert.equal(g.drawn - before, HOLD_FRAMES);
  g.settings = 'scale 2|fog all';
  for (let i = 0; i < 30; i++) g.frame(true);
  assert.equal(g.drawn - before, 2 * HOLD_FRAMES);
});

test('the screen closed: drawn every frame again; opened again later, the old picture is not shown', () => {
  const g = game();
  for (let i = 0; i < 20; i++) g.frame(true);
  for (let i = 0; i < 5; i++) assert.equal(g.frame(false), 'none');
  const before = g.drawn;
  assert.equal(g.frame(true), 'keep', 'reopened: drawn, not the picture from before');
  assert.equal(g.drawn, before + 1);
});

test('the time a drawn frame takes is still told while the picture is held (the frames it was drawn in, the first left out)', () => {
  const g = game();
  g.frame(true, 50); g.frame(true, 12); g.frame(true, 14); g.frame(true, 13);
  for (let i = 0; i < 10; i++) g.frame(true, 0.5);
  assert.equal(g.hold.drawnMs(), 13);
});

test('no handle (a scene drawn with no app round it): always drawn', () => {
  assert.equal(drawBehind(null), true);
  assert.equal(drawBehind(undefined), true);
});
