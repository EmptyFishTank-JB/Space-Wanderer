// The message panel (src/flight/msgpanel.js) and the message log behind it (src/flight/msglog.js): every source of the HUD's words goes to the one panel
// (the pilot's toasts, the craft's own lines, the comms, the banners, the cue, the ground word, the live warnings, the prompts, the idle hint, the help, the
// walk's lines); a repeat refreshes its line; the panel keeps to a cap and to its room at every UI size and render scale, in every HUD style; severities
// color it; the log keeps the rest and opens as the comms panel's LOG tab through the bindings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { makeCraft, flyStep, onCraftSay } from '../src/flight/craft.js';
import * as UI from '../src/render/ui.js';
import { drawHudAny, STYLES } from '../src/flight/hudstyles/index.js';
import { hudState } from '../src/flight/hudstate.js';
import { overlaps } from '../src/flight/hudtiles.js';
import { MessageLog, classify, foldKey, TTL, FADE_S, PANEL_CAP, LOG_KEEP, COMMS_TTL } from '../src/flight/msglog.js';
import { panelModel, layoutPanel, linesFromOpts, syncLive, liveWarnings, lineColor, safeDropOpen, SAFE_DROP, SKIN, LIVE_TTL, MSG_ROWS, panelMaxW } from '../src/flight/msgpanel.js';
import { glassData } from '../src/flight/glasshud.js';
import { drawComms, COMMS_TABS } from '../src/flight/panels.js';
import { CMDS, CMD_OF } from '../src/ui/pilot/consts.js';
import { ACTIONS, KEY_DEFAULTS } from '../src/ui/controls.js';

const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const sc = (() => { const s = fresh('message-panel'); return systemScene(s.space.galaxySeed, s.space.systemId, data.space, 2e6); })();
const ctx = new Proxy({}, { get: (t, k) => (k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : k === 'canvas' ? {} : () => {}), set: () => true });
const restore = () => { UI.setUiSize(1); UI.layoutUi(960, 540, 3, 1); UI.setHudStyle('classic'); };
const rowsText = (P) => P.rows.filter((r) => r.s).map((r) => r.s.trim()).join(' | ');

/** A busy frame: every kind of word the HUD says, each in the options as the pilot builds them (no log: the panel reads them off the options). */
function busy(over = {}) {
  const c = makeCraft('ship', v3.add(sc.station ? sc.station.c : [0, 0, 0], [5, 0, 0]), [1, 0, 0], [0, 0, 1]);
  c.fr = { kind: 'star' }; c.pips = [4, 2, 6]; c.v = [0.05, 0, 0]; c.throttle = 0.4; c.gear = false; c.msg = 'Mass locked: clear of the station first'; c.msgT = 2;
  return {
    scene: sc, craft: c, cam: { p: c.p, f: c.f, r: c.r, u: c.u }, nose: c, t: 1, craftWorld: c.p, radarK: 1, marks: [], blips: [], kit: null,
    prompts: ['J ABORT THE JUMP', 'TO KEPLER: 40%'], comms: [{ who: 'Korolev Port', text: 'you are cleared inbound, pad four', age: 2 }],
    banner: { b: { id: 'glideDone', title: 'GLIDE COMPLETE', sub: 'STEER TO THE MARK', cls: 'ok' }, k: 1, alpha: 1, text: true },
    glideCue: { text: 'MARK 042° · 6.2 KM', parts: [{ s: 'MARK 042° · 6.2 KM', cls: 'plain' }] },
    groundScan: { rank: 2, agl: 30, word: 'TOO STEEP', cls: 'alert', feet: [{ x: 1, y: 1 }, { x: 1, y: -1 }, { x: -1, y: -1 }, { x: -1, y: 1 }], downhill: [1, 0], slope: 0.4, max: 0.3, state: 'steep' },
    idle: null, help: null, target: { name: 'Korolev Port', kind: 'station', kindLabel: 'Drum station', p: v3.add(c.p, [20, 3, 0]) }, ...over,
  };
}
const WORDS = ['MASS LOCKED: CLEAR OF THE STATION FIRST', 'KOROLEV PORT: YOU ARE CLEARED INBOUND', 'GLIDE COMPLETE: STEER TO THE MARK', 'TOO STEEP', 'MARK 042° · 6.2 KM', 'J ABORT THE JUMP', 'TO KEPLER: 40%'];

