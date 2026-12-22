// Every menu and option screen keeps all it draws inside its frame (src/flight/panels.js drawOptions, drawGraphics,
// drawPause; src/ui/controls.js drawControls), at every UI size, with keyboard and with controller prompts (which are
// longer), and the main menu's pages (src/flight/menuscene.js drawMenu) stay on the picture, with the game's new name.
// Drawn into a recording context: no browser needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drawOptions, drawGraphics, drawPause, OPTION_ROWS, VIDEO_ROWS } from '../src/flight/panels.js';
import { drawControls, newControlsUi, PLACES, controls, rows as controlRows, buttonSample, BUTTON_STYLES } from '../src/ui/controls.js';
import { pad } from '../src/ui/gamepad.js';
import { drawMenu, STUDIO } from '../src/flight/menuscene.js';
import { PAGE_TITLES, CONFIRM_LINES, CONFIRM_TITLE, LAYOUT, menuBoxes, menuItems, newMenu, OPTIONS, DEV_PAGES } from '../src/ui/mainmenu.js';
import { AUDIO_ROWS, audioNote } from '../src/audio/volume.js';
import { GFX, NOT_HERE } from '../src/render/graphics.js';
import { textWidth, wrapPx, setPictureWidth } from '../src/render/gfx.js';
import * as UI from '../src/render/ui.js';

