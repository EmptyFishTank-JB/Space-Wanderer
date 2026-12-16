// The race, felt. Reads a RaceSession (src/flight/racesession.js: the speeder's state, the fx, the race's events) each frame and
// drives the mixer in src/ui/haptics.js: the engine and the speed's buzz, the ground's texture and the deck's seams, the boost's
// kick and rumble, the drift's grit and the mini-boost's snap, the brake, the gates, the knocks, the landings (and the silence in
// the air before them), the lights, and a faint cue for a rival passing close. The effects themselves are the table in haptics.js
// (EFFECTS); the numbers here say how the race's state maps onto them.
//
// SPEED EFFECTS (the graphics setting, src/flight/speedfx.js) scales it too: the same level, 0 LOW, 1 MEDIUM, 2 HIGH, picks
// speedScale for the continuous speed effects (buzz, texture, seams, drift) and eventScale, much narrower, for the one-offs.
//
// A rival passing: a pad's two motors can't say where a sound is, but they do sit on sides: the strong motor in the left grip, the weak
// in the right (and the triggers). So a rival passing close on the left is a faint low swell and a left trigger, on the right a faint high
// one and a right trigger. It is quiet on purpose (0.3 at most), a hint rather than a signal.
// Pure but for the mixer it is handed: no DOM.
import { SPEEDER } from './speeder.js';
import { SPEED_LEVELS, SPEED_DEFAULT } from './speedfx.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const RACE_HAPTICS = {
  speedScale: [0.55, 1, 1.25], // by the SPEED EFFECTS level: the continuous speed effects times this
  eventScale: [0.8, 1, 1.1], // and the one-offs
  engine: { thr: 0.5, speed: 0.55 }, // the engine's x: this much of the throttle plus this much of the speed (share of the top)
  seam: { spacing: 20, minSpeed: 25 }, // meters between a deck's panel joints (the track's own step), and the speed under which it is too slow to feel
  landing: { from: 4, span: 34 }, // a landing under this (m/s into the ground) is nothing; its thump reaches full over this much more
  knock: { span: 60 }, // a knock's impact over this is a full one; at the craft's crashSpeed or over it, a crash
  rival: { reach: 11, dz: 4, closing: 4, scale: 0.8 }, // m abeam it counts within, m of height, m/s apart, the cue's strength
  drift: { slip: 0.45 }, // the slip (rad) at which the grit is full
};

/**
 * The race's side of the haptics. h: the mixer (createHaptics, or anything with layer, fire and stopAll).
 * step(rs, dt, events, input) once a frame after rs.step; stop() when the race is paused, left or over.
 */
