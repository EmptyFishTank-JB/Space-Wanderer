// The main menu's backdrop (its items: src/ui/mainmenu.js), one of fifteen scenes picked each time the game opens
// (src/flight/menustages.js: the other four, and the picking); the first of them is this file's, as it has always been:
// Mavis 1102, the game's own ringed giant, fills the right
// of the picture, lit along its sunward edge and dark beyond, its rings sweeping down across the left; in front of it
// and far off (60 km), a spire station (stationtypes.js) turning on its axis, small but whole, its lamps blinking as every
// station's do in the game (render.js lampColor): the masts' beacons, the slot's green and red, the approach corridor's
// lights running in toward the slot. The camera drifts slowly round a loop, so the station slides across the giant's
// face and back. Drawn by the flight's own renderer (render-post.js) at the game's 320×180; the 3D only a dozen times a
// second (nothing in it moves faster than a pixel in that time), its lamps each frame over it. Then the game's name and
// the menu down the left in the pixel font and the HUD's colors. The film look over it all is the app's (film.js, with
// the menu's scan lines, flicker and dark corners). Pure but for the drawing (MenuBackdrop, drawMenu).
import { systemScene, v3, STATION, stationFrame } from './world3d.js';
import { ortho } from './craft.js';
import { stationMesh } from './models.js';
import { lampColor } from './render.js';
import { MenuRenderer } from './menurender.js';
import { skyFor } from '../render/sky.js';
import { mavisAt } from '../space/authored.js';
import { MW1_SEED } from '../space/world.js';
import { MENU_SCENES, chooseScene, stageOf, driftCam, rememberScene } from './menustages.js';
import { FOCAL_REF as FOCAL } from '../render/celestial.js'; // (the menus are drawn at the reference lens, not the FIELD OF VIEW setting)
import { gfx } from '../render/graphics.js';
import { W as PW, H as PH, text, rect, glow, clamp01, heading, cutPx } from '../render/gfx.js';
import { ptrReset, ptrOffer, drawPointer, textBox } from '../ui/ptrcursor.js';
import { UK } from '../render/ui.js';
import { LAYOUT, CONFIRM_TITLE, CONFIRM_LINES, PAGE_TITLES, pageLayout } from '../ui/mainmenu.js';

/**
 * How the scene is set (in the Milky Way, whose stars are the same for everyone, so it's the same scene every time):
 * the giant, and the camera's way round it from the sunward side (phase, rad: a little short of round to its night
 * side, so its sunward edge is lit and the rest falls away into the dark), how far out (k, its radii) and above its
 * equator (tilt, rad: its rings a low ellipse across the bottom); the view turned off the giant's middle (yaw, pitch,
 * rad: the giant to the right, space to the left for the menu); where the station sits on the 320×180 picture (at)
 * and how far off (D, km), its kind, and its axis (in the camera's right, forward and up: turned three quarters
 * away, the spine reaching back across the giant).
 */
export const STAGE = {
  seed: MW1_SEED, mt: 0, fallback: { system: 'real:sol', body: 'saturn' },
  phase: -1.45, k: 3.0, tilt: 0.12, yaw: -0.35, pitch: 0.2,
  at: [205, 88], D: 60, type: 'spire', axis: [1, -0.4, 0.35], spin: 0.6,
};
/**
 * The camera's slow drift: once round a loop every `period` seconds, `side` km to either side and `rise` km up and
 * down (a figure of eight), `dolly` km in toward the station and back, and the view turned a little (`pan`, rad) the
 * other way, as a hand-held camera eases to keep its subject. The station moves a few pixels in ten seconds.
 */
export const DRIFT = { period: 120, side: 1.3, rise: 0.35, dolly: 2.5, pan: 0.012 };

/**
 * The scene, staged: { seed, scene, planet, st (the station: a spire of the game's own, placed here), base (the
 * camera before it drifts: p, f, r, u) }. space: the game's data.space.
 */
