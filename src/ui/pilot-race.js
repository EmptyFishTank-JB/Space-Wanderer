// The speeder's side of the pilot (split out of src/ui/pilot.js): a race entered at a settlement's board (or a time trial, or
// the developer page's ?speeder=), the speeder and the field on the grid, flown by the controller or the keys, the picture
// drawn with the lens effects, the racing HUD over it, the sounds, the pause, the result, and back to the ship at the venue.
// Made by raceOps(env) with what it needs from the pilot (the session, the profile, the toast and comms, the controls' readers,
// the one place the world is drawn, the sound).
import { RaceSession, airOf } from '../flight/racesession.js';
import { TubeSession } from '../flight/tubesession.js';
import { DiveSession } from '../flight/divesession.js';
import { craftId, craftLabel, DEFAULT_CRAFT } from '../vehicles/model.js';
import { trackFromSpec } from '../flight/racetrack.js';
import { enterRace, finishRace, abandonRace, refundStale } from '../flight/racemission.js';
import { fmtTime, rivalInput, clampLaps } from '../flight/race.js';
import { speedPost, clearSpeedPost } from '../render/speedpost.js';
import { drawSpeederHud } from '../flight/speederhud.js';
import { stickLook } from '../flight/racelook.js';
import { createRaceHaptics } from '../flight/racehaptics.js';
import { haptics } from './haptics.js';
import { UW, UH } from '../render/ui.js';
import { rect, text, textWidth } from '../render/gfx.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function raceOps(env) {
  const { say, comm, save, now, sound } = env;
  const rh = createRaceHaptics(haptics); // (the rumble: src/flight/racehaptics.js)
  let rs = null, mission = null, paused = false, prev = null, spec = null, endAt = 0, frameMs = [], lastPass = 0, kickSeen = false, settled = false;

  /** The controls' reading this frame: { steer, throttle, brake, boost, drift } from the stick and triggers, or the keys. */
  function input() {
    const A = (id) => (env.panelUp() ? 0 : env.caxis(id)), H = (id) => !env.panelUp() && env.cheld(id), K = (id) => env.keysOf(id).some((n) => n && env.keys.has(n));
    const steer = clamp(A('speeder.steer') + ((K('speeder.kRight') ? 1 : 0) - (K('speeder.kLeft') ? 1 : 0)) + (env.touch.roll || 0), -1, 1);
    const drift = H('speeder.drift') || K('speeder.drift');
    let throttle = Math.max(0, A('speeder.throttle'), K('speeder.kThrottle') ? 1 : 0, env.touch.thr > 0.1 ? env.touch.thr : 0), brake = Math.max(0, A('speeder.brake'), K('speeder.kBrake') ? 1 : 0, env.touch.thr < -0.1 ? -env.touch.thr : 0);
    if (drift && Math.abs(steer) < 0.2) brake = Math.max(brake, 0.7); // (B held straight: the air brake)
    if (brake > 0.05) throttle = Math.min(throttle, 1 - brake * 0.5);
    const out = { steer: Math.abs(steer) < 0.06 ? 0 : steer, throttle: clamp(throttle, 0, 1), brake: clamp(brake, 0, 1), boost: H('speeder.boost') || K('speeder.boost'), drift };
    if (rs && rs.isDive) {
      // (the submersible: the left stick's Y (or Q and E) the dive planes; the bumpers (F, G) the ballast a setting heavier or lighter, the lighter one held the emergency blow)
      const pitch = clamp(A('speeder.pitch') + (K('speeder.kPitchUp') ? 1 : 0) - (K('speeder.kPitchDown') ? 1 : 0), -1, 1);
      const downHeld = H('speeder.ballastDown') || K('speeder.ballastDown');
      blowHeld = downHeld ? blowHeld + curDt : 0;
      Object.assign(out, { pitch: Math.abs(pitch) < 0.08 ? 0 : pitch, ballastUp: !env.panelUp() && (env.ctap('speeder.ballastUp') || keyTap('speeder.ballastUp')), ballastDown: !env.panelUp() && (env.ctap('speeder.ballastDown') || keyTap('speeder.ballastDown')), emergency: blowHeld > 0.8 });
    }
    return out;
  }
  /** A key's press this frame (held now, not last frame): for the dive's ballast steps. */
  let blowHeld = 0, curDt = 1 / 60;
  const keyWas = {};
  function keyTap(id) { const now = env.keysOf(id).some((n) => n && env.keys.has(n)), was = !!keyWas[id]; keyWas[id] = now; return now && !was; }

  /**
   * The look-around this frame: { x, y, behind } for RaceSession.step. The right stick (through the chase camera's inverts and a dead zone), or the
   * right mouse button held and moved (env.mouseLook: a position that builds up while it is held), whichever is pushed further; R3 or its key held: behind.
   */
  function lookInput() {
    const A = (id) => (env.panelUp() ? 0 : env.caxis(id)), H = (id) => !env.panelUp() && env.cheld(id), K = (id) => env.keysOf(id).some((n) => n && env.keys.has(n));
    const inv = env.invertChase ? env.invertChase() : { x: false, y: false }, m = env.mouseLook || { held: false, x: 0, y: 0 };
    const pad = stickLook(A('speeder.lookX'), A('speeder.lookY'), { invertX: inv.x }); // (the pad's Y already has the chase invert: the axis's own)
    const ms = m.held ? stickLook(m.x, m.y, { invertX: inv.x, invertY: inv.y }) : { x: 0, y: 0 };
    const st = Math.hypot(ms.x, ms.y) > Math.hypot(pad.x, pad.y) ? ms : pad;
    return { x: st.x, y: st.y, behind: H('speeder.lookBack') || K('speeder.lookBack') };
  }

  /**
   * Start a race. m: a mission off a board ({ kind: 'race', track: spec, fee, practice, ... }) or { track: spec, practice: true } from the
   * developer page. Returns a reason it can't, or null.
   */
  function start(m, opts = {}) {
    const session = env.session();
    if (!session) return 'No flight to race in';
    if (rs) return 'You are racing already';
    const sc = session.scene;
    if (m.track && m.track.kind === 'dive') return startDive(m, opts, session); // (the submersible racer at a dive site: src/flight/divesession.js)
    const track = trackFromSpec(sc, m.track);
    if (!track) return 'No course could be laid here';
    const body = sc.byId[track.bodyId];
    if (!opts.dev) {
      const r = enterRace(env.profile, m);
      if (!r.ok) return r.why;
      mission = r.mission;
    } else mission = null;
    spec = m;
    const level = env.gfx('speedFx');
    // the craft: the one asked for (the developer's ?craft=), else the one chosen at the board (profile.raceCraft), else the racer
    const craft = opts.craft ? craftId(opts.craft) : craftId((env.profile && env.profile.raceCraft) || DEFAULT_CRAFT);
    const common = { scene: sc, body, track, name: 'You', practice: !!m.practice, seed: opts.seed ?? m.id ?? 0, level: level ?? 1, camLag: env.gfx('camLag'), motionBlur: env.gfx('motionBlur'), raceMap: env.raceMap(), auto: !!opts.auto, view: opts.view ?? (env.raceView ? env.raceView() : undefined), craft, profile: env.profile, mission, fee: m.fee || 0 };
    // (a tube track, a time trial alone in it or a race with rivals: src/flight/tubesession.js; any other: the race)
    const difficulty = opts.difficulty || (env.raceDifficulty ? env.raceDifficulty() : 'normal');
    const laps = track.kind === 'circuit' && opts.laps ? clampLaps(opts.laps) : undefined; // (the player's choice on the racing hub; else the track's own)
    rs = track.tube ? new TubeSession({ ...common, laps, rivals: m.rivals, venue: m.venue, difficulty }) : new RaceSession({ ...common, laps, rivals: m.rivals, venue: m.venue, difficulty });
    session.speeder = rs.view().craft;
    session.views.speeder = 'chase';
    prev = env.flying();
    paused = false; endAt = 0; frameMs = []; kickSeen = false; settled = false; rh.stop();
    env.setFlying('speeder'); env.closePanel();
    session.look = null;
    comm(m.issuer ? m.issuer.name : 'Garage', track.tube ? (rs.race.practice ? `A speeder (the ${craftLabel(craft).toLowerCase()}) on the line at the mouth of the tube: the walls and the ceiling are the floor. Lights in four seconds.` : `${m.paid ? `Entry paid: ${m.paid.toLocaleString('en-US')} CR. ` : ''}A hired speeder (the ${craftLabel(craft).toLowerCase()}) on the grid at the mouth of the tube, ${rs.race.racers.length - 1} others beside and behind you: the walls and the ceiling are the floor, and the pack uses all of them. Lights in four seconds.`) : m.practice ? `A speeder (the ${craftLabel(craft).toLowerCase()}) for you on the grid: the track is yours.` : `${m.paid ? `Entry paid: ${m.paid.toLocaleString('en-US')} CR. ` : ''}A hired speeder (the ${craftLabel(craft).toLowerCase()}) is on the grid for you. ${rs.race.racers.length - 1} others. Lights in four seconds.`);
    say(`${track.name}: ${track.kind === 'circuit' ? `${rs.race.laps} laps, ${(track.length / 1000).toFixed(1)} km` : `${(track.length / 1000).toFixed(1)} km`}`, 4);
    return null;
  }
  /** A dive: the submersible racer afloat at the site, the speeder's buttons and view, the dive HUD (src/flight/divesession.js, src/flight/divehud.js). */
  function startDive(m, opts, session) {
    const sc = session.scene, body = sc.byId[m.track.bodyId];
    if (!body) return 'No such world here';
    mission = null; spec = m;
    rs = new DiveSession({ scene: sc, body, site: m.track.site, craft: opts.craft || undefined, view: opts.view, level: env.gfx('speedFx') ?? 1, camLag: env.gfx('camLag'), seed: opts.seed ?? 'dive' });
    session.speeder = rs.view().craft;
    session.views.speeder = 'chase';
    prev = env.flying();
    paused = false; endAt = 0; frameMs = []; kickSeen = false; settled = false; rh.stop();
    env.setFlying('speeder'); env.closePanel();
    session.look = null;
    comm(m.issuer ? m.issuer.name : 'Dive Control', `The submersible racer is afloat at ${m.track.name || 'the dive site'}, tanks blown. Nose down and drive under, or flood the ballast. Marks on the floor ahead: ${rs.marks.map((k) => k.name.toLowerCase()).join(', ')}.`);
    say(`${m.track.name || 'Dive site'}: seabed ${Math.round(-rs.sub.floor)} m`, 4);
    return null;
  }
  const active = () => !!rs;

  /** Back to the ship: the race over, the lens back to nothing, the helm. */
  function end(why = null) {
    const session = env.session();
    rs = null; mission = null; spec = null; paused = false; rh.stop();
    clearSpeedPost();
    if (session) session.speeder = null;
    env.leave(prev);
    if (why) say(why, 4);
  }
  /** Pulled out: the entry's gone. */
  function abandon() {
    if (!rs) return;
    const m = mission, finished = rs.race.player.finished != null;
    if (!finished) { const f = abandonRace(env.profile, m); if (f.forfeit) comm('Marshal', `You pulled out. The ${f.forfeit.toLocaleString('en-US')} CR entry is kept.`); }
    save();
    end(finished ? null : 'You left the race');
  }

  /** The race's result, once: paid, the best time kept, said. */
  function finished() {
    settled = true;
    const race = rs.race, res = finishRace(env.profile, mission, race);
    const m = mission; mission = null; // (off the books: paid at once)
    if (res.prize > 0) { const cut = env.earn(res.prize); comm('Marshal', `${res.place === 1 ? 'Winner' : res.place === 2 ? 'Second' : 'Third'}: ${res.prize.toLocaleString('en-US')} CR${cut ? ` (${cut} to the crew)` : ''}. ${res.record ? 'And a new best time.' : ''}`); sound.play('gate'); }
    else if (res.dnf) comm('Marshal', 'The field is home: you are given a time out.');
    else if (m && !m.practice) comm('Marshal', `${res.place}th: no purse this time. ${res.record ? 'A new best time, though.' : ''}`);
    else comm('Marshal', `${fmtTime(race.player.finished)}${res.record ? ': a new best time' : ''}.`);
    rs.recordNew = res.record;
    save();
  }

  /** The race camera the player picked, kept in the saved controls for the next race and the next launch. */
  const keepView = (v) => { if (env.setRaceView) env.setRaceView(v); return v; };
  // ───────── a step ─────────
  function step(dt) {
    if (!rs) return;
    const race = rs.race;
    if (paused) return;
    // buttons: the camera, back to the last gate, pause
    if (env.ctap('speeder.map')) { if (rs.isDive) say(`Next mark: ${rs.nextMark()}`, 1.2); else { const g = env.stepRaceMap(); rs.mapSetting = g; say(`Race map: ${String(g).toUpperCase()}`, 1.2); } }
    if (env.ctap('speeder.camera')) say(`Camera: ${keepView(rs.cycleView())}`, 1.2);
    if (env.ctap('speeder.respawn') && race.phase === 'run') { if (rs.respawnPlayer) rs.respawnPlayer(); else env.respawn(race, race.player); }
    if (env.ctap('speeder.pause') || env.ctap('speeder.leave')) { paused = true; rh.stop(); return; }
    if (race.phase === 'done' && (env.ctap('speeder.boost') || env.ctap('menu.choose'))) return abandon();
    rs.level = env.gfx('speedFx') ?? 1; rs.mapSetting = env.raceMap(); rs.camLag = env.gfx('camLag'); rs.motionBlur = env.gfx('motionBlur');
    curDt = dt;
    let inp = input();
    if (rs.auto && !rs.isTube) { const ai = rivalInput(race, race.player, dt); inp = { ...ai, boost: ai.boost || inp.boost }; } // (the developer's driver: the keys still boost, to show it)
    const ev = rs.step(dt, inp, lookInput());
    rh.step(rs, dt, ev, inp);
    for (const e of ev) {
      if (e.type === 'count') sound.play('count');
      else if (e.type === 'go') { sound.play('go'); }
      else if (e.type === 'gate') { sound.play('gate', { k: clamp(e.speed / 150, 0.3, 1) }); if (rs.isTube) sound.play('ringpass', { k: clamp(e.speed / 150, 0.3, 1) }); }
      else if (e.type === 'lap') say(`Lap ${e.lap}: ${fmtTime(e.time)}`, 2.5);
      else if (e.type === 'knock') sound.play(e.impact > 30 ? 'crash' : 'scrape', { k: clamp(e.impact / 60, 0.3, 1) });
      else if (e.type === 'bump') sound.play('scrape', { k: 0.5 });
      else if (e.type === 'respawn') say('Back on the line', 1.6);
      else if (e.type === 'power') sound.play(rs.isTube ? 'chime' : 'kick');
      else if (e.type === 'pass' && now() - lastPass > 0.05) { lastPass = now(); sound.play('whoosh', { k: clamp(e.speed / 160, 0.25, 1) * clamp(1 - e.dist / 60, 0.3, 1), pan: e.side * 0.8 }); }
      else if (e.type === 'finish' || (e.type === 'done' && !settled)) finished();
      else if (e.type === 'splash' || e.type === 'breach') sound.play('whoosh', { k: clamp(Math.abs(e.vz) / 8, 0.3, 1) }); // (the dive's: src/flight/subdive.js)
      else if (e.type === 'warn' || e.type === 'crushed') sound.play(e.type === 'crushed' ? 'crash' : 'count');
      else if (e.type === 'ballast') sound.play('ui');
      else if (e.type === 'hull') { sound.play(e.name, { k: e.k * 0.8, pitch: e.pitch }); if (e.name === 'hullGroan') haptics.fire('hullGroan', e.rumble); } // (the hull's voice under the water's pressure: src/audio/hull-voice.js)
    }
    // the boost's kick, once as it lights
    const boosting = rs.speeder.boosting;
    if (boosting && !kickSeen) sound.play('kick');
    kickSeen = boosting;
    // the lens, for the picture path (src/render/speedpost.js)
    const o = rs.out;
    speedPost.blur = o.blur; speedPost.caK = o.caK; speedPost.vig = o.vig; speedPost.flash = o.flash;
    // the world's time goes on (the session's clock is the pilot's own step); the ship waits where it is
    if (race.phase === 'done' && !endAt) endAt = now();
  }

  /** A key: the camera, back to the gate, pause, and on the result and the pause the way out. */
  function key(k) {
    if (!rs) return;
    const race = rs.race;
    if (paused) {
      if (k === 'Enter' || k === 'p' || k === 'Escape') { paused = false; sound.play('ui'); }
      else if (k === 'q' || k === 'Backspace') abandon();
      return;
    }
    if (race.phase === 'done') { if (k === 'Enter' || k === ' ' || k === 'Escape') abandon(); return; }
    if (k === 'v') say(`Camera: ${keepView(rs.cycleView())}`, 1.2);
    else if (k === 'n') { if (rs.isDive) say(`Next mark: ${rs.nextMark()}`, 1.2); else { const g = env.stepRaceMap(); rs.mapSetting = g; say(`Race map: ${String(g).toUpperCase()}`, 1.2); } }
    else if (k === 'r' && race.phase === 'run') { if (rs.respawnPlayer) rs.respawnPlayer(); else env.respawn(race, race.player); }
    else if (k === 'p' || k === 'Escape' || k === 'Backspace') { paused = true; rh.stop(); sound.play('ui'); }
  }

  /** The frame: the world from the speeder's camera, the lens, the HUD over it, the pause. */
  function frame(ctx, ui) {
    if (!rs) return;
    const t0 = performance.now();
    rs.gpuTrack = !!(env.gpuTrack && env.gpuTrack()); // (the track handed to the card or drawn here: src/flight/gpu-track.js)
    const v = rs.view();
    const session = env.session();
    session.cam = v.cam; session.camTrue = v.cam;
    env.drawWorld(ctx, v);
    const dtMs = performance.now() - t0;
    frameMs.push(dtMs); if (frameMs.length > 240) frameMs.shift();
    if (rs.viewName !== 'show') env.drawHud(ui, { craft: v.craft, race: { ...v.hud, now: rs.t, record: !!rs.recordNew } }); // (the model's picture has none)
    if (paused) {
      rect(ui, [4, 6, 8], 0, 0, UW, UH, 0.55);
      const lines = ['PAUSED', '', 'ENTER: CARRY ON', 'Q: LEAVE THE RACE (THE ENTRY IS KEPT)'];
      lines.forEach((s, i) => text(ui, s, Math.round(UW / 2 - textWidth(s) / 2), Math.round(UH / 2 - 14 + i * 9), i === 0 ? [255, 150, 50] : [235, 245, 250]));
    }
  }

  /** What the sound wants of the engines and the wind. */
  function audio() {
    if (!rs || !rs.out) return null;
    const o = rs.out, c = rs.speeder;
    const a = { throttle: c.thr, boost: o.boostK, pitch: o.engine, speed: o.speed, wind: o.wind, air: airOf(rs.body) };
    if (rs.isTube) a.tube = { section: c.section, speed: o.speed, wall: c.wall, over: c.ov > 0 ? clamp(c.ov / (c.ovTotal || 1), 0.2, 1) : 0 }; // (the tube's roar, grind and overcharge whine: flightsound.js)
    return a;
  }
  /** Frame times in ms for the developer page: average, worst, and the count. */
  const perfReset = () => { frameMs = []; };
  const perf = () => { const a = frameMs.slice(), n = a.length; return { n, avg: n ? a.reduce((s, x) => s + x, 0) / n : 0, max: n ? Math.max(...a) : 0, p95: n ? a.slice().sort((x, y) => x - y)[Math.floor(n * 0.95)] : 0 }; };
  /** An entry that was left on the books by a game that closed mid-race: given back. */
  function cleanStale() { if (rs) return; const back = refundStale(env.profile); if (back > 0) { comm('Marshal', `Your race was called off. The ${back.toLocaleString('en-US')} CR entry is back with you.`); save(); } }

  return { start, active, step, key, frame, audio, perf, perfReset, end, abandon, cleanStale, drawSpeederHud, get race() { return rs; }, get paused() { return paused; } };
}