export function createRaceHaptics(h, T = RACE_HAPTICS) {
  const st = { init: false, landT: null, wasBoost: false, minied: 0, seam: 0, slapT: null, abeam: new Map() };
  const reset = () => { st.slapT = null; st.init = false; st.landT = null; st.wasBoost = false; st.minied = 0; st.seam = 0; st.abeam.clear(); };
  return {
    state: st,
    stop() { h.stopAll(); reset(); },
    step(rs, dt, events = [], input = {}) {
      if (!rs || !rs.speeder) return;
      const s = rs.speeder, race = rs.race, fx = rs.out || {};
      const lv = SPEED_LEVELS.includes(rs.level) ? rs.level : SPEED_DEFAULT, K = T.speedScale[lv], E = T.eventScale[lv];
      const P = s.P || SPEEDER, u = clamp(s.speed / P.top, 0, 1.4);
      const over = race.phase === 'done', down = s.crash > 0, air = !!s.air;
      const grounded = !over && !down && !air; // (in the air, or crashed, or done: the ground's layers go quiet: the contrast is the point)
      const f = (x) => (grounded ? x : 0);
      // the layers
      const thr = clamp(s.thr || 0, 0, 1);
      h.layer('racerEngine', over || down ? 0 : f(clamp(T.engine.thr * thr + T.engine.speed * Math.min(u, 1.1), 0, 1) * (0.75 + 0.25 * K)));
      h.layer('speedBuzz', f(clamp(u * K, 0, 1)));
      h.layer('rough', f(clamp((s.rough || 0) * 0.6, 0, 1) * clamp(u * 1.4, 0, 1) * K));
      h.layer('boostRumble', !down && !air ? clamp((fx.boostK || 0) * (0.75 + 0.25 * K), 0, 1) : 0);
      h.layer('overcharge', !down && !over ? clamp(((s.ov || 0) > 0 ? 0.55 : 0) + 0.45 * (fx.overK || 0), 0, 1) * (0.7 + 0.3 * K) : 0); // (a tube's overcharge)
      h.layer('drift', f(s.drifting ? (0.55 + 0.45 * clamp(Math.abs(s.slip || 0) / T.drift.slip, 0, 1)) * clamp(u * 1.5, 0, 1) * K : 0));
      h.layer('brake', f((input.brake || 0) > 0.05 ? clamp(input.brake, 0, 1) * clamp(u * 2, 0, 1) : 0));
      // the deck's joints: one click for each panel's length of travel, so they come faster as it does
      if (rs.track && rs.track.built && s.onDeck && grounded && s.speed > T.seam.minSpeed) {
        st.seam += s.speed * dt;
        if (st.seam >= T.seam.spacing) { st.seam %= T.seam.spacing; h.fire('seam', (0.4 + 0.6 * Math.min(u, 1)) * K); }
      } else st.seam = Math.min(st.seam, T.seam.spacing * 0.5);
      // the sea's own rhythm (a water race): a slap as each swell turns under the hull, harder the faster and the steeper, none in the air
      if (rs.track && rs.track.water && s.slapT != null && s.slapT !== st.slapT) { st.slapT = s.slapT; if (grounded) h.fire('waveSlap', clamp(0.25 + 0.75 * (s.slapK || 0.5) * Math.min(u, 1), 0.15, 1.1) * K); }
      // the one-offs: the race's events
      let hardKnock = false;
      for (const e of events) {
        if (e.type === 'count') h.fire('countTick', (0.5 + 0.13 * (4 - clamp(e.n, 1, 4))) * E);
        else if (e.type === 'go') h.fire('go', E);
        else if (e.type === 'gate') h.fire('gateTick', (0.55 + 0.45 * clamp(e.speed / 150, 0, 1)) * E);
        else if (e.type === 'lap') h.fire('lap', E);
        else if (e.type === 'finish') h.fire('finish', E);
        else if (e.type === 'missed') h.fire('missed', E);
        else if (e.type === 'fell') h.fire('fell', E);
        else if (e.type === 'power') h.fire('powerUp', E);
        else if (e.type === 'respawn') h.fire('respawn', E);
        else if (e.type === 'knock') {
          if (s.crash > 0 || e.impact >= P.crashSpeed) { h.fire('crash', E); hardKnock = true; } else h.fire('knock', clamp(e.impact / T.knock.span, 0.25, 1.2) * E);
        } else if (e.type === 'bump') h.fire('bump', clamp(e.impact / 18, 0.3, 1) * E);
        else if (e.type === 'pass') h.fire('pylonPass', clamp(e.speed / 160, 0.25, 1) * clamp(1 - e.dist / 60, 0.3, 1) * E);
      }
      // a landing: a thump by how hard it came down (a crash of a landing is the knock's, above); what was already there when the race began is not felt
      const lt = s.landing ? s.landing.t : null;
      if (!st.init) { st.init = true; st.landT = lt; st.minied = s.minied || 0; }
      else if (lt !== st.landT) {
        st.landT = lt;
        const vn = Math.abs((s.landing && s.landing.vn) || 0); // (a tube craft put back on the line clears its landing: null is no landing, not a crash)
        if (!hardKnock && vn > T.landing.from) h.fire('landing', clamp((vn - T.landing.from) / T.landing.span, 0.15, 1.2) * E);
      }
      // the boost lighting, and a drift's mini-boost
      if (s.boosting && !st.wasBoost && !down) h.fire('boostKick', E);
      st.wasBoost = !!s.boosting;
      if ((s.minied || 0) > st.minied) h.fire('miniBoost', E);
      st.minied = s.minied || 0;
      // a rival abeam
      const cf = Math.cos(s.psi), sf = Math.sin(s.psi), R = T.rival;
      for (const r of race.racers) {
        if (r.player) continue;
        const c = r.c, dx = c.x - s.x, dy = c.y - s.y, along = dx * cf + dy * sf, lat = dx * sf - dy * cf, was = st.abeam.get(r.id);
        st.abeam.set(r.id, along);
        if (was == null || Math.sign(was) === Math.sign(along) || Math.abs(lat) > R.reach || Math.abs((c.z || 0) - (s.z || 0)) > R.dz) continue;
        if (Math.hypot((c.vx || 0) - s.vx, (c.vy || 0) - s.vy) < R.closing) continue;
        h.fire(lat > 0 ? 'rivalPassR' : 'rivalPassL', clamp(1 - Math.abs(lat) / R.reach, 0.3, 1) * R.scale * E);
      }
    },
  };
}