export function stageMenu(space, S = STAGE) {
  const at = (() => { try { return mavisAt(S.seed, space); } catch { return null; } })();
  const sysId = at ? at.systemId : S.fallback.system, bodyId = at ? at.bodyId : S.fallback.body;
  const scene = systemScene(S.seed, sysId, space, S.mt);
  scene.wlead = 0;
  const planet = scene.byId[bodyId] || scene.bodies.find((b) => b.type === 'gas_giant') || scene.bodies.find((b) => b.kind !== 'star');
  // the camera: out from the giant on the side away from the sun (phase), looking back at it, turned off its middle
  const toStar = v3.norm(v3.mul(planet.c, -1)), side = v3.norm(v3.cross(toStar, [0, 0, 1]));
  // (then put in the giant's own equator, where its rings lie, and lifted out of it by tilt: the rings a low ellipse)
  const ax = planet.axis, way = v3.add(v3.mul(toStar, Math.cos(S.phase)), v3.mul(side, Math.sin(S.phase))), flat = v3.norm(v3.sub(way, v3.mul(ax, v3.dot(way, ax))));
  const dir = v3.norm(v3.add(v3.mul(flat, Math.cos(S.tilt)), v3.mul(ax, Math.sin(S.tilt))));
  const p = v3.add(planet.c, v3.mul(dir, planet.R * S.k));
  let o = ortho(v3.sub(planet.c, p), [0, 0, 1]);
  o = ortho(v3.add(v3.add(o.f, v3.mul(o.r, Math.tan(S.yaw))), v3.mul(o.u, Math.tan(S.pitch))), o.u);
  const base = { p, f: o.f, r: o.r, u: o.u };
  // the station on the line of sight through its place on the picture, D km out
  const ray = v3.norm(v3.add(v3.add(base.f, v3.mul(base.r, (S.at[0] - 160) / FOCAL)), v3.mul(base.u, -(S.at[1] - 90) / FOCAL)));
  const c = v3.add(p, v3.mul(ray, S.D));
  const axis = v3.norm(v3.add(v3.add(v3.mul(base.r, S.axis[0]), v3.mul(base.f, S.axis[1])), v3.mul(base.u, S.axis[2])));
  const st = { id: 'stn:menu', name: '', type: S.type, host: planet.id, off: v3.sub(c, planet.c), c, axis, spin: S.spin, rate: STATION.spin };
  scene.station = st; scene.stations = [st]; scene.bases = []; // (the station alone: no other port, no settlements)
  return { seed: S.seed, scene, planet, st, base };
}

/** The camera at t seconds into the menu: the base camera drifted round its loop (see DRIFT). */
export function menuCam(stage, t, D = DRIFT) {
  const a = (2 * Math.PI * t) / D.period, B = stage.base;
  const off = v3.add(v3.add(v3.mul(B.r, D.side * Math.sin(a)), v3.mul(B.u, D.rise * Math.sin(2 * a))), v3.mul(B.f, D.dolly * (1 - Math.cos(a)) / 2));
  const o = ortho(v3.add(B.f, v3.mul(B.r, D.pan * Math.sin(a))), B.u);
  return { p: v3.add(B.p, off), f: o.f, r: o.r, u: o.u };
}
/** A point (world km) on the 320×180 picture from a camera: { x, y, z (km ahead) }, or null behind it. */
export function onPicture(cam, q) {
  const d = v3.sub(q, cam.p), z = v3.dot(d, cam.f);
  if (z <= 0) return null;
  return { x: 160 + (FOCAL * v3.dot(d, cam.r)) / z, y: 90 - (FOCAL * v3.dot(d, cam.u)) / z, z };
}

/**
 * The station's lamps that can be seen from outside (not the hangar's, nor the tunnel's): each its polygon (its color,
 * tag and place in a sequence, for lampColor), its middle and the way it faces (station meters).
 */
export function menuLamps(type = STAGE.type) {
  const out = [];
  for (const p of stationMesh(type)) {
    if (p.kind !== 'lamp' || p.inner || p.both) continue;
    const n = p.pts.length, cen = [0, 0, 0];
    for (const q of p.pts) for (let i = 0; i < 3; i++) cen[i] += q[i] / n;
    out.push({ p, cen, n: p.n || null, blink: !!p.tag });
  }
  return out;
}
/**
 * Where each lamp falls on the picture from a camera at t, if it faces the camera: [{ lamp, x, y, iz (1/m, the
 * renderer's depth) }]. (Whether something nearer covers it is for the drawing to say, from the picture's depth.)
 */
export function lampsSeen(stage, lamps, cam, t) {
  const fr = stationFrame(stage.st, t), out = [];
  const eye = [v3.dot(v3.sub(cam.p, fr.c), fr.f) * 1000, v3.dot(v3.sub(cam.p, fr.c), fr.r) * 1000, v3.dot(v3.sub(cam.p, fr.c), fr.u) * 1000];
  for (const L of lamps) {
    if (L.n && (eye[0] - L.cen[0]) * L.n[0] + (eye[1] - L.cen[1]) * L.n[1] + (eye[2] - L.cen[2]) * L.n[2] <= 0) continue;
    const w = v3.add(fr.c, v3.mul(v3.add(v3.add(v3.mul(fr.f, L.cen[0]), v3.mul(fr.r, L.cen[1])), v3.mul(fr.u, L.cen[2])), 0.001));
    const q = onPicture(cam, w);
    if (q) out.push({ lamp: L, x: q.x, y: q.y, iz: 1 / (q.z * 1000) });
  }
  return out;
}

