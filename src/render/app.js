// Browser renderer: owns the visible canvas, the 320×180 framebuffer and the
// frame loop. Reads the live sim (never writes it), asks the director which
// feed to show, and blits at the largest whole-number scale that fits.
import { W, H, PPM, rect, setPictureWidth, W_BASE } from './gfx.js';
import { Director, interestingRooms, EVA } from './director.js';
import { spaceView } from './spaceview.js';
import { TravelerTracker } from './actor.js';
import { renderRoomFeed } from './feed.js';
import { renderExteriorFeed } from './exterior.js';
import { renderEvaFeed, evaActive } from './eva.js';
import { renderRoverFeed, roverActive } from './rover.js';
import { renderPortFeed, ashore } from './port.js';
import { makeCanvas } from './celestial.js';
import * as UI from './ui.js';
import { drawPicture } from './film.js';
import { picks } from './picks.js';
import { pad, BTN } from '../ui/gamepad.js';

export function renderFeed(ctx, feedId, m, director) {
  picks.begin();
  const def = director.feedDef(feedId);
  if (feedId === EVA) return renderEvaFeed(ctx, m);
  if (def.rover) return renderRoverFeed(ctx, m);
  if (def.port) return renderPortFeed(ctx, m);
  if (def.exterior) return renderExteriorFeed(ctx, m, def);
  const roomW = m.data.rooms[def.room].width;
  const here = m.pos.room === def.room;
  const camX = m.camX ?? director.cameraX(feedId, roomW, m.pos.x * PPM, m.dt, here);
  return renderRoomFeed(ctx, { ...m, room: def.room, camX, feed: def, feeds: director.feeds });
}

export class TerrariumRenderer {
  constructor({ canvas, runner, data, cameras, onFeedChange, onFrame }) {
    this.canvas = canvas;
    this.runner = runner;
    this.data = data;
    this.cameras = cameras;
    this.fb = makeCanvas(W, H);
    this.fbx = this.fb.getContext('2d', { willReadFrequently: true });
    this.director = new Director(cameras);
    this.tracker = new TravelerTracker();
    this.events = [];
    this.onFeedChange = onFeedChange;
    this.onFrame = onFrame;
    this.last = null;
    this.feed = null;
    this.resize();
    window.addEventListener('resize', () => this.resize());
    UI.onScreenFit(() => this.resize());
  }

  /** Sim events arrive here (the director reacts to some of them). */
  push(events) { for (const e of events) this.events.push(e); if (this.events.length > 500) this.events.splice(0, this.events.length - 500); }