test('the log: severities read off the words, or said', () => {
  assert.equal(classify('Collision: the station'), 'danger');
  assert.equal(classify('Heat critical: pull away from the star'), 'danger');
  assert.equal(classify('Thin ice nearby'), 'warn');
  assert.equal(classify('Too steep: 24°, more than the wheels will climb'), 'warn');
  assert.equal(classify('Fuel low: 16%. Refuel at a port'), 'warn');
  assert.equal(classify('Docked: pad 3, Korolev Port'), 'info');
  assert.equal(classify('The alarm is quiet. Keep it that way.'), 'info');
  const L = new MessageLog({ clock: () => 0 });
  assert.equal(L.push('All quiet', { sev: 'danger' }).sev, 'danger');
  assert.equal(L.push('Thin ice nearby').sev, 'warn');
  // (the colors: danger red, warn amber, info white; a banner its class's; the comms theirs, yours green)
  assert.deepEqual(lineColor({ sev: 'danger' }), SKIN.danger);
  assert.deepEqual(lineColor({ sev: 'warn' }), SKIN.warn);
  assert.deepEqual(lineColor({ sev: 'info' }), SKIN.info);
  assert.deepEqual(lineColor({ sev: 'info', src: 'comms', who: 'you' }), SKIN.you);
  assert.deepEqual(lineColor({ sev: 'info', src: 'comms', who: 'Port' }), SKIN.comms);
  assert.deepEqual(lineColor({ sev: 'info', src: 'banner', col: [1, 2, 3] }), [1, 2, 3]);
});

test('the log: a repeat refreshes its one line (the newest words, counted), not another', () => {
  const L = new MessageLog();
  for (let i = 0; i < 12; i++) L.push('Thin ice nearby', { src: 'craft', ttl: 1.2, t: i * 0.25 });
  assert.equal(L.history().length, 1);
  assert.equal(L.history()[0].n, 12);
  assert.equal(L.live({ t: 3 }).length, 1);
  // the numbers folded: one line, the newest reading
  L.push('Wading: 1.2 m', { src: 'craft', t: 4 }); L.push('Wading: 1.4 m', { src: 'craft', t: 4.5 });
  assert.equal(foldKey('Wading: 1.2 m'), foldKey('Wading: 1.4 m'));
  assert.deepEqual(L.live({ t: 5 }).map((m) => m.text), ['Thin ice nearby', 'Wading: 1.4 m']);
  // the same sentence said (a toast) and logged as the ship's comms: one line, in the toast's words
  L.push('Hatch opening: the pad is rising', { src: 'ship', t: 6 }); L.comm('Ship', 'Hatch opening: the pad is rising', { t: 6 });
  assert.equal(L.history().filter((e) => /hatch/i.test(e.text)).length, 1);
  assert.equal(L.history().find((e) => /hatch/i.test(e.text)).text, 'Hatch opening: the pad is rising');
  // a repeat moves its line to the newest
  L.push('Thin ice nearby', { src: 'craft', t: 7 });
  assert.equal(L.live({ t: 7 }).at(-1).text, 'Thin ice nearby');
  // long gone and not said lately: a new line
  L.push('Thin ice nearby', { src: 'craft', t: 60 });
  assert.equal(L.history().filter((e) => e.text === 'Thin ice nearby').length, 2);
});

test('the log: lines show their time, fade in three steps, and the panel keeps the newest few; the log keeps its cap', () => {
  const L = new MessageLog();
  L.push('Docked', { t: 0 });
  assert.equal(L.live({ t: TTL.info - 0.01 })[0].alpha, 1);
  const steps = [0.1, 0.4, 0.6].map((d) => L.live({ t: TTL.info + d })[0]?.alpha);
  assert.ok(steps[0] > steps[1] && steps[1] > steps[2] && steps[2] > 0, JSON.stringify(steps));
  assert.equal(L.live({ t: TTL.info + FADE_S }).length, 0);
  assert.ok(TTL.danger > TTL.warn && TTL.warn > TTL.info && COMMS_TTL >= TTL.info);
  for (let i = 0; i < 9; i++) L.push(`Line ${'abcdefghi'[i]}`, { t: 10 + i * 0.1 });
  const shown = L.live({ t: 11 });
  assert.equal(shown.length, PANEL_CAP);
  assert.equal(shown.at(-1).text, 'Line i');
  for (let i = 0; i < LOG_KEEP + 30; i++) L.push(`Entry ${i}`.replace(/\d/g, (d) => 'klmnopqrst'[d]), { t: 20 + i });
  assert.equal(L.history().length, LOG_KEEP);
});