// ───────── drawing (the browser's) ─────────
/** How long the backdrop takes to fade out (and, again, in) when the scene is changed, seconds. */
export const FADE_S = 0.5;
/**
 * A change of scene that began at t0, at clock t: how dark the backdrop is (0..1: out to black over FADE_S, in again over
 * FADE_S), whether it's black and the new scene is to be staged now, and whether it's over.
 */
export function fadeLevel(t0, t) {
  const k = (t - t0) / FADE_S;
  return { dark: k < 1 ? clamp01(k) : 1 - clamp01(k - 1), swap: k >= 1, done: k >= 2 };
}
/** The studio's name, over the game's. */
export const STUDIO = 'EMPTYFISHTANK';
const GREEN = [150, 240, 190], WHITE = [225, 235, 230], DIM = [110, 150, 130], AMBER = [240, 200, 120], DASH = [255, 140, 40], SEL = [36, 70, 58];
const canvasOf = (w, h) => { if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h); const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

/**
 * The backdrop, kept between frames: the staged scene, its sky, a renderer of its own (so the flight's is left as it
 * was), the last 3D picture and which lamps showed in it. draw(ctx, t, { gpu }) puts it on the picture (ctx: the
 * game's picture, in its 320×180 terms whatever the render scale). Which of the fifteen scenes (menustages.js) it shows is
 * picked when it's made (opts: the address's search and the store that keeps the last one, for the pick); this.pick says
 * ({ index, id, name, forced }), and a dev-visible note of it is made (announce): the page's data-menu-scene, the
 * console, and window.__menuScene.
 */
