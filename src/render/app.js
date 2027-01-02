// Browser renderer: owns the visible canvas, the 320×180 framebuffer and the
// frame loop. Reads the live sim (never writes it), asks the director which
// feed to show, and blits at the largest whole-number scale that fits.
import { uploadFrame } from './gpu/upload-queue.js';
import { residency } from './gpu/residency.js';
import { W, H, PPM, rect, text, textWidth, setPictureWidth, W_BASE } from './gfx.js';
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
import { gridContext } from '../flight/hudfont.js';
import { drawPicture, filmSettings, filmPlan, menuLook, MENU_FX } from './film.js';
import { speedPost, radialBlur, speedPostOn } from './speedpost.js';
import { frameBegin, frameEnd, noteReadback, cpuContext } from './gpu/readback-watch.js';
/** Frames in a row the card's frame may leave the picture's effects undone before the picture moves to a canvas kept in memory for the processor to do them (app.js frame). */
export const CARD_MISS_FRAMES = 3;
import { gfx, gfxAll, autoScale, quantOf, live as gfxLive, gpuFrameOk, scaleOut, upPlan } from './graphics.js';
import { taaPlan, upScaleOf } from './taa.js';
import { gpuDecide, gpuFrameWanted, frameState, gpuFrameTook } from './gpu/context.js';
import { gpuPost } from './gpu/post-gl.js';
import { drawDevice } from './gpu/device-canvas.js';
import { bloomPass, fxaaPass, sharpenPass, quantizePass } from './post.js';
import { walkCardReady, walkCardCan, picture as walkCardPicture } from '../walk/walk-card.js';
import { bloomOptions, SHARPEN_OPTIONS } from './picture-fx.js';
import { PictureHold } from './hold.js';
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
    // (the page's canvas made first here, and said never to be read often: the card's picture is put on it by drawImage every frame, a copy on the card only while the browser keeps
    // the canvas there, and a canvas whose reading is left undecided can be moved to the processor by the browser after a read, every copy then a readback: the readback hunt)
    try { canvas.getContext('2d', { willReadFrequently: false }); } catch { /* a stand-in canvas */ }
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
    // the UI's own layer, on the picture's own pixel grid (src/render/ui.js): a canvas of texels, scaled up as the picture is
    UI.layoutUi(this.canvas.width, this.canvas.height, scale, this.hudScale());
    this.uiSheet();
  }
  /** The render scale the HUD's grid follows: the one set (capped to what the screen has), or under AUTO a fixed one (2 at most), so the HUD never reflows as AUTO moves. */
  hudScale() {
    const cap = Math.max(1, this.canvas.width / W), set = scaleOut(); // (an upscale's: its output scale)
    return Math.min(set === 'auto' ? 2 : set, cap);
  }
  /** The layer's canvas, at the size the layout says (made again when that changes). */
  uiSheet() {
    if (!this.ui || this.ui.width !== UI.LW || this.ui.height !== UI.LH) { this.ui = makeCanvas(UI.LW, UI.LH); this.uix = this.ui.getContext('2d'); }
    return this.uix;
  }
  /** The UI layer, cleared and set to draw in UI units, for this frame. */
  uiLayer() {
    if (this.hudScale() !== UI.RS_HUD) UI.layoutUi(this.canvas.width, this.canvas.height, this.scale, this.hudScale());
    const g = this.uiSheet();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.ui.width, this.ui.height);
    return gridContext(g, UI.K);
  }

  start() {
    let drawnAt = null, lastTs = null;
    const frame = (ts) => {
      requestAnimationFrame(frame);
      // the screen's own rate, from the shortest time between the browser's frames lately (slowly let go of, should
      // the screen change); while the game draws slower than the screen, it's the game's rate (the GRAPHICS screen
      // says the screen's only when the frames keep up)
      const gap = lastTs === null ? 0 : ts - lastTs;
      if (gap > 2 && gap < 100) { this.gapMin = Math.min((this.gapMin || gap) * 1.001, gap); gfxLive.hz = 1000 / this.gapMin; }
      lastTs = ts;
      // the frame rate's cap: a frame only once its time has come, kept in step (so 60 on a 144 Hz screen is 60)
      const cap = gfx('fpsCap');
      if (cap) {
        const every = 1000 / cap;
        if (drawnAt !== null && ts - drawnAt < every - 1) return;
        drawnAt = drawnAt !== null && ts - drawnAt < every * 2 ? drawnAt + every : ts;
      }
      frameBegin(); // (the frame's readbacks and waits counted from here: readback-watch.js)
      try { this.frame(); } catch (err) { console.error('terrarium: render error', err); } finally { frameEnd(); }
    };
    requestAnimationFrame(frame);
  }
  /**
   * A frame of the loading screen: the card's warm-up stepped (gpuDecide; not on the very first frame, which is the screen alone: a software card builds its whole
   * warm-up in its first step), the listed passes warmed, A or START to skip where it may, and the screen over black.
   */
  loadingFrame(nowMs) {
    const L = this.loading;
    if (L.frames > 0) gfxLive.renderer = gpuDecide(gfx('renderer'), location.search, true);
    if ((pad.tap(BTN.A) || pad.tap(BTN.START)) && L.skip(nowMs)) { pad.consume(BTN.A); pad.consume(BTN.START); }
    L.tick(nowMs, L.frames > 0 ? gfxLive.renderer : null);
    if (!L.shown) return; // (handed over: the next frame is the game's)
    const ctx = this.canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.loadingStation) this.loadingStation(ctx, nowMs, L); // (the turning station, drawn into the picture: src/ui/loading-station.js)
    const g = this.uiLayer();
    L.draw(g, UI.UW, UI.UH, nowMs);
    ctx.drawImage(this.ui, 0, 0, this.canvas.width, this.canvas.height);
  }
  /** A canvas of the picture's kept by name, made again when its size changes; cpu: kept in memory, for reading back (getImageData). */
  pic(name, w, h, cpu = false) {
    const p = (this.pics ||= {})[name];
    if (p && p.canvas.width === w && p.canvas.height === h && p.cpu === cpu) return p;
    const canvas = makeCanvas(w, h);
    // (not cpu: said so, so the browser keeps it on the card whatever reads it: the card's picture goes into it with no trip back)
    return (this.pics[name] = { canvas, ctx: canvas.getContext('2d', { willReadFrequently: !!cpu }), cpu });
  }
  /**
   * The render scale AUTO has picked (dynamic resolution): looked at again every second and a half, a step down when
   * the frames take nearly all the time the frame rate allows (the cap's, or 60 a second's), a step up when they take
   * well under half of it; never above the screen's own pixels to a picture pixel.
   */
  autoPick() {
    const t = performance.now();
    if (!this.autoAt || t - this.autoAt > 1500) {
      this.autoAt = t;
      const was = gfxLive.scale;
      gfxLive.scale = autoScale(was, this.msAvg || 0, 1000 / (gfx('fpsCap') || 60), Math.min(UI.SCALE_MAX_ENABLED, this.canvas.width / W)); // (AUTO never past the highest enabled scale)
      if (gfxLive.scale !== was) this.msAvg = null; // (measured afresh at the new scale)
    }
    return gfxLive.scale;
  }
  /**
   * The picture's own effects, on the finished picture (src/render/post.js): bloom, FXAA, sharpening, read back from
   * its canvas, worked on, and put back; then, with q (quantOf: the palette and the dither), the picture in its colors,
   * in its own pixels. s: the render scale (so they reach as far at any). only: q alone (after the motion blur). done: what the
   * card's frame did already (frameState.fxDone: bloom, fxaa, sharpen), left out here.
   */
  picturePasses(pic, s, q = null, only = false, done = null) {
    const bloom = !only && !(done && done.bloom) && gfx('bloom'), fxaa = !only && !(done && done.fxaa) && gfx('aa') === 'fxaa', sharp = !only && !(done && done.sharpen) && gfx('sharpen');
    if (!bloom && !fxaa && !sharp && !q) return;
    const x = pic.getContext('2d'), w = pic.width, h = pic.height, S = (this.postScratch ||= {});
    if (!cpuContext(x)) noteReadback('cardReads', 'the picture\'s effects read a canvas on the card (app.js picturePasses)');
    const img = x.getImageData(0, 0, w, h);
    if (bloom) bloomPass(img.data, w, h, bloomOptions(bloom, s), S);
    if (fxaa) fxaaPass(img.data, w, h, S);
    if (sharp) sharpenPass(img.data, w, h, SHARPEN_OPTIONS, S);
    if (q) quantizePass(img.data, w, h, q, S);
    x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.putImageData(img, 0, 0); x.restore();
  }
  /**
   * Motion blur: the last frames' picture laid over this one, fading, so what moves leaves a trail (k: how much of it
   * stays from a frame at 60 a second; fewer frames a second, less of it each). Off: the copy let go.
   */
  motionBlur(pic, dt) {
    const mb = gfx('motionBlur');
    if (!mb) { this.prevPic = null; return; }
    const prev = this.pic('prev', pic.width, pic.height), x = pic.getContext('2d');
    // (a cut, to another place or view: the picture's 8 × 8 likeness changed a lot, and the last frame's let go, so
    // the old scene never fades out over the new)
    const tiny = this.pic('mbTiny', 8, 8, true);
    if (!cpuContext(x)) noteReadback('cardToCpu', 'the motion blur\'s likeness of a canvas on the card (app.js motionBlur)');
    tiny.ctx.drawImage(pic, 0, 0, 8, 8);
    const sig = tiny.ctx.getImageData(0, 0, 8, 8).data;
    let diff = 0;
    if (this.mbSig) for (let i = 0; i < sig.length; i += 4) diff += Math.abs(sig[i] - this.mbSig[i]) + Math.abs(sig[i + 1] - this.mbSig[i + 1]) + Math.abs(sig[i + 2] - this.mbSig[i + 2]);
    this.mbSig = sig.slice();
    if (diff / 192 > 28) this.prevPic = null;
    if (this.prevPic === prev.canvas) {
      x.save(); x.setTransform(1, 0, 0, 1, 0, 0);
      x.globalAlpha = (mb === 1 ? 0.3 : 0.5) ** Math.max(1, Math.min(4, (dt || 1 / 60) * 60));
      x.drawImage(prev.canvas, 0, 0);
      x.restore();
    }
    prev.ctx.globalCompositeOperation = 'copy'; prev.ctx.drawImage(pic, 0, 0); prev.ctx.globalCompositeOperation = 'source-over';
    this.prevPic = prev.canvas;
  }

  /**
   * The picture onto the screen with the film look: on the card where the GPU frame is on (src/render/gpu/post-gl.js filmLook: the fringes, the
   * grain and the dark corners, each as set, as one shader, the picture sent up at most once, not at all where it is still the card's own; the page's canvas gets the card's by one drawImage), else
   * film.js's drawPicture. The menu's own look (scan lines, flicker) is the canvas's either way.
   */
  film(ctx, fb, w, h, now, upscale, menuFx, frameOn, stamp = null) {
    const X = frameOn ? gpuPost() : null, plan = X ? filmPlan(fb.width, fb.height, w, h, filmSettings(), upscale, menuFx) : null;
    if (plan) {
      try {
        const c = X.filmLook(fb, { ...plan.P, mw: plan.mw, mh: plan.mh, filter: plan.filter, n: plan.n, t: now, stamp, exact: plan.smoothOut });
        ctx.imageSmoothingEnabled = plan.smoothOut;
        drawDevice(ctx, c, 0, 0, w, h); // (the look's corner of the card's canvas: gpu/device-canvas.js)
        ctx.imageSmoothingEnabled = false;
        if (menuFx) menuLook(ctx, w, h, now, menuFx);
        return;
      } catch (e) { console.warn('The film look on the card failed: the processor draws it.', e); }
    }
    drawPicture(ctx, fb, w, h, now, filmSettings(), upscale, menuFx);
  }

  frame() {
    uploadFrame(); // (the card's uploads: a new frame's budget, src/render/gpu/upload-queue.js)
    residency.frame(); // (the card's residency: what was not used for long, past the budgets, let go: src/render/gpu/residency.js)
    const nowMs0 = performance.now(), now = nowMs0 / 1000;
    const dt = this.last === null ? 0 : Math.min(0.1, now - this.last);
    this.last = now;
    const state = this.runner.state;
    // walking or flying started or stopped, with FILL SCREEN: the picture's width follows
    if (UI.screenFit() === 'fill' && (W !== W_BASE) !== !!(this.walk && this.walk.on) && innerWidth / innerHeight > W_BASE / H + 0.01) this.resize();
    pad.poll();
    // the loading screen (src/ui/loading.js): up until the card's warm-up and the listed passes are ready, drawn instead of the game (the game held under it)
    if (this.loading && this.loading.shown) { this.loadingFrame(nowMs0); return; }
    if (this.runner.catchingUp) return; // still catching up: the screen stays dark (the loading screen above is drawn meanwhile: the catch-up runs on a job worker, src/jobs/sim-jobs.js)
    if (pad.justConnected) { pad.justConnected = false; if (this.walk) this.walk.say(`Controller connected. ${this.walk.on ? '' : 'Start to walk the ship'}`, 4); }
    if (pad.notice && this.walk) { this.walk.say(pad.notice, 6); pad.notice = null; } // (a pad whose layout isn't the standard one: say so once; the Controls and Options say more)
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
    // what draws the worlds this frame: the processor, or the graphics card when RENDERER says GPU (or the address's
    // ?renderer=) and it can run (src/render/gpu/context.js: no card made unless it's asked for)
    gfxLive.renderer = gpuDecide(gfx('renderer'), location.search, true);
    if (this.loading && !this.loading.finished) this.loading.tick(nowMs0, gfxLive.renderer, 2); // (a skipped loading screen: what it had still to warm goes on behind the game, a little a frame)
    // the game under way at a render scale: the picture drawn on a bigger canvas (in its own 320×180 terms, scaled; the
    // 3D, flying and walking, in the canvas's own pixels: src/flight/render.js, src/walk/render.js). The scale as set,
    // or AUTO's pick; with SSAA drawn twice as fine again (at most 4X) and averaged down to it after
    // (never finer than the screen has pixels for: a picture bigger than the canvas only costs, and scaling it down
    // unevenly makes it worse)
    // (AUTO doesn't move while a picture's held: the frames it would go by aren't being drawn)
    const cap = Math.max(1, this.canvas.width / W), set = scaleOut(), rs = Math.min(set === 'auto' ? (this.holding ? gfxLive.scale : this.autoPick()) : set, cap);
    // (temporal upscaling, the RENDER SCALE's FROM choices or ?taau=R: the flight's views drawn smaller (taa.js upScaleOf) and rebuilt at the render scale by the card's frame
    // (src/render/gpu/taa-gl.js, docs/taa/README.md); walking, or with no card frame to rebuild it, drawn at the render scale as ever)
    const flying = !!(this.walk && this.walk.on && this.walk.hooks && this.walk.hooks.flying && this.walk.hooks.flying()), up = upPlan();
    const upOn = !!up && flying && rs > 1 && gpuFrameWanted(gfxLive.renderer) && !!gpuPost() && upScaleOf(rs, up.ratio) < rs, ri = upOn ? upScaleOf(rs, up.ratio) : rs;
    const ss = upOn ? ri : gfx('aa') === 'ssaa' ? Math.min(4, rs * 2, Math.max(rs, cap)) : rs;
    // (walking with no flight under way, the voyage's own, the same: the interior, the hull and what's outside it at the scale)
    const hi = (ss > 1 || ss !== rs) && this.walk && this.walk.on;
    // the palette and the dither, on the 3D (walking or flying: the cameras' own pictures are left as they are)
    let quant = this.walk && this.walk.on ? quantOf() : null;
    // (read back for the picture's own effects: kept in memory then, not on the graphics card; what the card did to the last frame needs none)
    const pf = this.gpuFxPrev || {}, frameOn = gpuFrameWanted(gfxLive.renderer), quant0 = quant;
    const fxMissing = (d, qd) => !!((gfx('bloom') && !d.bloom) || (gfx('aa') === 'fxaa' && !d.fxaa) || (gfx('sharpen') && !d.sharpen) || (quant0 && !(qd || d.quant)));
    // (a frame or two whose card frame left them undone (a pass that failed, a frame the processor drew, the first frames) keeps the card's canvas: the effects are left out of
    // those frames, not the card's picture read back for them and copied into a processor canvas the frame after; CARD_MISS_FRAMES in a row and the canvas in memory is taken,
    // as when the card does none of them (walking with no flight under way, the processor's renderer))
    const cardEnds = frameOn && !!(this.walk && this.walk.on) && !!gpuPost();
    // (on foot, the walk's own card end takes any frame the flight's does not (src/walk/walk-card.js): the card's canvas kept for it)
    const walkEnds = cardEnds && walkCardCan() && !(hi && ss > rs) && !(this.walk.hooks && this.walk.hooks.flying());
    const cpu = fxMissing(pf, this.gpuQuantPrev) && !(cardEnds && ((this.fxMiss || 0) < CARD_MISS_FRAMES || walkEnds));
    // (with the card's frame ending the picture and nothing to be read back, the picture's canvas is one the browser keeps on the card: the frame is put on it and the film look
    // reads it with no trip through the processor. this.fb is kept in memory for the effects and cameras that read it, so copying the card's picture onto it would be a readback a frame)
    const onCard = !cpu && cardEnds, own = onCard ? this.pic('card', this.fb.width, this.fb.height) : { canvas: this.fb, ctx: this.fbx };
    let g = own.ctx, fb = own.canvas;
    // a picture held still (behind the pause screen and the screens off it, the galaxy map): the scene draws its 3D a
    // few frames and then leaves it undrawn, the kept picture shown instead, until a setting, the window or the scale
    // changes (src/render/hold.js)
    const hold = (this.hold ||= new PictureHold()).begin(() => `${W}|${rs}|${ss}|${this.canvas.width}x${this.canvas.height}|${JSON.stringify(gfxAll())}`);
    if (hi) {
      const p = this.pic('hi', Math.round(W * ss), Math.round(H * ss), cpu && ss === rs);
      g = p.ctx; fb = p.canvas;
      g.setTransform(ss, 0, 0, ss, 0, 0);
      g.imageSmoothingEnabled = false;
    }
    // the picture's own effects on the card (stage 5b), where the flight's GPU frame ends the picture: the SSAA average, bloom, FXAA, sharpening
    // and the palette, as passes of that frame (its tail does what it can and says what in frameState.fxDone); the render scale's canvas the
    // average goes into is made here, and the motion blur's trail is kept there too (the last picture and the likeness it is judged by)
    const ssOut = hi && ss !== rs ? (rs > 1 ? this.pic('ss', Math.round(W * rs), Math.round(H * rs), cpu) : own) : null; // (and the upscale's output, made the same way)
    // (TAA, on the flight's views (the card's frame resolves it at its end): the ANTI-ALIASING row's TAA (at 1X only the shimmer calmed, no blur), or the upscale; walking, FXAA in its place)
    const taaAa = gfx('aa') === 'taa', plan = flying ? taaPlan({ aa: gfx('aa'), up: upOn ? rs : 0, scale: ri, out: rs, search: location.search }) : null;
    this.frameNo = (this.frameNo || 0) + 1;
    frameState.fx = this.walk && this.walk.on && frameOn && gpuPost()
      ? { bloom: gfx('bloom') | 0, fxaa: gfx('aa') === 'fxaa' || (taaAa && !plan), sharpen: !!gfx('sharpen'), motionBlur: gfx('motionBlur') | 0, dt, frame: this.frameNo, quant, scale: hi ? rs : 1, ssaa: ssOut && !upOn ? { w: ssOut.canvas.width, h: ssOut.canvas.height, ctx: ssOut.ctx } : null,
        taa: plan ? { ...plan, out: upOn ? { w: ssOut.canvas.width, h: ssOut.canvas.height, ctx: ssOut.ctx } : null } : null }
      : null;
    frameState.fxDone = null;
    if (this.walk && this.walk.on) {
      // walking the ship: first person, in place of the cameras
      frameState.quantDone = false;
      this.walk.frame(g, { state, data: this.data, view, t: now, alpha, pos, tracker: this.tracker, dt, ui: this.uiLayer(), hold });
      // (on foot with no card frame ending it (nothing outside in view, a fight, the ductwork): the picture's own effects on the card all the same, src/walk/walk-card.js)
      if (!frameState.fxDone && frameState.fx && !(this.walk.hooks && this.walk.hooks.flying()) && walkCardReady(g)) walkCardPicture(g, fb, fb.width, fb.height);
      // (the flight's GPU frame put the palette and dither on the picture itself: the pass here would only read it back to do it again)
      this.gpuQuantPrev = frameState.quantDone;
      if (frameState.quantDone) quant = null;
      this.uiDrawn = true;
      if (this.onFrame) this.onFrame({ state, data: this.data, feedId: 'WALK', feedDef: this.walk.feedDef(), pos, tracker: this.tracker, view, t: now, dt });
    } else {
      view.chart = !!this.chart; // telemetry on: the star chart overlay
      renderFeed(this.fbx, feed, { state, data: this.data, view, t: now, alpha, pos, tracker: this.tracker, dt }, this.director);
      if (this.onFrame) this.onFrame({ state, data: this.data, feedId: feed, feedDef: this.director.feedDef(feed), pos, tracker: this.tracker, view, t: now, dt });
    }
    const fxd = frameState.fxDone; // (what the flight's frame did on the card this frame)
    this.gpuFxPrev = fxd;
    const undone = fxMissing(fxd || {}, frameState.quantDone); // (effects wanted that the card did not do this frame)
    this.fxMiss = undone ? (this.fxMiss || 0) + 1 : 0;
    frameState.fx = null;
    const held = this.hold.end(hold);
    this.holding = held !== 'none';
    if (held === 'use' && this.heldPic) fb = this.heldPic; // (the kept picture: nothing drawn under it, nothing to do to it)
    else {
      // SSAA: the picture drawn twice as fine, averaged down to the render scale (and an upscale's: drawn smaller, rebuilt at the render scale by the card, or here smoothly scaled up where it was not)
      if (hi && ss !== rs) {
        const out = fxd && (fxd.ssaa || fxd.taa) && ssOut ? ssOut : (rs > 1 ? this.pic('ss', Math.round(W * rs), Math.round(H * rs), cpu) : own); // (averaged or rebuilt on the card already: what's drawn over the picture is scaled over it)
        out.ctx.save(); out.ctx.setTransform(1, 0, 0, 1, 0, 0);
        out.ctx.imageSmoothingEnabled = true; out.ctx.imageSmoothingQuality = 'high';
        out.ctx.drawImage(fb, 0, 0, out.canvas.width, out.canvas.height);
        out.ctx.restore();
        fb = out.canvas;
      }
      // the picture's own effects (bloom, FXAA, sharpening), then the motion blur's trail, then the palette over it all
      // (in one read-back with the effects when there's no trail)
      const mb = !!gfx('motionBlur');
      // (the card did the trail too: the processor's kept picture is let go, so a frame of the processor's never lays a stale one over its own)
      const mbDone = !!(fxd && fxd.motionBlur);
      // (the picture on a canvas the card holds (the card's frame ended it) and something the card left undone: left out of this frame; doing it here would read the card's picture back)
      if (onCard && !cpuContext(fb.getContext('2d')) && (undone || (mb && !mbDone))) { this.prevPic = null; this.fxSkipped = (this.fxSkipped || 0) + 1; }
      else {
        this.picturePasses(fb, hi ? rs : 1, mb && !mbDone ? null : quant, false, fxd);
        if (mbDone) this.prevPic = null; else this.motionBlur(fb, dt);
        if (mb && !mbDone && quant) this.picturePasses(fb, 1, quant, true);
      }
      // the speeder's lens: a radial blur at the picture's edges (canvas copies, so the processor's picture and the card's alike), growing with its speed (src/flight/speedfx.js)
      if (speedPostOn() && this.walk && this.walk.on) radialBlur(fb, speedPost.blur);
      if (held === 'keep') {
        // kept, for the frames to come: a copy of it as it goes on screen
        const p = this.pic('held', fb.width, fb.height), x = p.ctx;
        x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'copy'; x.drawImage(fb, 0, 0); x.restore();
        this.heldPic = p.canvas;
        this.heldNo = (this.heldNo || 0) + 1;
      } else this.heldPic = null;
    }
    const fade = this.walk && this.walk.on ? 0 : this.director.fadeAmount(now);
    if (fade > 0) rect(this.fbx, [0, 0, 0], 0, 0, W, H, fade);
    // the frames-a-second counter (the options): averaged over the last half second, small at the top middle, in the
    // game's own pixel font: on the UI layer when there is one, else in the picture
    const nowMs = performance.now();
    this.fpsN = (this.fpsN || 0) + 1;
    if (!this.fpsT || nowMs - this.fpsT > 500) { this.fps = this.fpsT ? (this.fpsN * 1000) / (nowMs - this.fpsT) : 0; this.fpsT = nowMs; this.fpsN = 0; }
    if (UI.fpsShown() && this.fps) {
      const onUi = this.walk && this.walk.on && this.uiDrawn, g2 = onUi ? this.uix : this.fbx, gw = onUi ? UI.UW : W;
      const s = `${Math.round(this.fps)} FPS`, tw = textWidth(s), x = Math.round(gw / 2 - tw / 2);
      rect(g2, [0, 0, 0], x - 2, 1, tw + 4, 8, 0.55);
      text(g2, s, x, 2, this.fps >= 50 ? [127, 224, 160] : this.fps >= 30 ? [240, 192, 96] : [255, 106, 80]);
    }
    const ctx = this.canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    // the picture, with the film look (its colors split a little toward the edges, grain, dark corners), onto the
    // screen by the upscaling filter (src/render/film.js); under the main menu, its own look over that (scan lines, a
    // flicker, darker corners)
    const menuFx = this.walk && this.walk.on && this.pilot && this.pilot.menuShown ? { ...MENU_FX, rows: H } : null;
    // (a held picture is the same one from frame to frame: stamped, so it is sent to the card once)
    this.film(ctx, fb, this.canvas.width, this.canvas.height, now, gfx('upscale'), menuFx, frameOn, held === 'use' && fb === this.heldPic ? this.heldNo : null);
    // and the UI over it, when there is one (walking or flying: the cameras draw their own, in the picture)
    if (this.walk && this.walk.on && this.uiDrawn) { ctx.imageSmoothingEnabled = false; ctx.drawImage(this.ui, 0, 0, this.canvas.width, this.canvas.height); } // (nearest: hard texels over the picture, whatever UPSCALING does to it)
    this.uiDrawn = false;
    // how long a frame takes to draw (averaged): for AUTO's scale and the GRAPHICS screen
    // (while a picture's held, the frames it was drawn in: what a frame costs with the settings as they are)
    const took = performance.now() - nowMs0;
    this.hold.took(took);
    if (this.holding) gfxLive.ms = this.hold.drawnMs() ?? gfxLive.ms;
    else { this.msAvg = this.msAvg ? this.msAvg * 0.9 + took * 0.1 : took; gfxLive.ms = this.msAvg; }
    if (gfxLive.renderer.reason !== 'preparing') gpuFrameOk(); // (a frame drawn: the GPU guard clears after enough of them, src/render/graphics.js; not the frames drawn while the card's shaders are still being built: the freeze it guards against can be in them)
    gpuFrameTook(took, gfxLive.renderer.path === 'gpu'); // (the frame watchdog: frames that stall again and again drop the GPU for the processor, src/render/gpu/context.js)
  }
}
