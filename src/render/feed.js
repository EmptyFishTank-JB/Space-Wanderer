// Composes one camera feed into the 320×180 framebuffer:
//   space (or surface) behind the glass → room layer (shell, props,
//   traveler) → lighting on the room layer → glare, strobes, sparks.
import { W, H, PPM, FLOOR, CEIL, css, mix, mul, hex, rect, glow, hash, clamp01, text, px } from './gfx.js';
import { drawRoom, roomWindows } from './rooms.js';
import { drawTraveler } from './traveler.js';
import { drawSpaceScene, makeCanvas } from './celestial.js';
import { renderExteriorFeed } from './exterior.js';
import { drawSurfaceScene } from './terrain.js';
import { travelerPose } from './actor.js';
import { registerRoomPicks, registerMugPick, picks } from './picks.js';
import { roomWindowIds } from './hull3d.js';
import { manualShut } from './shutters.js';

/** A window's armored shutters, drawn closed over it (only when shut by hand: on its own the ship's cameras show the glass). */
function drawShutters(lc, room, wins) {
  const rw = roomWindowIds(room);
  if (!rw) return;
  for (const w of wins) {
    if (w.screen) continue;
    const ids = w.y1 < CEIL ? rw.sky : rw.wall;
    if (!ids.length || !ids.every((id) => manualShut(id) === true)) continue;
    rect(lc, [58, 60, 66], w.x0, w.y0, w.x1 - w.x0, w.y1 - w.y0);
    for (let y = w.y0; y < w.y1; y += 6) { rect(lc, [76, 78, 86], w.x0, y, w.x1 - w.x0, 1); rect(lc, [40, 42, 46], w.x0, Math.min(w.y1 - 1, y + 5), w.x1 - w.x0, 1); }
  }
}

let layer = null;
function roomLayer() {
  if (!layer) layer = makeCanvas(W, H);
  return layer;
}

/** How bright a compartment is right now (0..1) and its tint. */
export function roomLight(state, room, t) {
  const p = state.ship.power;
  let L = p.lightLevel;
  const tr = state.traveler;
  const a = tr.activity;
  const asleepHere = a && a.phase === 'perform' && tr.pos.room === room && ['sleep', 'enter_torpor', 'nap'].includes(a.id);
  if (asleepHere && room === 'quarters') L = 0.2;
  if (room === 'corridor_aft') {
    const f = state.ship.components.corridor_lights_aft.fault;
    if (f) L *= f.severity === 'major' ? 0.25 : (hash(Math.floor(t * 11), 1, 3) > 0.22 ? 1 : 0.2);
  }
  if (room === 'corridor_fore' || room === 'galley' || room === 'quarters') {
    const jb = state.ship.components.junction_box_fore.fault;
    if (jb && jb.severity === 'major') L *= 0.45;
  }
  let tint = null;
  if (p.mode === 'limp') tint = { c: [200, 30, 20], a: 0.28 };
  else if (room === 'hydro' && state.ship.ops.lampOn && !state.ship.hydroDormant) tint = { c: [200, 70, 170], a: 0.12 * p.lampLevel };
  return { L: clamp01(L), tint };
}

const screens = new Map(); // label -> { canvas, at }
function screenFeed(def, m) {
  let e = screens.get(def.label);
  if (!e) { e = { canvas: makeCanvas(W, H), at: -Infinity }; screens.set(def.label, e); }
  if (m.t - e.at > 0.25 || m.t < e.at) {
    e.at = m.t;
    renderExteriorFeed(e.canvas.getContext('2d', { willReadFrequently: true }), { ...m, pickHull: false }, def);
  }
  return e.canvas;
}