export class MenuBackdrop {
  constructor(space, opts = {}) {
    this.space = space; this.store = opts.store || null; this.announceOn = opts.announce !== false;
    this.pick = chooseScene({ search: opts.search || '', store: this.store, rnd: opts.rnd || Math.random });
    this.R = new MenuRenderer();
    this.fade = null; this.t0 = 0; // (a change of scene under way: { to, t0 }; and the clock the scene's own starts from)
    this.build(this.pick.index);
    if (this.announceOn) announce(this.pick);
  }
  /** Stage scene i (the first is staged here, as it always was; the others by menustages.js): its stage, sky and lamps. */
  build(i) {
    this.stage = i === 0 ? stageMenu(this.space) : stageOf(i, this.space);
    const sky = skyFor(this.stage.seed, this.stage.scene.sys, this.space);
    this.sky = this.stage.skyOf ? this.stage.skyOf(sky) : sky;
    this.lamps = this.stage.st ? menuLamps(this.stage.st.type) : [];
    this.cache = null; this.at = -1; this.seen = []; this.ms = 0;
  }
  /**
   * Go to scene i (the developer page's MENU SCENES): the picture fades to black over FADE_S, the new scene is staged
   * while it's black and fades in over FADE_S, from its own beginning. t: the menu's clock now.
   */
  switchTo(i, t) {
    if (!(i >= 0 && i < MENU_SCENES.length) || (this.fade && this.fade.to === i) || (!this.fade && i === this.pick.index)) return false;
    this.fade = { to: i, t0: t, built: false };
    return true;
  }
  /** The camera at t seconds in: the scene's own drift round its loop. */
  camAt(t) { return this.stage.camAt ? this.stage.camAt(t) : this.stage.drift ? driftCam(this.stage, t) : menuCam(this.stage, t); }
  /** The 3D, again: drawn at the game's own 320×180 (a dozen times a second), and the lamps it leaves in view. */
  render(t, gpu) {
    const w = PW, h = PH, t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    if (!this.cache || this.cache.width !== w || this.cache.height !== h) this.cache = canvasOf(w, h);
    const cam = this.camAt(t), x = this.cache.getContext('2d'), S = this.stage, air = S.id === 'aerostat';
    if (S.update) S.update(t, cam); // (the haze pass left off in the air: a few ms of a heavy frame)
    // (a giant's weather going on a little faster than the clock, so its bands creep; in its air, at the clock's own pace)
    this.R.render(x, { scene: S.scene, sky: this.sky, cam, t, wt: (S.mt0 || 0) + t * (S.wtRate ?? (air ? 1 : 40)), craft: null, models: S.models ? S.models(t, cam) : [], lamps: S.lamps ? S.lamps(t, cam) : [], spots: S.spots ? S.spots(t, cam) : [], rocks: S.rocks ? S.rocks(t, cam) : [], beams: S.beams ? S.beams(t, cam) : [], cockpit: null, orbits: false, figures: false,
      // (a fight's rounds, their strikes and a ship blowing up: the flight's own, render.js beams and compose)
      rounds: S.rounds ? S.rounds(t, cam) : [], impacts: S.impacts ? S.impacts(t, cam) : [], booms: S.booms ? S.booms(t, cam) : [],
      frameXf: S.frameXf, frameToWorld: (d) => d,
      post: { fog: false, shafts: false, shadows: false, detail: true, dof: 0, gpu: !!gpu, planetshine: gfx('planetshine'), skyLight: gfx('skyLight'), ...(S.post || {}) } }, 1); // (planetshine: the PLANETSHINE row, as the flight)
    // which lamps show: facing the camera, and nothing nearer over them in the picture's depth (a hair's room: the
    // lamp's own plate, or the hull it stands on, is at its depth)
    const R = this.R.R, dx = (w - 320) / 2;
    this.seen = !this.lamps.length ? [] : lampsSeen(S, this.lamps, cam, t).filter((s) => {
      const X = Math.floor(s.x + dx), Y = Math.floor(s.y);
      if (X < 0 || Y < 0 || X >= R.w || Y >= R.h) return false;
      s.X = X; s.Y = Y;
      return R.depth[Y * R.w + X] <= s.iz * 1.012;
    });
    this.at = t;
    if (t0) {
      // (what the 3D cost this time, ms, smoothed: window.__menuScene.renderMs, for whoever is measuring)
      this.ms = this.ms ? this.ms * 0.8 + (performance.now() - t0) * 0.2 : performance.now() - t0;
      if (typeof window !== 'undefined' && window.__menuScene) window.__menuScene.renderMs = +this.ms.toFixed(1);
    }
  }
  draw(ctx, t, { gpu = false } = {}) {
    // a change of scene: out to black (the scene as it was), the new one staged in the dark, then in from black
    let dark = 0;
    if (this.fade) {
      const F = this.fade, L = fadeLevel(F.t0, t);
      if (L.swap && !F.built) {
        F.built = true; this.pick = { index: F.to, id: MENU_SCENES[F.to].id, name: MENU_SCENES[F.to].name, forced: false };
        this.build(F.to); this.t0 = t; rememberScene(this.store, F.to);
        if (this.announceOn) announce(this.pick);
      }
      dark = L.dark;
      if (L.done) this.fade = null;
    }
    t -= this.t0;
    if (!this.cache || this.cache.width !== PW || t - this.at >= 1 / (this.stage.fps || 12) || t < this.at) this.render(t, gpu);
    ctx.drawImage(this.cache, 0, 0);
    // the lamps over it, each frame: the steady ones a faint point (once a pixel), the blinking ones a point and, lit,
    // a small glow
    const done = new Set();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const s of this.seen) {
      const L = s.lamp, c = lampColor(L.p, t), k = Math.max(c[0], c[1], c[2]) / Math.max(1, L.p.c[0], L.p.c[1], L.p.c[2]);
      if (!L.blink) { const key = s.Y * 4096 + s.X; if (done.has(key)) continue; done.add(key); rect(ctx, c, s.X, s.Y, 1, 1, 0.28); continue; }
      rect(ctx, c, s.X, s.Y, 1, 1, 0.25 + 0.75 * k);
      if (k > 0.8) glow(ctx, c, s.X + 0.5, s.Y + 0.5, 2.2, 0.3);
    }
    ctx.restore();
    if (dark > 0) rect(ctx, [0, 0, 0], 0, 0, PW, PH, dark);
  }
}
/**
 * The note of which scene is showing, where a developer sees it (not on the menu): the document's data-menu-scene
 * (and data-menu-scene-index, from 1), window.__menuScene, and one console line.
 */
export function announce(pick) {
  try {
    if (typeof document !== 'undefined' && document.documentElement) { document.documentElement.dataset.menuScene = pick.id; document.documentElement.dataset.menuSceneIndex = String(pick.index + 1); }
    if (typeof window !== 'undefined') window.__menuScene = { ...pick, number: pick.index + 1 };
    if (typeof console !== 'undefined') console.info(`[menu] scene ${pick.index + 1} of ${MENU_SCENES.length}: ${pick.id} (${pick.name})${pick.forced ? ', named by the address' : ''}`);
  } catch { /* a page without them: no note */ }
}

