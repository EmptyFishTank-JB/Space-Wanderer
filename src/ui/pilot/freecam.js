// The pilot's free camera (split out of src/ui/pilot.js; the camera itself is src/flight/freecam.js): in from the view key or its binding, out to the view
// you came from, its keys and pad buttons, a frame of its flight (fcamStep), its note over the picture, the views each craft cycles through, and the
// developer's look under the sea (devSubCam, ?subcam=<m>).
// Made by freeCamOps(pl) (no behavior of its own beyond the code moved here): pl is the pilot's shared object (src/ui/pilot.js), whose getters and setters
// reach the pilot's live state and functions; every name read through it is listed in docs/engine/pilot-split.md.
import { groundUnder, v3 } from '../../flight/world3d.js';
import { startCam, stepCam, level as levelCam, stepSpeed, speedOf, START_SPEED, REACH_KM, attach as attachCam, attachedToShip, fovOf } from '../../flight/freecam.js';
import { tap as ctap, held as cheld, axis as caxis, controls, promptOf, saveControls, keysOf, keyActions } from '../controls.js';
import * as UI from '../../render/ui.js';
import { prepTick } from '../../flight/world-prep.js';
import { rect, text, textWidth } from '../../render/gfx.js';
import { placeOf, keyNames } from './consts.js';