/** A context that records every rectangle filled, with the color it was filled in. */
const rec = () => { const r = []; return { r, fillStyle: '', fillRect(x, y, w, h) { r.push({ x, y, w, h, c: this.fillStyle }); }, save() {}, restore() {}, translate() {}, setTransform() {}, scale() {} }; };
const sizes = [[320, 180, 1, 1], [1280, 720, 4, 0.4], [1280, 720, 4, 1], [1120, 630, 3.5, 1], [1920, 1080, 6, 0.4], [1920, 1080, 6, 1], [1600, 720, 4, 0.4]];
// (the picture is wider than 320 under FILL SCREEN while playing, up to 420: the panels are laid out in 320 all the same)
const under = (fn) => { try { for (const pw of [320, 400]) for (const [w, h, s, size] of sizes) { setPictureWidth(pw); UI.setUiSize(size); UI.layoutUi(pw === 400 ? Math.round(w * 1.25) : w, h, s, Math.min(3, s)) /* (the layer follows the render scale: as fine as the screen, to 3X) */; fn(`${w}x${h} at ${size}, picture ${pw}`); } } finally { setPictureWidth(320); UI.setUiSize(UI.UI_DEFAULT); UI.layoutUi(320, 180, 1); } };
const withPad = (on, fn) => { const was = pad.connected; pad.connected = on; try { fn(on ? 'controller' : 'keyboard'); } finally { pad.connected = was; } };
/** The frame (the largest panel fill, 4,8,10) of what was drawn, and every rectangle outside it, or not wholly inside it. */
function outside(r, what, centered = true) {
  const fr = r.filter((q) => /^rgba\(4,8,10/.test(q.c)).sort((a, b) => b.w * b.h - a.w * a.h)[0];
  assert.ok(fr, `${what}: a frame`);
  const bad = [];
  for (const q of r) {
    if (q === fr || (q.w * q.h >= fr.w * fr.h && q.c.startsWith('rgba(0,0,0'))) continue; // (the frame, the dimming of the game behind)
    const edge = (q.h === 1 && q.w === fr.w && q.x === fr.x && (q.y === fr.y || q.y === fr.y + fr.h - 1)) || (q.w === 1 && q.h === fr.h && q.y === fr.y && (q.x === fr.x || q.x === fr.x + fr.w - 1));
    if (edge) continue;
    if (q.x < fr.x + 1 || q.y < fr.y + 1 || q.x + q.w > fr.x + fr.w - 1 || q.y + q.h > fr.y + fr.h - 1) bad.push(q);
  }
  assert.equal(bad.length, 0, `${what}: ${bad.length} pieces outside the frame ${JSON.stringify(fr)}, e.g. ${JSON.stringify(bad[0])}`);
  if (centered) assert.ok(Math.abs(fr.x + fr.w / 2 - 160) <= 1, `${what}: centered in the 320 the panel is laid out in (at ${fr.x}, ${fr.w} wide)`);
  assert.ok(fr.x >= -UI.PX && fr.x + fr.w <= UI.UW - UI.PX && fr.y + fr.h <= UI.UH - UI.PY, `${what}: the frame is on the screen's layer`);
}

test('the UI layer is never smaller than the 320×180 the panels are laid out in', () => {
  under((w) => { assert.ok(UI.UW >= 320 && UI.UH >= 180, `${w}: ${UI.UW}×${UI.UH}`); });
});

test('GAME and AUDIO: rows, values and the picked row\'s note inside the frame, whichever row is picked', () => {
  under((where) => withPad(true, () => {
    for (const style of BUTTON_STYLES) for (let i = 0; i < OPTION_ROWS.length; i++) {
      const r = rec(); drawOptions(r, { sel: i, values: { buttons: 'AUTO (PLAYSTATION)', reticle: 'CROSS', version: 'B5963E5' }, buttonSample: buttonSample(style), versionNote: 'THE LATEST COMMIT ON GITHUB' });
      outside(r.r, `${where} GAME row ${i} ${style}`);
    }
    for (const muted of [false, true]) for (let i = 0; i < AUDIO_ROWS.length; i++) {
      const id = AUDIO_ROWS[i].id, r = rec();
      drawOptions(r, { title: 'AUDIO', rows: AUDIO_ROWS, sel: i, values: { master: { slider: 1, text: '100%' }, music: { slider: 0.5, text: '50%' }, effects: { slider: 0, text: '0%' }, ambience: { slider: 1, text: '100%' }, mute: muted }, notes: { [id]: audioNote(id, muted) } });
      outside(r.r, `${where} AUDIO row ${i}`);
    }
  }));
});

test('VIDEO: every row picked, its note in two lines, all inside the frame', () => {
  const rows = Object.fromEntries(GFX.map((g) => [g.id, { label: g.label, value: g.names.reduce((a, b) => (textWidth(b) > textWidth(a) ? b : a)), note: g.note }]));
  Object.assign(rows, {
    preset: { label: 'PRESET', value: 'CUSTOM', note: 'CUSTOM: SET ROW BY ROW. LEFT/RIGHT PICKS LOW, MEDIUM, HIGH OR ULTRA' },
    uiSize: { label: 'UI SIZE', value: '100%', note: 'THIS SCREEN DRAWS IT AT 100% (WHOLE PIXELS)' }, screen: { label: 'SCREEN', value: 'PIXEL PERFECT', note: 'EVERY PIXEL THE SAME SIZE, BLACK BARS ROUND IT' },
    fps: { label: 'FPS COUNTER', value: 'OFF', note: 'FRAMES A SECOND, AT THE TOP OF THE SCREEN' }, browser: { label: 'NOT IN A BROWSER', value: null, note: NOT_HERE }, back: { label: 'BACK', value: null, note: null },
  });
  rows.renderScale.value = 'AUTO 3X'; rows.renderScale.note = 'AUTO: AS SHARP AS KEEPS THE FRAMES COMING, 1X TO 3X (NOW 3X, 960X540)'; rows.renderer.value = 'GPU (OFF)';
  for (const id of VIDEO_ROWS) { const n = rows[id] && rows[id].note; if (n) assert.ok(wrapPx(n, 184 - 16).length <= 2, `the note of ${id} fits two lines`); }
  under((where) => { for (let i = 0; i < VIDEO_ROWS.length; i++) { const r = rec(); drawGraphics(r, { sel: i, rows, ids: VIDEO_ROWS, title: 'VIDEO', ms: 123.4 }); outside(r.r, `${where} VIDEO row ${i}`, false); } });
});

test('CONTROLS: a frame of its own, every page, row and column, the help line and the question inside it', () => {
  under((where) => withPad(true, () => {
    for (const on of [true, false]) { pad.connected = on;
      for (let p = 0; p < PLACES.length; p++) {
        const ui = newControlsUi(); ui.place = p;
        for (let i = 0; i < controlRows(ui).length; i++) {
          ui.sel = i; ui.col = i % 4; ui.top = 0;
          const r = rec(); drawControls(r, ui, 0); outside(r.r, `${where} CONTROLS ${PLACES[p][1]} row ${i} ${on ? 'pad' : 'keys'}`);
        }
        for (const wait of [{ kind: 'axis', slot: 0 }, { kind: 'button', slot: 0 }, { kind: 'button', slot: 2 }, { kind: 'button', slot: 2, shift: true }]) {
          const ui = newControlsUi(); ui.place = p; ui.sel = 1; ui.wait = { id: 'walk.use', ...wait, at: 0 };
          const r = rec(); drawControls(r, ui, 0); outside(r.r, `${where} CONTROLS waiting ${JSON.stringify(wait)}`);
        }
      }
    }
    const ui = newControlsUi(); ui.sel = 1; ui.confirm = { id: 'walk.use', slot: 0, v: controls.pad ? 'x' : 'x', others: ['walk.down', 'walk.crouch', 'walk.run', 'walk.plan'] };
    const r = rec(); drawControls(r, ui, 0); outside(r.r, `${where} CONTROLS confirm`);
  }));
});

test('the pause menu and the options menu: lines, rows and foot inside the frame', () => {
  const lines = ['ASTER 7828: DOCKED AT MOREAU EXCHANGE, PAD 1 AND SOME WORDS MORE', 'GAME SAVED · 1,500 CR · GREENHAND', 'A NOTE THAT RUNS ON AND ON AND ON PAST ANY PANEL'];
  under((where) => {
    const a = rec(); drawPause(a, { items: ['RESUME', 'HELP', 'OPTIONS', 'SWITCH GALAXY', 'MAIN MENU'], sel: 0, lines, foot: 'SEED 3229451055 · MILKY WAY' }); outside(a.r, `${where} PAUSE`);
    for (const t of Object.values(PAGE_TITLES)) { const b = rec(); drawPause(b, { title: t, items: [...OPTIONS.map((o) => (o.id === 'fullscreen' ? 'FULLSCREEN: OFF' : o.label))], sel: 2, lines: [], foot: 'A NOTE THAT RUNS ON AND ON AND ON PAST ANY PANEL' }); outside(b.r, `${where} ${t}`); }
  });
});

test('the main menu: the new name, and every page and its lines on the picture, inside the shade at the left', () => {
  assert.equal(STUDIO, 'EMPTYFISHTANK');
  const src = readFileSync(new URL('../src/flight/menuscene.js', import.meta.url), 'utf8'), html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(src.includes("'WANDERER'") && !/TERRARIUM|'AUTONOMOUS'/.test(src.replace(/\/\/.*$/gm, '')));
  assert.match(html, /<title>Deep-Space Wanderer<\/title>/);
  for (const page of ['main', 'options', 'savedata', 'developer', 'confirm']) for (const newCareer of [true, false]) {
    const m = newMenu({ newCareer }); m.page = page;
    const items = menuItems(m).map((it) => (it.id === 'fullscreen' ? { ...it, label: 'FULLSCREEN: OFF' } : it)), boxes = menuBoxes(m);
    for (const [i, it] of items.entries()) assert.ok(textWidth(it.label) + 4 <= boxes[i][2], `${it.label} fits its box`);
    const r = rec();
    drawMenu(r, { items, sel: 1, page, boxes, desc: DEV_PAGES[0].desc, note: 'THE SHIP EDITOR ISN\'T IN THIS BUILD YET OR ANY OTHER BUILD YET, NOT EVEN ONE', foot: null, t: 9 });
    for (const q of r.r) assert.ok(q.x >= 0 && q.y >= 0 && q.x + q.w <= 320 && q.y + q.h <= 180, `${page}: ${JSON.stringify(q)} on the picture`);
    const last = boxes[boxes.length - 1]; assert.ok(last[1] + last[3] <= (page === 'developer' ? LAYOUT.descY : 168), `${page}: the list ends above the foot`);
  }
  for (const s of [CONFIRM_TITLE, ...CONFIRM_LINES]) assert.ok(LAYOUT.x + textWidth(s) <= 168, `${s} in the shade`);
  for (const p of DEV_PAGES) assert.ok(LAYOUT.x + textWidth(p.desc) <= 300, `${p.desc} on the picture`);
});