/** Text drawn n times its size (the pixel font, whole pixels). */
function bigText(ctx, str, x, y, c, n, a = 1) {
  ctx.save(); ctx.translate(x, y); ctx.scale(n, n); text(ctx, str, 0, 0, c, a); ctx.restore();
}
/** Text with its letters set apart (sp more pixels between). */
function spaced(ctx, str, x, y, c, sp, a = 1) {
  let cx = x;
  for (const ch of String(str)) { text(ctx, ch, cx, y, c, a); cx += 4 + sp; }
}

/**
 * The game's name and the menu over the backdrop, down the left of the picture: o.items ({ label, off }: off, an item
 * that can't do its work here, dimmed), o.sel, o.page,
 * o.boxes (mainmenu.js menuBoxes: where each item is, for the highlight), o.note (a line for a while: an export done,
 * a file that wouldn't load), o.desc (the picked item's line, on the developer page, under the list),
 * o.foot (where the saved game is), o.t (seconds the menu's been up: it fades in).
 */
export function drawMenu(ctx, o) {
  const L = LAYOUT, x = L.x, t = o.t ?? 9, a = clamp01((t - 0.4) / 1.2);
  const ty = o.page === 'scenes' ? L.scenes.titleY : L.titleY; // (the scene list is long: its name sits higher, to leave it room)
  // a shade down the left behind the words, so they read over whatever's there
  if (typeof ctx.createLinearGradient === 'function') {
    const g = ctx.createLinearGradient(0, 0, 170, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.62)'); g.addColorStop(0.6, 'rgba(0,0,0,0.28)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 170, PH);
  }
  // the name, as the README gives it: the studio's, EMPTYFISHTANK, small and set apart over DEEP-SPACE WANDERER, an orange rule under it
  spaced(ctx, STUDIO, x, ty, DIM, 2, a);
  bigText(ctx, 'DEEP-SPACE', x, ty + 9, WHITE, 2, a);
  bigText(ctx, 'WANDERER', x, ty + 22, WHITE, 2, a);
  rect(ctx, DASH, x, ty + 36, 72, 1, 0.85 * a);
  rect(ctx, DASH, x + 74, ty + 36, 6, 1, 0.4 * a);
  // the page's heading, and the question on the confirmation
  if (PAGE_TITLES[o.page]) heading(ctx, PAGE_TITLES[o.page], x, pageLayout({ page: o.page }).y0 - 12, DIM, a);
  if (o.page === 'confirm') {
    heading(ctx, CONFIRM_TITLE, x, L.y0, AMBER, a);
    CONFIRM_LINES.forEach((ln, i) => text(ctx, ln, x, L.y0 + 10 + i * 8, DIM, a));
  }
  // the items: the pick on its band with a bright edge, in white; the rest in the HUD's green; one that can't do its
  // work here (AUDIO TESTS in a build without that page) dimmed, picked or not
  ptrReset();
  o.items.forEach((it, i) => {
    const b = o.boxes[i], on = i === o.sel;
    if (on) { rect(ctx, SEL, b[0], b[1], b[2], b[3], 0.85 * a); rect(ctx, GREEN, b[0], b[1], 1, b[3], a); }
    text(ctx, it.label, b[0] + 4, b[1] + Math.round((b[3] - 5) / 2), it.off ? DIM : on ? WHITE : GREEN, (on ? 1 : 0.85) * a);
    if (on) ptrOffer(b, [textBox(it.label, b[0] + 4, b[1] + Math.round((b[3] - 5) / 2))], [0, 0, PW, PH]);
  });
  // at the foot: a note while there is one (an export done, a file that wouldn't load), else where the saved game is
  // (on the developer page the picked page's line goes first, the note under it)
  const room = PW - 2 * x; // (as far as the picture's right edge, as far in as the left)
  if (o.page === 'scenes') { /* (the scene list runs down to the foot: no line there) */ } else {
    if (o.desc) text(ctx, cutPx(o.desc, room), x, L.descY, DIM, a);
    if (o.note) text(ctx, cutPx(o.note, room), x, o.desc ? L.descY + 8 : 168, AMBER, a);
    else if (o.foot && !o.desc) text(ctx, cutPx(o.foot, room), x, 168, DIM, 0.75 * a);
  }
  // the first moments: up out of black
  if (t < 2) rect(ctx, [0, 0, 0], 0, 0, PW, PH, 1 - clamp01(t / 2));
  drawPointer(ctx, `${o.page}:${o.items.length}`, 0, 0, UK, [0, 0, PW, PH]); // (the mouse's pointer: the system map's cursor, morphing round an item's text)
}