export function renderRoomFeed(ctx, m) {
  const { state, data, view, room, camX, t, alpha, feed } = m;
  const roomW = data.rooms[room].width * PPM;
  const ox = Math.round(-camX);
  const wins = roomWindows(room);
  // 1. what's outside the glass
  if (wins.length || room === 'airlock') {
    if (view.scene === 'surface') drawSurfaceScene(ctx, { body: view.body, sys: view.sys, t, altitudeKm: view.altitudeKm, yaw: feed.yaw || 0, pitch: 0.05, entryHeat: view.entryHeat, base: view.base, sky: view.sky });
    else drawSpaceScene(ctx, view, t, { yaw: feed.yaw || 0, parallax: camX * 0.0006 });
  } else {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
  }
  // 1b. a wall screen carries the exterior camera it names, refreshed a few times a second
  for (const win of wins) {
    if (!win.screen || !m.feeds) continue;
    const def = m.feeds.find((f) => f.label === win.screen);
    if (!def) continue;
    const img = screenFeed(def, m);
    const x0 = ox + win.x0 * PPM, x1 = ox + win.x1 * PPM;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    // the camera's picture, cropped to the screen's shape
    const sw = x1 - x0, shh = win.y1 - win.y0, ar = sw / shh, sh = W / ar <= H ? W / ar : H, sww = sh * ar;
    ctx.drawImage(img, (W - sww) / 2, (H - sh) / 2, sww, sh, x0, win.y0, sw, shh);
    ctx.restore();
  }
  // 2. the room layer
  const lc = roomLayer().getContext('2d');
  lc.clearRect(0, 0, W, H);
  const light = roomLight(state, room, t);
  const rc = {
    ctx: lc, state, s: state, data, d: data, room, ox, M: (xm) => ox + xm * PPM, t, alpha,
    lights: [], lamps: [], windows: [], seed: view.seed || 1, powerDim: light.L, flash: 0,
  };
  drawRoom(lc, rc);
  drawShutters(lc, room, rc.windows);
  let seen = null;
  if (m.pos && m.pos.room === room) {
    const k = travelerPose(state, data, m.tracker, m.pos, t);
    seen = k;
    if (k) {
      drawTraveler(lc, ox + k.x, k.y, k, t);
      if (k.privacy) mosaic(lc, ox + k.x, k.y, k.pose);
      if (k.pose === 'sit_back') {
        // seen from behind, the chair's backrest and seat sit in front of them
        rect(lc, [44, 46, 52], ox + k.x - 7, FLOOR - 31, 14, 12);
        rect(lc, [58, 60, 66], ox + k.x - 7, FLOOR - 31, 14, 1);
        rect(lc, [40, 42, 48], ox + k.x - 9, FLOOR - 18, 18, 3);
        rect(lc, [36, 38, 44], ox + k.x - 1, FLOOR - 15, 2, 14);
        rect(lc, [36, 38, 44], ox + k.x - 6, FLOOR - 1, 12, 1);
      }
    }
  }
  // passengers in this room, going about their day
  for (const p of (state.space && state.space.passengers) || []) {
    if (p.pos.room !== room) continue;
    const asleep = p.doing === 'asleep' && Math.abs(p.pos.x - data.rooms[room].stations.bunk) < 0.3;
    const k = { pose: asleep ? 'lie' : p.moving ? 'walk' : 'stand_back', facing: 1, phase: p.pos.x * 3, fatigue: 0, yawn: 0, alpha: 1, x: 0, y: FLOOR, outfit: p.look, skin: p.look.skin, hair: p.look.hair };
    drawTraveler(lc, ox + p.pos.x * PPM, asleep ? FLOOR - 20 : FLOOR, k, t);
    // bags packed at the airlock
    if (p.doing === 'waiting at the airlock with their bags') { rect(lc, p.look.top, ox + p.pos.x * PPM + 6, FLOOR - 9, 9, 9); rect(lc, [40, 36, 32], ox + p.pos.x * PPM + 9, FLOOR - 11, 3, 2); }
    picks.add({ id: `pax:${p.id}`, x: ox + p.pos.x * PPM - 8, y: FLOOR - 40, w: 16, h: 40, info: () => {
      const r = state.space.people && state.space.people[p.id];
      const st = p.story;
      const mood = !st ? null : st.mood > 0.72 ? 'enjoying the trip' : st.mood > 0.45 ? 'content' : st.mood > 0.3 ? 'put out' : 'unhappy';
      const asked = st && st.wish.asked ? `${st.wish.ask.replace(/^asked (if |to |for )?|^wanted to |^hoped /, '')}${st.wish.granted ? ' (done)' : ''}` : 'nothing yet';
      return { name: p.name, sub: `Passenger · going to ${p.going}`, lines: [['Doing', p.doing], ['Cabin', data.rooms[p.cabin].name], ['Trade', p.job], ['Talked', r ? `${r.met} time${r.met > 1 ? 's' : ''}` : 'not yet'], ...(st ? [['Mood', mood], ['Asked for', asked], ...(st.pending ? [['Complaint', `${st.pending === 'late' ? 'running late' : `the ${st.pending}`}`]] : [])] : [])] };
    } });
  }
  // prisoners: suited in the airlock, walked to the brig a step behind the traveler; in the brig they're drawn in their cells
  for (const p of (state.space && state.space.prisoners) || []) {
    if (!p.pos || p.pos.room !== room) continue;
    const x = p.state === 'held' ? data.rooms.brig.stations[p.cell] : p.pos.x;
    if (p.state !== 'held') {
      const k = { pose: p.moving ? 'walk' : 'stand', facing: p.dir || -1, phase: p.pos.x * 3, fatigue: 0, yawn: 0, alpha: 1, x: 0, y: FLOOR, outfit: p.look, skin: p.look.skin, hair: p.look.hair, suited: p.state === 'at_lock' };
      drawTraveler(lc, ox + x * PPM, FLOOR, k, t);
    }
    picks.add({ id: `prisoner:${p.id}`, x: ox + x * PPM - (p.state === 'held' ? 30 : 8), y: FLOOR - 44, w: p.state === 'held' ? 60 : 16, h: 44, info: () => ({
      name: p.name, sub: `Prisoner · pilot of a ${p.cls}`,
      lines: [['Doing', p.doing], ['Manner', p.manner], ...(p.state === 'held' ? [['Cell', p.cell === 'cell_1' ? 'one' : 'two'], ['Last meal', `${Math.round((state.t - p.lastMealT) / 3600)} h ago`], ['Aboard', `${Math.round(((state.t - p.takenT) / 86400) * 10) / 10} days`]] : [])],
    }) });
  }
  registerRoomPicks(rc, seen);
  const mug = registerMugPick(rc);
  if (mug) {
    // a small mug on the furniture, steaming a little while hot
    rect(lc, [206, 204, 196], mug.x - 2, mug.y - 4, 4, 5);
    rect(lc, [206, 204, 196], mug.x + 2, mug.y - 3, 1, 2);
    const m = state.traveler.mug;
    if (m.fill > 0) rect(lc, m.contents === 'water' ? [150, 190, 210] : [110, 70, 45], mug.x - 1, mug.y - 4, 2, 1);
    if (m.tempC > 50 && m.fill > 0) for (let i = 0; i < 3; i++) rect(lc, [230, 230, 230], mug.x - 1 + Math.round(Math.sin(t * 2 + i) * 1.2), mug.y - 7 - i * 2, 1, 1, 0.35 - i * 0.1);
  }
  // 3. lighting, applied only to the room (windows stay transparent)
  lc.globalCompositeOperation = 'source-atop';
  const dark = 1 - (0.12 + 0.88 * light.L);
  if (dark > 0.01) { lc.fillStyle = `rgba(4,5,10,${dark})`; lc.fillRect(0, 0, W, H); }
  if (light.tint) { lc.fillStyle = css(light.tint.c, light.tint.a); lc.fillRect(0, 0, W, H); }
  lc.globalCompositeOperation = 'lighter';
  if (light.L > 0.25) for (const l of rc.lamps) glow(lc, [255, 236, 200], l.x, l.y + 30, 46, 0.07 * light.L);
  for (const l of rc.lights) {
    if (l.wide) { const g = lc.createLinearGradient(0, l.y - 20, 0, FLOOR); g.addColorStop(0, css(l.c, l.a)); g.addColorStop(1, css(l.c, 0)); lc.fillStyle = g; lc.fillRect(l.x - l.r / 2, l.y - 20, l.r, FLOOR - l.y + 20); }
    else glow(lc, l.c, l.x, l.y, l.r, l.a);
  }
  lc.globalCompositeOperation = 'source-over';
  ctx.drawImage(roomLayer(), 0, 0);

  // 4. stellar glare flooding in through the glass
  if (rc.windows.length && view.scene === 'space' && view.glare > 0.15) {
    const sc = hex(view.star.color);
    const k = clamp01(view.glare) * (view.mode === 'scooping' ? 0.75 + 0.25 * Math.sin(t * 7) : 0.6);
    ctx.globalCompositeOperation = 'lighter';
    for (const w of rc.windows) {
      const cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2;
      glow(ctx, mix(sc, [255, 255, 255], 0.3), cx, cy, 160 * k + 40, 0.35 * k);
      const g = ctx.createLinearGradient(0, w.y1, 0, FLOOR);
      g.addColorStop(0, css(sc, 0.25 * k)); g.addColorStop(1, css(sc, 0));
      ctx.fillStyle = g; ctx.fillRect(w.x0 - 30, w.y1, w.x1 - w.x0 + 60, FLOOR - w.y1);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  // 5. caution strobes when the ship runs hot (amber, then red)
  const heat = state.ship.thermal.heat;
  if (heat > 0.78) {
    const red = heat > 0.95;
    const on = Math.sin(t * (red ? 9 : 5)) > 0.35;
    if (on) { ctx.fillStyle = red ? 'rgba(255,40,30,0.16)' : 'rgba(255,160,30,0.11)'; ctx.fillRect(0, 0, W, H); }
  }
  if (rc.flash > 0) { ctx.fillStyle = `rgba(210,225,255,${rc.flash * 0.5})`; ctx.fillRect(0, 0, W, H); }
  return { roomW };
}

/** Static & "NO SIGNAL" for a feed with nothing to show (e.g. helmet cam aboard). */
export function renderNoSignal(ctx, t, label = 'NO SIGNAL') {
  const img = ctx.createImageData(W, H);
  const d = img.data;
  const f = Math.floor(t * 24);
  for (let i = 0; i < W * H; i++) {
    const v = hash(i, f, 3) * 60;
    d[i * 4] = v; d[i * 4 + 1] = v; d[i * 4 + 2] = v + 6; d[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  rect(ctx, [0, 0, 0], W / 2 - 26, H / 2 - 5, 52, 11, 0.8);
  text(ctx, label, W / 2 - label.length * 2 + 1, H / 2 - 2, [200, 200, 200]);
}

/**
 * Privacy pixelation over the body (toilet, shower): average the drawn
 * pixels in 4 px blocks, the way broadcast footage would.
 */
function mosaic(ctx, x, y, pose) {
  const seated = pose === 'sit_side' || pose === 'sit_back';
  const x0 = Math.round(x - 10), y0 = Math.round(y - (seated ? 30 : 38)), w = 20, h = seated ? 26 : 32;
  const B = 4;
  const img = ctx.getImageData(x0, y0, w, h);
  const d = img.data;
  for (let by = 0; by < h; by += B) for (let bx = 0; bx < w; bx += B) {
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let yy = by; yy < Math.min(h, by + B); yy++) for (let xx = bx; xx < Math.min(w, bx + B); xx++) {
      const i = (yy * w + xx) * 4;
      r += d[i] * d[i + 3]; g += d[i + 1] * d[i + 3]; b += d[i + 2] * d[i + 3]; a += d[i + 3]; n++;
    }
    if (!a) continue;
    const c = [r / a, g / a, b / a, a / n];
    for (let yy = by; yy < Math.min(h, by + B); yy++) for (let xx = bx; xx < Math.min(w, bx + B); xx++) {
      const i = (yy * w + xx) * 4;
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = Math.max(d[i + 3], c[3] > 40 ? 255 : c[3]);
    }
  }
  ctx.putImageData(img, x0, y0);
}