test('every source of words goes to the panel: toasts, the craft\'s line, comms, banners, the cue, the ground word, prompts', () => {
  const M = panelModel(busy()), P = layoutPanel(M, 200, 400);
  const all = rowsText(P).replace(/ \| /g, ' ');
  for (const w of WORDS) assert.ok(all.includes(w), `${w} in: ${all}`);
  // the live warnings that flashed in the middle: the glide about to break, a star close
  const warn = liveWarnings(busy({ glide: { breakIn: 1.6 }, gauge: { star: true, warn: true } })).map((w) => w.text);
  assert.ok(warn.includes('NOSE DOWN: THE GLIDE BREAKS IN 1.6 S') && warn.includes('STAR CLOSE: PULL UP OR DROP'), warn.join(' | '));
  assert.ok(linesFromOpts(busy({ glide: { breakIn: 1.6 } })).some((m) => m.sev === 'danger' && /BREAKS IN/.test(m.text)));
  // the safe drop's prompt heads the prompts
  const c = makeCraft('ship', v3.add(sc.station ? sc.station.c : [0, 0, 0], [5, 0, 0]), [1, 0, 0], [0, 0, 1]); c.mode = 'gravity'; c.sc = 5;
  const o = busy({ craft: c, craftWorld: c.p, target: { name: 'Port', kind: 'station', p: v3.add(c.p, [10, 0, 0]) } });
  assert.ok(safeDropOpen(o));
  assert.equal(panelModel(o).prompts[0].s, SAFE_DROP);
  // the idle hint, and the help while it is up
  assert.equal(panelModel(busy({ idle: { text: 'L LOWERS THE GEAR', age: 1 } })).hint, 'L LOWERS THE GEAR');
  const H = layoutPanel(panelModel(busy({ help: ['W/S THROTTLE · A/D ROLL', 'J JUMP'] })), 300, 400);
  assert.ok(rowsText(H).includes('J JUMP') && H.rows[0].kind === 'help');
});

test('the HUD draws its words in the one panel: classic and every style, no other text element for them', () => {
  try {
    for (const st of ['classic', ...Object.keys(STYLES)]) {
      UI.setUiSize(0.5); UI.layoutUi(1280, 720, 2, 2); UI.setHudStyle(st); // (a 640 x 360 layer: room for every line; the tight 320 x 180 keeps the newest, below)
      const els = [], o = busy({ hudSink: (g, el) => els.push(el) });
      drawHudAny(ctx, o);
      if (st === 'classic') {
        const ids = els.map((e) => e.id);
        assert.ok(ids.includes('msgpanel'), ids.join());
        for (const gone of ['message', 'comms', 'prompts', 'help', 'banner']) assert.ok(!ids.includes(gone), `${gone}: ${ids}`);
      } else {
        const placed = STYLES[st].place(hudState(busy())), mp = placed.find((p) => p.id === 'msgpanel');
        assert.ok(mp, `${st}: ${placed.map((p) => p.id)}`);
        const all = rowsText(mp.tile.panel).replace(/ \| /g, ' ');
        for (const w of WORDS.filter((x) => !/^KOROLEV/.test(x))) assert.ok(all.includes(w), `${st}: ${w} in ${all}`);
        for (const gone of ['msg', 'comms', 'prompts', 'prompt0', 'comm0', 'msg0', 'help', 'commsTile']) assert.ok(!placed.some((p) => p.id === gone), `${st}: ${gone}`);
        assert.equal(overlaps(placed.filter((p) => !p.tile.opt)), null, st);
      }
    }
  } finally { restore(); }
});

