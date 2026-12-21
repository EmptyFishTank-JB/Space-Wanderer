// The owner's Elite binds, restored (2026-12-22): night vision on B+RS+D-LEFT in the ship and the Beetle, and the Beetle's weapon, turret, fire-group and
// HUD-mode buttons and the wing nav lock on their Elite chords (kept for when those features exist). A save from the short-lived RS+D-RIGHT build comes back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BTN } from '../src/ui/gamepad.js';
import { controls, loadControls, ACTIONS } from '../src/ui/controls.js';
import { MemoryStorage } from '../src/persist/snapshot.js';

const B = BTN, k = (...bs) => ({ mods: bs.slice(0, -1), b: bs[bs.length - 1] });
const save = (o) => { const st = new MemoryStorage(); st.setItem('terrarium.controls', JSON.stringify({ v: 2, kv: 2, ...o })); return st; };

const ELITE = {
  'ship.nv': k(B.B, B.RS, B.LEFT), 'rover.nv': k(B.B, B.RS, B.LEFT), 'ship.wingNav': k(B.LB, B.RB, B.DOWN), 'rover.pipWep': k(B.RIGHT),
  'rover.fire': k(B.RB), 'rover.fire2': k(B.LB), 'rover.turret': k(B.X), 'rover.groupNext': k(B.X, B.RB), 'rover.groupPrev': k(B.X, B.LB), 'rover.hudMode': k(B.Y, B.UP),
};

test('the defaults are the Elite binds again', () => {
  loadControls(new MemoryStorage());
  for (const [id, b] of Object.entries(ELITE)) assert.deepEqual(controls.bind[id], b, id);
});

test('no two functions in a place share a default binding, the Beetle deploy (RS+A) included', () => {
  loadControls(new MemoryStorage());
  const seen = new Map();
  for (const a of ACTIONS) { const b = controls.bind[a.id]; if (!b) continue; const key = `${a.place}:${[...b.mods].sort()}+${b.b}`; assert.ok(!seen.has(key), `${a.id} and ${seen.get(key)}: ${key}`); seen.set(key, a.id); }
});

test('a save from the short-lived build (night vision on RS+D-RIGHT) comes back to the Elite chord; the player\'s own binds stay', () => {
  loadControls(save({ bind: { 'ship.nv': k(B.RS, B.RIGHT), 'rover.nv': k(B.RS, B.RIGHT) } }));
  assert.deepEqual(controls.bind['ship.nv'], ELITE['ship.nv']); assert.deepEqual(controls.bind['rover.nv'], ELITE['rover.nv']);
  loadControls(save({ bind: { 'ship.nv': k(B.LS, B.RIGHT), 'rover.fire': k(B.A, B.RB) } }));
  assert.deepEqual(controls.bind['ship.nv'], k(B.LS, B.RIGHT)); assert.deepEqual(controls.bind['rover.fire'], k(B.A, B.RB));
  loadControls(new MemoryStorage());
});
