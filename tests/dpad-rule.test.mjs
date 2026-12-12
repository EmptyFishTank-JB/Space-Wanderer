// The D-pad rule: it only navigates. Left and right no longer act as A (confirm, toggle) or B (back) on a plain row; rows with
// several values or a slider still step with them; A and Enter toggle and activate; B and Escape go back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { audioKey, AUDIO_ROWS, CHANNEL_IDS } from '../src/audio/volume.js';
import { newMenu, menuKey, menuItems } from '../src/ui/mainmenu.js';

const rowAt = (id) => AUDIO_ROWS.findIndex((r) => r.id === id);

test('audio: left and right step a slider but do nothing on the mute or on BACK; Enter toggles and goes back', () => {
  const st = { levels: { master: 50, music: 50, effects: 50, ambience: 50 } };
  const mute = rowAt('mute'), back = rowAt('back');
  for (const k of ['ArrowLeft', 'ArrowRight']) {
    for (const row of [mute, back]) {
      const r = audioKey(row, k, st);
      assert.deepEqual([r.mute, r.back, r.set, r.sel], [false, false, null, row], `${k} on ${AUDIO_ROWS[row].id}`);
    }
  }
  for (const id of CHANNEL_IDS) {
    const row = rowAt(id);
    assert.ok(audioKey(row, 'ArrowRight', st).set, `${id}: right steps up`);
    assert.ok(audioKey(row, 'ArrowLeft', st).set, `${id}: left steps down`);
  }
  assert.equal(audioKey(mute, 'Enter', st).mute, true, 'A toggles the mute');
  assert.equal(audioKey(back, 'Enter', st).back, true, 'A on BACK goes back');
  assert.equal(audioKey(mute, 'Escape', st).back, true, 'B goes back');
});

test('main menu: left and right do nothing (no choosing, no going back, the pick stays put)', () => {
  const m = newMenu({ root: 'options' });
  const before = { page: m.page, sel: m.sel, n: menuItems(m).length };
  for (const k of ['ArrowLeft', 'ArrowRight']) assert.equal(menuKey(m, k), null, k);
  assert.deepEqual({ page: m.page, sel: m.sel, n: menuItems(m).length }, before);
  assert.equal(menuKey(m, 'Escape') !== undefined, true);
});