test('the panel keeps to its room at every UI size and render scale, clear of the reticle\'s column, and caps its lines', () => {
  try {
    for (const rs of [1, 1.5, 2]) for (const k of UI.hudSteps(rs, 3)) for (const st of ['classic', ...Object.keys(STYLES)]) {
      UI.setUiSize(k / rs); UI.layoutUi(960, 540, 3, rs); UI.setHudStyle(st);
      const W = UI.UW, H = UI.UH, many = Array.from({ length: 9 }, (_, i) => ({ who: `Ship ${i}`, text: 'a long line of talk that wraps over more than one row of the panel at any size', age: i * 0.1 }));
      const els = [], o = busy({ comms: many, hudSink: (g, el) => els.push(el) });
      drawHudAny(ctx, o);
      const tag = `${st} rs ${rs} k ${k} (${W}x${H})`;
      let box;
      if (st === 'classic') box = els.find((e) => e.id === 'msgpanel');
      else box = STYLES[st].place(hudState(busy({ comms: many }))).find((p) => p.id === 'msgpanel');
      assert.ok(box, tag);
      if (st !== 'classic') { const all = rowsText(box.tile.panel); assert.ok(all.includes('TOO STEEP') && all.includes('J ABORT THE JUMP'), `${tag}: the newest line and the prompts always show: ${all}`); }
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.w <= W && box.y + box.h <= H, `${tag}: ${JSON.stringify([box.x, box.y, box.w, box.h])}`);
      if (st === 'classic' || st === 'console' || st === 'halo') assert.ok(box.x + box.w <= W / 2 - 24, `${tag}: clear of the reticle's column`);
      else assert.ok(box.y >= Math.round(H / 2) + 4, `${tag}: under the reticle`);
    }
  } finally { restore(); }
  // the cap: the newest messages that fit, each at most MSG_ROWS rows; the live part always there
  const L = new MessageLog({ clock: () => 0 });
  for (let i = 0; i < 9; i++) L.push(`message number ${'abcdefghi'[i]} with enough words in it to wrap onto a second row and a third row and a fourth and a fifth`, { t: i * 0.01 });
  const P = layoutPanel({ msgs: L.live({ t: 0.1 }), prompts: [{ s: 'J ABORT THE JUMP' }], cue: null }, 140, 60);
  assert.ok(P.h <= 60, P.h);
  assert.ok(rowsText(P).includes('J ABORT THE JUMP'));
  const firsts = P.rows.filter((r) => r.kind === 'msg' && r.first);
  assert.ok(firsts.length >= 1 && firsts.length <= PANEL_CAP);
  assert.ok(P.rows.filter((r) => r.kind === 'msg').length <= MSG_ROWS * PANEL_CAP);
  assert.ok(panelMaxW(320) <= 320 / 2 - 24 && panelMaxW(640) <= 220);
});

test('the sync: the banner said once as it comes up, the live warnings held while true, the walk\'s lines kept out of the flight\'s panel', () => {
  const L = new MessageLog();
  const b = { id: 'landed', title: 'LANDED', sub: 'EARTH', cls: 'ok' }, o = { banner: { b, k: 1, alpha: 1, text: true } };
  for (let i = 0; i < 5; i++) syncLive(L, o, i * 0.1);
  assert.equal(L.history().filter((e) => e.src === 'banner').length, 1);
  assert.equal(L.history()[0].text, 'LANDED: EARTH');
  const w = { groundScan: { rank: 1, agl: 40, word: 'SLOPE 14°', cls: 'warn' } };
  for (let i = 0; i < 20; i++) syncLive(L, w, 1 + i * 0.05);
  const g = L.history().filter((e) => e.src === 'live');
  assert.equal(g.length, 1); assert.equal(g[0].sev, 'warn');
  assert.ok(syncLive(L, {}, 2.0).some((m) => m.src === 'live'));
  assert.ok(!syncLive(L, {}, 1.95 + LIVE_TTL + FADE_S + 0.01).some((m) => m.src === 'live'));
  L.push('The lock is cycling', { src: 'walk', t: 3 });
  assert.ok(!syncLive(L, {}, 3.1).some((m) => m.src === 'walk'));
  assert.ok(L.live({ t: 3.1, only: (s) => s === 'walk' }).length === 1);
});

