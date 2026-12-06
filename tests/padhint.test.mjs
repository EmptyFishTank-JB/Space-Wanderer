// With a controller connected, hint lines written for the keyboard name its buttons (controls.js's padHint).
import test from 'node:test';
import assert from 'node:assert/strict';
import { padHint } from '../src/ui/controls.js';

test('menu keys become the buttons; other words are left alone', () => {
  assert.equal(padHint('Q/E TABS  ENTER CHOOSE  4 CLOSE'), 'LB/RB TABS  A CHOOSE  B CLOSE');
  assert.equal(padHint('ENTER BUY 1 T  DEL (X) SELL 1 T'), 'A BUY 1 T  X SELL 1 T');
  assert.equal(padHint('UP/DOWN SELECT  ENTER TARGET  SHIFT+B MARK  1 CLOSE'), 'D-PAD SELECT  A TARGET  X MARK  B CLOSE');
  assert.equal(padHint('ENTER: REQUEST DOCKING OR TARGET'), 'A: REQUEST DOCKING OR TARGET');
  assert.equal(padHint('A COFFEE AT THE BALLAST CUP (8 CR)'), 'A COFFEE AT THE BALLAST CUP (8 CR)');
  assert.equal(padHint('ENTERING ORBIT'), 'ENTERING ORBIT');
});
