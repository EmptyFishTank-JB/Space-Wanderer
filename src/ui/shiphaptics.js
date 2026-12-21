// The rest of the game, felt: what the pilot (src/ui/pilot.js) is doing each frame, as layers in the mixer (src/ui/haptics.js): the ship's
// engine and thrust, the boost, gravity drive and its charge, hyperspace, a beam laser, the glide, a corona's heat, the hull's shake, an
// interdiction's pull; the pulse and burst lasers' rounds; the rover over rough ground. The one-offs (hits, explosions, the clamps, the gear,
// the kinetic guns' rounds, footsteps, the on-foot guns and damage) come through the game's sounds (haptics.cueSound, SOUND_FX), which the
// pilot hands on; the race is src/flight/racehaptics.js. Pure but for the mixer it is handed.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const SHIP_HAPTICS = {
  inside: 0.3, // walking about inside the ship: the engine felt through the deck, this much
  superBase: 0.3, superPerLog: 0.1, // gravity drive's x: this plus this for each power of ten of km/s
  pulseEvery: 0.11, burstEvery: 0.16, // the lasers' rounds, s apart (the same as the sound's)
  rover: { turn: 0.5, speed: 25 }, // the rover's bumps: the up vector's rate of change (rad/s) that is full, and the speed (m/s) that is
};

/**
 * h: the mixer. frame(su, extra, dt) each frame the game is up, su the state the sound is given (mode, throttle, boost, sc, scoop, glide,
 * charge, firing, laser, speeder), extra: { flying ('ship', 'skiff', 'rover', 'suit', 'speeder' or null), shake (0..1), tug (0..1: an interdiction's
 * pull), rover: { speed (m/s), up (its up vector) } }. Layers need setting every frame (the mixer lets go of one not set for a moment).
 */
export function createShipHaptics(h, T = SHIP_HAPTICS) {
  const st = { gunT: 0, up: null };
  return {
    state: st,
    stop() { h.stopAll(); st.gunT = 0; st.up = null; },
    frame(su, extra = {}, dt = 0.016) {
      if (!su || su.active === false) return;
      const fl = extra.flying || null;
      if (fl === 'speeder') { // (the race's own, racehaptics.js)
        st.gunT = 0;
        return;
      }
      const k = su.inside ? T.inside : 1, normal = su.mode === 'normal' || su.mode === 'charging', sup = su.mode === 'gravity';
      const flightCraft = fl === 'ship' || fl === 'skiff' || !fl;
      if (flightCraft) {
        h.layer('engine', normal ? clamp(Math.abs(su.throttle || 0), 0, 1) * k : 0);
        h.layer('boostRumble', su.boost ? 0.7 * k : 0);
        h.layer('gravityDrive', sup ? clamp(T.superBase + T.superPerLog * Math.log10(Math.max(1, su.sc || 1)), 0, 1) * k : 0);
        h.layer('hyper', su.mode === 'hyper' ? 1 * k : 0);
        h.layer('charge', clamp(su.charge || 0, 0, 1) * (su.charge > 0 ? 1 : 0));
        h.layer('glide', su.mode === 'glide' ? clamp(su.glide || 0, 0, 1) * k : 0);
        h.layer('scoop', clamp((su.scoop || 0) * 1.5, 0, 1));
        h.layer('beam', su.firing && su.laser === 'beam' ? 1 : 0);
      }
      h.layer('shake', clamp(extra.shake || 0, 0, 1));
      h.layer('tug', clamp(extra.tug || 0, 0, 1));
      // the pulse and burst lasers' rounds, at the guns' own beat
      if (flightCraft && su.firing && su.laser !== 'beam') {
        st.gunT -= dt;
        if (st.gunT <= 0) { st.gunT = su.laser === 'burst' ? T.burstEvery : T.pulseEvery; h.fire(su.laser === 'burst' ? 'burst' : 'zap'); }
      } else st.gunT = 0;
      // the rover: its motor, and the bumps (how fast the ground tilts it, at the speed it goes)
      if (fl === 'rover' && extra.rover) {
        const r = extra.rover, speed = Math.abs(r.speed || 0), up = r.up;
        let rate = 0;
        if (up && st.up && dt > 0) { const d = clamp(up[0] * st.up[0] + up[1] * st.up[1] + up[2] * st.up[2], -1, 1); rate = Math.acos(d) / dt; }
        st.up = up ? [up[0], up[1], up[2]] : null;
        h.layer('roverEngine', clamp(speed / T.rover.speed, 0, 1));
        h.layer('roverTerrain', clamp(rate / T.rover.turn, 0, 1) * clamp(speed / 4, 0, 1));
        // the rocks (src/flight/rockdrive.js): a wheel climbing one (jolt, 0..1) and a boulder knocked into (hit, 0..1), each once, as the pilot takes them
        if (r.jolt > 0.01) h.fire('rockBump', clamp(r.jolt, 0, 1));
        if (r.hit > 0.01) h.fire('knock', clamp(r.hit, 0.2, 1));
      } else st.up = null;
    },
  };
}