test('the craft\'s own lines reach the log through the say hook; the pilot\'s, the comms\', the feedback\'s and the walk\'s are said into it', () => {
  const heard = [];
  onCraftSay((c, m, t) => heard.push(m));
  try {
    const c = makeCraft('ship', v3.add(sc.station ? sc.station.c : [0, 0, 0], [500, 0, 0]), [1, 0, 0], [0, 0, 1]);
    c.fr = { kind: 'star' }; c.jumpTo = null;
    flyStep(sc, c, { jump: true, pitch: 0, yaw: 0, roll: 0, up: 0, side: 0, throttle: 0 }, 0.016);
    assert.ok(heard.some((m) => /No jump target/.test(m)), heard.join(' | '));
  } finally { onCraftSay(null); }
  const pilot = src('src/ui/pilot.js');
  assert.match(pilot, /const say = \(s, secs = 3\) => \{[^\n]*gameLog\.push\(s, \{ src: 'ship'/);
  assert.match(pilot, /const comm = \(who, text\) => \{[^\n]*gameLog\.comm\(who, text\)/);
  assert.match(pilot, /createFeedback\(\{[^\n]*log: \(who, text\) => \{[^\n]*gameLog\.comm\(who, text\)/);
  assert.match(pilot, /onCraftSay\(\(c, m, secs\) => \{ if \(session && c === cur\(\)\) gameLog\.push\(m, \{ src: 'craft'/);
  assert.match(src('src/ui/pilot/hud.js'), /o\.msgs = syncLive\(gameLog, o, pl\.now\(\)\)/);
  assert.match(src('src/ui/walk.js'), /const say = \(text, secs = 2\.5\) => \{ gameLog\.push\(text, \{ src: 'walk'/);
  assert.match(src('src/walk/render.js'), /drawPanel\(ctx, panel, W - panel\.w - 2, H - 2 - panel\.h/);
  assert.ok(!/view\.toastDraw\(/.test(src('src/ui/walk.js')), 'the walk draws no toast of its own');
});

test('the Beetle\'s glass shows the panel\'s lines on its comms tile', () => {
  const c = makeCraft('rover', [0, 0, 0], [1, 0, 0], [0, 0, 1]);
  const msgs = [{ text: 'Thin ice nearby', sev: 'warn', src: 'craft', age: 0 }, { text: 'Ship: the Beetle is out', sev: 'info', src: 'comms', who: 'Ship', age: 3 }];
  const d = glassData({ craft: c, msgs, comms: [{ who: 'x', text: 'not this', age: 1 }], toast: 'nor this' }, { fr: { p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] }, eye: [0, 0, 0], up: null, axis: null, speed: 0, t: 0 });
  assert.deepEqual(d.comms.map((m) => m.s), ['THIN ICE NEARBY', 'SHIP: THE BEETLE IS OUT']);
});

test('the message log opens through the bindings: a command in every place, a default key and button, the comms panel\'s LOG tab', () => {
  for (const place of ['ship', 'rover', 'suit']) {
    assert.ok(CMDS[place].some(([id, cmd]) => id === `${place}.msglog` && cmd === 'msglog'), place);
    const a = ACTIONS.find((x) => x.id === `${place}.msglog`);
    assert.ok(a && a.place === place, place);
    assert.ok(KEY_DEFAULTS[`${place}.msglog`] && KEY_DEFAULTS[`${place}.msglog`].length, place);
  }
  assert.equal(CMD_OF['ship.msglog'], 'msglog');
  assert.match(src('src/ui/pilot.js'), /case 'msglog': panel = [^\n]*\{ kind: 'comms', tab: 1/);
  assert.match(src('src/ui/pilot/panel-keys.js'), /pl\.panel\.kind === 'comms'\) \{\n\s*if \(k === 'tabNext' \|\| k === 'tabPrev'\)/);
  assert.deepEqual(COMMS_TABS, ['COMMS', 'LOG']);
  // the LOG tab draws the log's lines, each with its count
  const ui = { tab: 1, sel: null };
  drawComms(ctx, { log: [], msgs: [{ text: 'Thin ice nearby', when: '12:00', col: [240, 200, 120], n: 12 }, { text: 'Docked', when: '12:01', col: [230, 240, 235], n: 1 }], hint: 'X' }, ui);
  assert.equal(ui.sel, 1);
});