export function freeCamOps(pl) {
  const { keys } = pl; // (the pilot's own objects, fixed for its life)
  // ───────── the free camera (src/flight/freecam.js) ─────────
  // A camera that roams on its own while the game is held still: the ship, the traffic, the station's turning, the clock
  // all stop (step() isn't run: the camera is the only thing that moves), so a shot can be framed at leisure; the
  // picture, its film look (grain, glow, depth of field on the craft) and the sound are as ever. Out of reach of the
  // ship (REACH_KM) it won't go. In by its own binding or by the view key (bridge, behind, free camera, round again);
  // out by its binding, Esc or B (back to the view you came from), or the view key (on to the next view).
  /** The views the view key cycles through for a craft, the free camera last. */
  const viewOrder = (kind) => (kind === 'ship' ? ['bridge', 'chase', 'free'] : ['cockpit', 'chase', 'free']);
  /** The views kept in the saved controls (controls.views), one per craft: what the view key last chose, the free camera never (it's left for the view it came from). */
  function savedViews() {
    const v = controls.views || {}, pick = (kind, d) => (viewOrder(kind).includes(v[kind]) && v[kind] !== 'free' ? v[kind] : d);
    return { ship: pick('ship', 'bridge'), skiff: pick('skiff', 'chase'), rover: pick('rover', 'cockpit') };
  }
  function rememberView(kind, view) {
    if (!kind || !view || view === 'free' || (controls.views && controls.views[kind] === view)) return;
    controls.views = { ...(controls.views || {}), [kind]: view }; saveControls();
  }
  const camLook = { dx: 0, dy: 0, wheelAt: 0 }; // the mouse's turn since the last frame (pixels)
  function camNote(fc, text, secs = 2.5) { fc.note = { text, until: pl.now() + secs }; }
  const camSpeedText = (fc) => { const v = speedOf(fc.speed); return `${v < 1 ? v : Math.round(v)} M/S`; };
  function enterFreeCam() {
    const c = pl.cur();
    if (!c || !pl.session || pl.session.fcam || !pl.session.views) return;
    if (pl.session.ship.mode === 'hyper' || c.launch) return pl.say('The free camera waits: not in the jump or the launch', 2.5);
    pl.panel = null; pl.helpUntil = 0;
    const from = pl.session.views[pl.flying], pose = from === 'bridge' || !pl.session.cam ? pl.camera0(c, 'chase') : pl.session.cam; // (from the seat, it starts out behind the ship, where the seat can't see it)
    const fc = { ...startCam(pose, START_SPEED), kind: pl.flying, from, hud: false, look: pl.session.look, note: null };
    pl.session.look = null; pl.session.fcam = fc; pl.session.views[pl.flying] = 'free';
    camLook.dx = 0; camLook.dy = 0;
    camNote(fc, `FREE CAMERA  ${camSpeedText(fc)}  ${promptOf('cam.exit', 'ESC')} BACK  ${promptOf('cam.hud', 'H')} HUD`, 4);
  }
  /**
   * Dev: the free camera `depth` m under the sea's level, where it is (the sea under it: the nearest world with seas), looking along the horizon `pitch` degrees down, so the seabed and the underwater view can be checked
   * (the underwater pass, gpu-under.js, needs nothing else; no vehicle). `?subcam=<m>` on the page address does it once, on the first frame of a flight. Returns null, or why not.
   */
  function devSubCam(depth = 20, pitch = 4) {
    if (!pl.session) return 'no flight';
    if (!pl.session.fcam) enterFreeCam();
    const fc = pl.session.fcam;
    if (!fc) return 'no free camera';
    const g = groundUnder(pl.session.scene, fc.p);
    if (!g || !g.body.seas) return 'no sea here';
    const up = g.n, h0 = v3.sub(fc.f, v3.mul(up, v3.dot(fc.f, up))), hl = v3.len(h0), a = (pitch * Math.PI) / 180;
    const h = hl > 1e-6 ? v3.mul(h0, 1 / hl) : v3.norm(v3.cross(up, [0, 0, 1])), f = v3.norm(v3.add(v3.mul(h, Math.cos(a)), v3.mul(up, -Math.sin(a)))), r = v3.norm(v3.cross(f, up));
    Object.assign(fc, { p: v3.add(g.body.c, v3.mul(up, g.body.R - depth / 1000)), f, r, u: v3.cross(r, f) });
    return null;
  }
  function leaveFreeCam(to) {
    const fc = pl.session && pl.session.fcam;
    if (!fc) return;
    pl.session.views[fc.kind] = to ?? fc.from; pl.session.look = fc.look; pl.session.fcam = null; rememberView(fc.kind, to ?? fc.from);
    camLook.dx = 0; camLook.dy = 0;
    if (to ?? fc.from) pl.say(`View: ${to ?? fc.from}`, 1.2);
  }
  function camSpeed(d) {
    const fc = pl.session.fcam, was = fc.speed;
    fc.speed = stepSpeed(fc.speed, d);
    camNote(fc, `SPEED ${camSpeedText(fc)}${fc.speed === was ? (d > 0 ? ' (TOP)' : ' (SLOWEST)') : ''}`, 1.6);
  }
  /** One frame of the free camera: what's held (the pad, the keys, the mouse) moves it; nothing else in the game does. */
  function fcamStep(dt) {
    const fc = pl.session.fcam, c = pl.session[fc.kind];
    if (!c) return leaveFreeCam();
    prepTick(pl.session.scene, fc.p, dt, { targetId: pl.session.target });
    const cl = (v) => Math.max(-1, Math.min(1, v));
    const kh = (id) => keysOf(id).some((n) => n && keys.has(n)), kv = (plus, minus) => (kh(plus) ? 1 : 0) - (kh(minus) ? 1 : 0);
    const A = (id) => caxis(id), H = (id) => cheld(id) || kh(id);
    const ix = controls.invertLookX ? -1 : 1, iy = controls.invertLookY ? -1 : 1; // (free look's own inverts: the stick's Y one is in caxis)
    const inp = {
      fwd: cl(kv('cam.kFwd', 'cam.kBack') - A('cam.moveY')), side: cl(kv('cam.kRight', 'cam.kLeft') + A('cam.moveX')), up: cl(kv('cam.kUp', 'cam.kDown') + A('cam.up') - A('cam.down')),
      yaw: cl(kv('cam.kLookRight', 'cam.kLookLeft') + A('cam.lookX') * ix), pitch: cl(kv('cam.kLookUp', 'cam.kLookDown') - A('cam.lookY')),
      roll: (H('cam.rollR') ? 1 : 0) - (H('cam.rollL') ? 1 : 0), fast: H('cam.fast'), zoom: (H('cam.zoomIn') ? 1 : 0) - (H('cam.zoomOut') ? 1 : 0),
      dyaw: camLook.dx * 0.003 * ix, dpitch: -camLook.dy * 0.003 * iy,
    };
    camLook.dx = 0; camLook.dy = 0;
    fc.home = pl.W(c).p; // (the ship's place, the leash's end)
    stepCam(fc, inp, dt, { home: fc.home, reach: REACH_KM, frame: pl.W(c) }); // (frame: where a camera fixed to the ship is carried)
    if (inp.zoom) camNote(fc, camFovText(fc), 1.2);
  }
  /** The free camera's buttons: the controller, tapped. */
  function camPad(c) {
    if (ctap('cam.exit') || ctap(`${placeOf(c)}.freecam`)) return leaveFreeCam();
    if (ctap('cam.view')) return leaveFreeCam(viewOrder(pl.session.fcam.kind)[0]);
    if (ctap('cam.faster')) camSpeed(1);
    if (ctap('cam.slower')) camSpeed(-1);
    if (ctap('cam.hud')) camHud();
    if (ctap('cam.level')) camLevel();
    if (ctap('cam.lock')) camLock();
    if (ctap('cam.attach')) camAttach(c);
    if (ctap('cam.pause')) pl.pauseHere();
  }
  /** The free camera's keys. (The ones held, for moving, are read each frame, in fcamStep.) */
  function camKey(c, k, shift) {
    const ids = new Set();
    for (const n of keyNames(k, shift)) { for (const id of keyActions('cam', n)) ids.add(id); for (const id of keyActions(placeOf(c), n)) ids.add(id); }
    if (ids.has('cam.exit') || ids.has(`${placeOf(c)}.freecam`)) return leaveFreeCam();
    if (ids.has('cam.view')) return leaveFreeCam(viewOrder(pl.session.fcam.kind)[0]);
    if (ids.has('cam.faster')) return camSpeed(1);
    if (ids.has('cam.slower')) return camSpeed(-1);
    if (ids.has('cam.hud')) return camHud();
    if (ids.has('cam.level')) return camLevel();
    if (ids.has('cam.lock')) return camLock();
    if (ids.has('cam.attach')) return camAttach(c);
    if (ids.has('cam.pause') || k === 'p') return pl.pauseHere();
  }
  function camHud() { const fc = pl.session.fcam; fc.hud = !fc.hud; camNote(fc, `HUD ${fc.hud ? 'ON' : 'OFF'}`, 1.4); }
  /** The horizon leveled: the camera's up swung toward the ship's own, looking where it does. */
  function camLevel() { const fc = pl.session.fcam, c = pl.session[fc.kind]; if (fc.lock) return camNote(fc, 'TURNING LOCKED', 1.2); levelCam(fc, pl.W(c).u); camNote(fc, 'LEVEL', 1.2); }
  /** The rotation lock: the camera keeps its heading while it travels (and, fixed to the ship, turns only as she does). */
  function camLock() { const fc = pl.session.fcam; fc.lock = !fc.lock; camNote(fc, `TURNING ${fc.lock ? 'LOCKED' : 'FREE'}`, 1.4); }
  /** Fixed to the ship (it goes where she goes) or to the world (it stays put): toggled, the camera where it is. */
  function camAttach(c) { const fc = pl.session.fcam; attachCam(fc, attachedToShip(fc) ? 'world' : 'ship', pl.W(c)); camNote(fc, `FIXED TO THE ${attachedToShip(fc) ? 'SHIP' : 'WORLD'}`, 1.6); }
  const camFovText = (fc) => `FIELD OF VIEW ${Math.round((fovOf(fc) * 180) / Math.PI)} DEG`;
  /** What the camera says of itself, a moment after a change, over the picture (the HUD is off for a clean shot). */
  function drawCamNote(ui, fc) {
    if (!fc.note || pl.now() >= fc.note.until) return;
    const a = Math.min(1, (fc.note.until - pl.now()) * 2), w = textWidth(fc.note.text), x = Math.round(UI.UW / 2 - w / 2), y = UI.UH - 16;
    rect(ui, [0, 0, 0], x - 4, y - 3, w + 8, 12, 0.5 * a);
    text(ui, fc.note.text, x, y, [210, 235, 220], a);
  }
  return { viewOrder, savedViews, rememberView, camLook, enterFreeCam, devSubCam, leaveFreeCam, camSpeed, fcamStep, camPad, camKey, drawCamNote };
}
