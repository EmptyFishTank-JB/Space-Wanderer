// The loading screen's station (owner, 2026-12-29): Tsiolkovsky Station turning slowly on black in the middle of the picture, the size it is in the main menu's second
// scene (src/flight/menustages.js EARTH_SHOT: the same station, the same 14 km, the same reference lens, the same Sun on it), with no Earth and no sky behind it. It
// is drawn by the menu's own renderer (src/flight/menurender.js), so with the game's own station on the card once the card's warm-up is done (its first card frame is
// what the loading screen's STATION item waits for: the frame's passes and the station's are then built), and by the processor before that and on SOFTWARE.
// A dozen pictures a second, as the menu draws its scenes. Nothing is read back (the picture goes onto the screen as the menu's does).
import { v3 } from '../flight/world3d.js';
import { solScene, EARTH_SHOT, aimed, placed } from '../flight/menustages.js';
import { MenuRenderer } from '../flight/menurender.js';
import { blankSky } from '../render/sky.js';
import { gfx } from '../render/graphics.js';
import { W as PW, H as PH } from '../render/gfx.js';

/** Where the station sits on the 320 x 180 picture (above the name and the bar), how fast it turns (radians a second) and how often it is drawn (pictures a second). */
export const STATION_AT = [160, 52], TURN = 0.18, FPS = 12;

/** The stage: menu scene 2's Sol at its moment, with only Tsiolkovsky in it (the worlds taken out, the star kept for its light), the camera 14 km off with the station on STATION_AT. */
export function stageLoadingStation(space, S = EARTH_SHOT) {
  const { scene, st } = solScene(space, S.mt, S.station);
  if (!st) return null;
  const E = scene.byId.earth, away = v3.norm(v3.sub(E.c, st.c));
  const base = placed(st.c, aimed(away, S.up, S.yaw, S.pitch), STATION_AT, S.D);
  scene.bodies = scene.bodies.filter((b) => b === scene.star || (b.b && b.b.kind === 'star')); // (no Earth, no Moon: black behind it)
  // its axis as the menu turns it (three quarters to the camera), then turned about the camera's up as time goes
  const ax0 = v3.norm(v3.add(v3.add(v3.mul(base.r, S.axis[0]), v3.mul(base.f, S.axis[1])), v3.mul(base.u, S.axis[2])));
  return { scene, st, base, ax0 };
}
/** The station's axis t seconds in: the menu's, turned TURN radians a second about the camera's up. */
export function axisAt(stage, t) {
  const B = stage.base, a = TURN * t, c = Math.cos(a), s = Math.sin(a), x = v3.dot(stage.ax0, B.r), y = v3.dot(stage.ax0, B.f), z = v3.dot(stage.ax0, B.u);
  return v3.norm(v3.add(v3.add(v3.mul(B.r, x * c - y * s), v3.mul(B.f, x * s + y * c)), v3.mul(B.u, z)));
}

/**
 * The station, kept between frames: draw(ctx, nowMs, { gpu }) puts it on the picture (ctx: a 320 x 180 context, or the screen's, scaled to it). gpu: the card draws it (the
 * GPU chosen and its warm-up done); onCard says whether a card picture has been drawn yet (the loading screen's STATION item).
 */
export class LoadingStation {
  constructor(space) {
    this.stage = stageLoadingStation(space);
    this.sky = this.stage ? blankSky(this.stage.scene.sys) : null; // (black behind it: blackSky(skyFor(...)) as drawn, without making a whole sky first)
    this.R = this.stage ? new MenuRenderer() : null;
    this.cache = null; this.at = -1; this.t0 = null; this.onCard = false; this.ms = 0; this.failed = !this.stage;
  }
  render(t, gpu) {
    const S = this.stage;
    if (!this.cache) { this.cache = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(PW, PH) : Object.assign(document.createElement('canvas'), { width: PW, height: PH }); }
    S.st.axis = axisAt(S, t);
    const t0 = performance.now(), x = this.cache.getContext('2d');
    x.fillStyle = '#000'; x.fillRect(0, 0, PW, PH);
    this.R.render(x, { scene: S.scene, sky: this.sky, cam: S.base, t, wt: t * 40, craft: null, models: [], lamps: [], spots: [], rocks: [], beams: [], rounds: [], impacts: [], booms: [], frameToWorld: (d) => d,
      post: { fog: false, shafts: false, shadows: false, detail: true, dof: 0, gpu: !!gpu, planetshine: gfx('planetshine'), skyLight: gfx('skyLight') } }, 1);
    if (gpu) this.onCard = true;
    this.at = t; this.ms = this.ms ? this.ms * 0.8 + (performance.now() - t0) * 0.2 : performance.now() - t0;
  }
  /** The station onto ctx, whose picture is w x h device pixels (the 320 x 180 picture scaled to it, nearest). */
  draw(ctx, nowMs, { gpu = false, w = PW, h = PH } = {}) {
    if (this.failed) return;
    if (this.t0 === null) this.t0 = nowMs;
    const t = (nowMs - this.t0) / 1000;
    try { if (!this.cache || t - this.at >= 1 / FPS || (gpu && !this.onCard)) this.render(t, gpu); } catch (e) { this.failed = true; console.warn('The loading screen\'s station would not draw: the screen goes on without it.', e); return; }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.cache, 0, 0, w, h);
  }
}