  resize() {
    const dpr = window.devicePixelRatio || 1, mode = UI.screenFit();
    // FILL SCREEN, playing (walking the ship or flying): the picture as wide as the screen's shape, so more of the world
    // shows to the sides and nothing's stretched (up to a 21:9 screen's); otherwise the 320 the cameras are drawn for
    const playing = !!(this.walk && this.walk.on);
    setPictureWidth(mode === 'fill' && playing ? Math.min(420, Math.max(W_BASE, (H * innerWidth) / innerHeight)) : W_BASE);
    this.wide = W;
    if (!this.fb || this.fb.width !== W) { this.fb = makeCanvas(W, H); this.fbx = this.fb.getContext('2d', { willReadFrequently: true }); }
    // the canvas's own pixels: a whole number of them a picture pixel (pixel perfect), or as many as fit (fit, fill)
    const best = Math.min((innerWidth * dpr) / W, (innerHeight * dpr) / H);
    const scale = mode === 'pixel' ? Math.max(1, Math.floor(best)) : Math.max(1, best);
    this.canvas.width = Math.round(W * scale);
    this.canvas.height = Math.round(H * scale);
    { this.canvas.style.width = `${(W * scale) / dpr}px`; this.canvas.style.height = `${(H * scale) / dpr}px`; }
    const ctx = this.canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    this.scale = scale;
    // the UI's own layer, at the screen's pixels: the HUD and panels drawn on it in UI units (src/render/ui.js)
    this.ui = makeCanvas(this.canvas.width, this.canvas.height);
    this.uix = this.ui.getContext('2d');
    UI.layoutUi(this.canvas.width, this.canvas.height, scale);
  }
  /** The UI layer, cleared and set to draw in UI units, for this frame. */
  uiLayer() {
    const g = this.uix;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.ui.width, this.ui.height);
    g.setTransform(UI.U, 0, 0, UI.U, 0, 0);
    g.imageSmoothingEnabled = false;
    return g;
  }

  start() {
    const frame = () => {
      try { this.frame(); } catch (err) { console.error('terrarium: render error', err); }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  frame() {
    const now = performance.now() / 1000;
    const dt = this.last === null ? 0 : Math.min(0.1, now - this.last);
    this.last = now;
    const state = this.runner.state;
    if (this.runner.catchingUp) return; // still catching up: the screen stays dark
    // walking or flying started or stopped, with FILL SCREEN: the picture's width follows
    if (UI.screenFit() === 'fill' && (W !== W_BASE) !== !!(this.walk && this.walk.on) && innerWidth / innerHeight > W_BASE / H + 0.01) this.resize();
    pad.poll();
    if (pad.justConnected) { pad.justConnected = false; if (this.walk) this.walk.say(`Controller connected. ${this.walk.on ? '' : 'Start to walk the ship'}`, 4); }
    if (this.walk && !this.walk.on && pad.tap(BTN.START)) { pad.consume(BTN.START); this.walk.enter(state); } // from the cameras, Start walks the ship
    const alpha = this.runner.alpha();
    const pos = this.tracker.update(state, alpha, now);
    const tr = state.traveler;
    const events = this.events;
    this.events = [];
    const feed = this.director.update(now, {
      travelerRoom: pos.room, eva: evaActive(state), rover: roverActive(state), port: ashore(state), events, shipMode: state.ship.flight.mode, heat: state.ship.thermal.heat,
      travelerStill: !tr.move && tr.activity && tr.activity.phase === 'perform', interestingRooms: interestingRooms(state),
    });
    if (feed !== this.feed) { this.feed = feed; if (this.onFeedChange) this.onFeedChange(feed); }
    const view = spaceView(state, this.data);
    if (this.walk) this.walk.see(state);
    // a flight under way at a render scale: the picture drawn on a wider canvas (in its own 320×180 terms, scaled; the
    // flight's 3D in the canvas's own pixels, src/flight/render.js)
    const rs = UI.renderScale(), hi = rs > 1 && this.walk && this.walk.on && this.pilot && this.pilot.session;
    let g = this.fbx, fb = this.fb;
    if (hi) {
      const w = Math.round(W * rs), h = Math.round(H * rs);
      if (!this.fbHi || this.fbHi.width !== w) { this.fbHi = makeCanvas(w, h); this.fbHix = this.fbHi.getContext('2d'); }
      g = this.fbHix; fb = this.fbHi;
      g.setTransform(rs, 0, 0, rs, 0, 0);
      g.imageSmoothingEnabled = false;
    }
    if (this.walk && this.walk.on) {
      // walking the ship: first person, in place of the cameras
      this.walk.frame(g, { state, data: this.data, view, t: now, alpha, pos, tracker: this.tracker, dt, ui: this.uiLayer() });
      this.uiDrawn = true;
      if (this.onFrame) this.onFrame({ state, data: this.data, feedId: 'WALK', feedDef: this.walk.feedDef(), pos, tracker: this.tracker, view, t: now, dt });
    } else {
      view.chart = !!this.chart; // telemetry on: the star chart overlay
      renderFeed(this.fbx, feed, { state, data: this.data, view, t: now, alpha, pos, tracker: this.tracker, dt }, this.director);
      if (this.onFrame) this.onFrame({ state, data: this.data, feedId: feed, feedDef: this.director.feedDef(feed), pos, tracker: this.tracker, view, t: now, dt });
    }
    const fade = this.walk && this.walk.on ? 0 : this.director.fadeAmount(now);
    if (fade > 0) rect(this.fbx, [0, 0, 0], 0, 0, W, H, fade);
    const ctx = this.canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    // the picture, with the film look: its colors split a little toward the edges, grain, dark corners (src/render/film.js)
    drawPicture(ctx, fb, this.canvas.width, this.canvas.height, now);
    // and the UI over it, when there is one (walking or flying: the cameras draw their own, in the picture)
    if (this.walk && this.walk.on && this.uiDrawn) ctx.drawImage(this.ui, 0, 0);
    // the frames-a-second counter (the options): averaged over the last half second, top middle, small
    const nowMs = performance.now();
    this.fpsN = (this.fpsN || 0) + 1;
    if (!this.fpsT || nowMs - this.fpsT > 500) { this.fps = this.fpsT ? (this.fpsN * 1000) / (nowMs - this.fpsT) : 0; this.fpsT = nowMs; this.fpsN = 0; }
    if (UI.fpsShown() && this.fps) {
      const s = `${Math.round(this.fps)} FPS`, k = Math.max(1, Math.round(this.canvas.height / 360));
      ctx.save(); ctx.font = `${10 * k}px ui-monospace, Menlo, Consolas, monospace`; ctx.textBaseline = 'top';
      const w = ctx.measureText(s).width;
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(this.canvas.width / 2 - w / 2 - 4 * k, 2 * k, w + 8 * k, 13 * k);
      ctx.fillStyle = this.fps >= 50 ? '#7fe0a0' : this.fps >= 30 ? '#f0c060' : '#ff6a50';
      ctx.fillText(s, this.canvas.width / 2 - w / 2, 4 * k); ctx.restore();
    }
    this.uiDrawn = false;
  }
}
