// Everything the AUDIO TEST page (dev/audio.html) can play, as data: every music track and every
// sound in the game, in groups, each with a line on where it is used or how. No Web Audio and no
// DOM here (src/dev/audiotest.js plays it), so tests can check it lists every sound the audio code has.
//
// An entry: { id, group, title, use, how: {...}, dur? }
//   `use`  where the game plays it, or "not in the game yet: meant for ..."
//   `how`  what the page does to play it: { type: 'mood' | 'score' | 'sirens' | 'wav' | 'speaker' | 'fa' | 'thunder' |
//          'ping' | 'sfx' | 'bed' | 'flight', ... } (see audiotest.js)
//   `dur`  about how long a one-shot lasts (s), so its button can pop back up
// Music is one group (one track at a time); each group of sounds also plays one thing at a time.

import { IMPROVED } from '../audio/improved/index.js';

export const GROUPS = [
  { id: 'music', kind: 'music', title: 'Music', note: 'The game\'s own score (three moods), Codex\'s ten scores (none wired in yet) and Cosmic Sirens, rebuilt from a recording. One at a time. Every track plays at the same loudness through src/audio/levels.js (a gain each, a little reinforcement of the bass for small speakers, a limiter). Four have an entry labeled "(improved)" under the original: hear it, then choose; the originals stay the default. In the game the mood follows what is going on: flying and walking about use "explore", a hostile ship or a site\'s alarm "combat", being docked or landed at a port "station"; on a job inside a site it is silent until the alarm goes.' },
  { id: 'guns', kind: 'sound', title: 'Guns and hits', note: 'Ship weapons, as flightsound.js plays them (FlightAudio.play).' },
  { id: 'blasts', kind: 'sound', title: 'Explosions and thunder', note: 'The big bangs, and the weather over a giant\'s clouds.' },
  { id: 'drive', kind: 'sound', title: 'Drive, docking and scooping', note: 'Changes of the ship\'s mode, and what the ship does with the world.' },
  { id: 'comms', kind: 'sound', title: 'Comms, alarms and menus', note: 'Beeps, clicks and warnings.' },
  { id: 'walk', kind: 'sound', title: 'On foot', note: 'The walk and the jobs inside sites (src/ui/infiltrate.js, src/ui/pilot.js).' },
  { id: 'creatures', kind: 'sound', title: 'Creatures', note: 'Mavis 1102\'s fauna, the same as dev/fauna-calls.html.' },
  { id: 'flight', kind: 'sound', title: 'Flight layers (continuous)', note: 'What the ship sounds like while flying, held steady: FlightAudio.update with a fixed state. They go on until stopped.' },
  { id: 'bed', kind: 'sound', title: 'The ship\'s bed (continuous layers)', note: 'The ambience of the ship, one layer at a time, at roughly the level it has in its loudest room (src/audio/engine.js, by the acoustic model in mix.js). Aboard, each is muffled by the walls between you and it.' },
  { id: 'foley', kind: 'sound', title: 'Ship sounds and foley (one-shots)', note: 'src/audio/synth.js\'s recipes, played dry (the engine adds the room\'s reverb and muffling). The traveler\'s own sounds belong to the observation window; the game has no traveler aboard and leaves them out.' },
];

const fa = (name, extra = {}) => ({ type: 'fa', name, ...extra });
const sfx = (name, opts = {}) => ({ type: 'sfx', name, opts });
const bed = (layer, extra = {}) => ({ type: 'bed', layer, ...extra });
const flight = (state, extra = {}) => ({ type: 'flight', state, ...extra });
const score = (key, extra = {}) => ({ type: 'score', key, ...extra });

export const ENTRIES = [
  // ───────────── music: the game's own score ─────────────
  { id: 'mood-explore', group: 'music', title: 'The game\'s score: explore', use: 'In the game: flying anywhere, and on foot aboard or on a concourse, unless docked. Lydian pads, a sparse high arpeggio, a low pulse now and then, 62 BPM. flightsound.js (class Score).', how: { type: 'mood', mood: 'explore' } },
  { id: 'mood-combat', group: 'music', title: 'The game\'s score: combat', use: 'In the game: a hostile ship is after you, and on a job inside a site while its alarm is up or a guard is alerted. Phrygian riff, snare and hats, 132 BPM.', how: { type: 'mood', mood: 'combat' } },
  { id: 'mood-station', group: 'music', title: 'The game\'s score: station', use: 'In the game: docked or landed at a port. Warm major-pentatonic chords and a gentle tune, 84 BPM.', how: { type: 'mood', mood: 'station' } },
  { id: 'speaker-recording', group: 'music', title: 'The speaker: a recording (track 3)', use: 'Observation-window mode only (not in the game, which has no traveler aboard): the traveler puts on a recording and the in-room speaker plays a quiet generative piece, seeded by the track number. music.js.', how: { type: 'speaker', track: 3 } },
  { id: 'speaker-practice', group: 'music', title: 'The speaker: practicing an instrument', use: 'Observation-window mode only: the traveler practices a short phrase on an instrument, with slips that fade as the skill grows (here, a beginner). music.js.', how: { type: 'speaker', practice: 0.2 } },

  // ───────────── music: Codex's scores ─────────────
  { id: 'score-cosmic', group: 'music', title: 'Unbounded', use: 'In the game (src/audio/music-director.js): ordinary open-space exploring, in a rotation with Far Horizon and Cosmic Sirens, about 4 minutes each. (The improved Unbounded is not used.) Slow open fifths, long overlapping swells, sparse high harmonics, no beat. cosmic-score.js.', how: score('cosmic') },
  { id: 'score-planet', group: 'music', title: 'Nightward', use: 'In the game: on the surface of a planet, on foot or in the rover. A gentle rolling pulse, suspended chords, distant high notes. planet-score.js.', how: score('planet') },
  { id: 'score-horizon', group: 'music', title: 'Far Horizon', use: 'In the game: ordinary open-space exploring, in a rotation with Unbounded and Cosmic Sirens, about 4 minutes each. Steady 42 Hz and 38 Hz sines beating slowly under drifting harmonies. horizon-score.js.', how: score('horizon') },
  { id: 'score-mining', group: 'music', title: 'Ore Run', use: 'Not in the game yet: meant for active asteroid mining (while the mining laser is working, held a few seconds after). A busy industrial groove with pirate tension, 104 BPM. mining-score.js.', how: score('mining') },
  { id: 'score-mining-heavy', group: 'music', title: 'Ore Run: Heavy Shift', use: 'Not in the game yet: an alternate Ore Run for the same moments (choose one): firmer kick and backbeat, syncopation, a chorus lift. mining-score-heavy.js.', how: score('mining-heavy') },
  { id: 'score-mining-rings', group: 'music', title: 'Ring Harvest', use: 'In the game: mining (the mining laser working, held 8 s after) inside a ring or an asteroid belt, in place of Ore Run. Slower (92 BPM), spacious, resonant ore strikes and open fifths. mining-rings-score.js.', how: score('mining-rings') },
  { id: 'score-giant', group: 'music', title: 'Crush Depth', use: 'Not in the game yet: meant for descending into a gas giant, its depth (0 at the cloud tops to 1 at the bottom) following the descent. A rising Shepard tone, pressure drones, metal groans. Move the slider while it plays. giant-score.js.', how: score('giant'), depth: true },
  { id: 'score-combat', group: 'music', title: 'Contact', use: 'Not in the game yet: meant for ship combat when an NPC is actually engaging you, taking priority over everything else. Clipped motif, half-step tension, metallic percussion, 122 BPM. combat-score.js.', how: score('combat') },
  { id: 'score-last-stand', group: 'music', title: 'Last Stand', use: 'Not in the game yet: no routing was proposed; meant for the biggest fights, as an orchestral alternative to Contact. Choir, strings, brass, timpani, cymbal swells, 116 BPM. last-stand-score.js.', how: score('last-stand') },
  { id: 'score-far-shore', group: 'music', title: 'Far Shore (the first, src/audio/far-shore-score.js)', use: 'Not in the game yet: no routing was proposed; meant for the edge of the known (a last charted system, a loss, an ending). A slow cosmic elegy: choir-like harmonies, a falling bell motif, a wide release. far-shore-score.js.', how: score('far-shore') },

  // ───────────── music: Cosmic Sirens ─────────────
  { id: 'sirens', group: 'music', title: 'Cosmic Sirens (rebuilt as code)', use: 'In the game: deep space, far from any world or in gravitational cruise (favored there), and one of the open-space rotation anywhere else. A 3 min 15 s loop rebuilt from a recording: the sub-bass drone, the siren calls, the swarm, the release. Switch parts off, reorder the sections, export what you made. sirens-score.js.', how: { type: 'sirens' }, panel: 'sirens' },
  { id: 'original-wav', group: 'music', title: 'The original recording (a WAV from your disk)', use: 'Not part of the game and never stored: pick cosmic_sirens_loopable.wav and it plays here from your disk, to compare with the rebuild above.', how: { type: 'wav' }, panel: 'wav' },

  // ───────────── guns and hits ─────────────
  { id: 'zap', group: 'guns', title: 'zap: pulse laser', use: 'Your pulse lasers, a shot every 0.11 s while firing.', how: fa('zap'), dur: 0.3 },
  { id: 'burst', group: 'guns', title: 'burst: burst laser', use: 'Your burst lasers, a shot every 0.16 s while firing.', how: fa('burst'), dur: 0.3 },
  { id: 'npcZap', group: 'guns', title: 'npcZap: another ship\'s gun', use: 'NPC ships firing, quieter with distance (here at 0.7).', how: fa('npcZap', { k: 0.7 }), dur: 0.3 },
  { id: 'mc', group: 'guns', title: 'mc: multi-cannon round', use: 'A multi-cannon, a rattle of one round every 55 ms or so while held.', how: fa('mc'), dur: 0.3 },
  { id: 'cannon', group: 'guns', title: 'cannon: heavy cannon', use: 'A cannon shot: a heavy thump.', how: fa('cannon'), dur: 1 },
  { id: 'shieldHit', group: 'guns', title: 'shieldHit: a hit on your shield', use: 'You are hit while the shield holds.', how: fa('shieldHit'), dur: 0.6 },
  { id: 'hullHit', group: 'guns', title: 'hullHit: a hit on your hull', use: 'You are hit with the shield down.', how: fa('hullHit'), dur: 0.8 },

  // ───────────── explosions and thunder ─────────────
  { id: 'boom-big', group: 'blasts', title: 'boom: a ship blowing up', use: 'A destroyed ship (size 160), and a big blast on a job inside a site.', how: fa('boom', { size: 160 }), dur: 4 },
  { id: 'boom-small', group: 'blasts', title: 'boom: a grenade', use: 'A thrown grenade or a small blast on foot (size 40).', how: fa('boom', { size: 40 }), dur: 3 },
  { id: 'thunder-near', group: 'blasts', title: 'thunder: a bolt nearby (outside)', use: 'Over a gas giant: lightning about a kilometer off, a sharp crack and a long loud roll. FlightAudio.thunder.', how: { type: 'thunder', distKm: 1.2, spanKm: 3, inside: false }, dur: 9 },
  { id: 'thunder-far', group: 'blasts', title: 'thunder: a bolt far off (outside)', use: 'Lightning ten kilometers away: no crack, a low muffled roll, a few seconds late.', how: { type: 'thunder', distKm: 10, spanKm: 6, inside: false }, dur: 22 },
  { id: 'thunder-inside', group: 'blasts', title: 'thunder: nearby, heard from inside the hull', use: 'The same bolt as the first, dulled and quieter, with you in a ship or at the controls.', how: { type: 'thunder', distKm: 1.2, spanKm: 3, inside: true }, dur: 9 },

  // ───────────── drive, docking, scooping ─────────────
  { id: 'scIn', group: 'drive', title: 'scIn: into gravity drive', use: 'The drive spools up into gravity drive, and the first scan of a system (the honk).', how: fa('scIn'), dur: 2 },
  { id: 'drop', group: 'drive', title: 'drop: out of gravitational cruise', use: 'Dropping out of gravitational cruise or ending a glide (half as loud for a glide).', how: fa('drop'), dur: 1.5 },
  { id: 'jump', group: 'drive', title: 'jump: hyperspace jump', use: 'The hyperspace jump begins: a long rising sweep.', how: fa('jump'), dur: 3 },
  { id: 'arrive', group: 'drive', title: 'arrive: out of hyperspace', use: 'Arriving after a jump, and arriving at a place in a glide.', how: fa('arrive'), dur: 2 },
  { id: 'boost', group: 'drive', title: 'boost: afterburner kick', use: 'You fire the boost (the afterburner): a kick of thrust and a rising rush.', how: fa('boost'), dur: 2 },
  { id: 'clamp', group: 'drive', title: 'clamp: docking clamps, hatches and gear', use: 'The most-used sound: docking, boarding and the airlock, a rover kit or roof fitted, signing crew, the ship settling down.', how: fa('clamp'), dur: 1.5 },
  { id: 'gear', group: 'drive', title: 'gear: landing gear and hardpoints', use: 'Landing gear going down on landing, and the hardpoints deploying.', how: fa('gear'), dur: 1.2 },
  { id: 'scoop', group: 'drive', title: 'scoop: cargo scoop and sampling', use: 'Picking up cargo, a rover\'s mining haul, and taking an air sample.', how: fa('scoop'), dur: 0.5 },

  // the surface speeder (src/ui/pilot-race.js, src/flight/speedfx.js)
  { id: 'sp-whoosh', group: 'drive', title: 'whoosh: something close going by (the speeder)', use: 'The speeder passing a pylon or a gate close: noise that sweeps down through the pass (Doppler-style), panned to its side.', how: fa('whoosh', { k: 0.9 }), dur: 0.6 },
  { id: 'sp-gate', group: 'drive', title: 'gate: a gate taken (the speeder)', use: 'A race gate taken: a rising two-note chime and a rush.', how: fa('gate'), dur: 0.8 },
  { id: 'sp-kick', group: 'drive', title: 'kick: the speeder\'s boost lights', use: 'The speeder\'s boost lighting: a deep thump and a rising rush.', how: fa('kick'), dur: 1.4 },
  { id: 'sp-count', group: 'drive', title: 'count: a start light (the speeder)', use: 'The start lights counting down on the grid, once a second.', how: fa('count'), dur: 0.3 },
  { id: 'sp-go', group: 'drive', title: 'go: the start (the speeder)', use: 'The lights go green and the race starts.', how: fa('go'), dur: 0.7 },
  { id: 'sp-crash', group: 'drive', title: 'crash: a hard knock (the speeder)', use: 'The speeder hitting a rock, a building or a wall hard.', how: fa('crash'), dur: 0.9 },
  { id: 'sp-chime', group: 'drive', title: 'chime: a crystal taken (the tube)', use: 'A power-up crystal taken in a tube race: a bright bell and a shimmer.', how: fa('chime'), dur: 0.8 },
  { id: 'sp-ringpass', group: 'drive', title: 'ringpass: a ring gate passed (the tube)', use: 'The tube\'s ring gate taken: the air punched through it, a short hollow rising rush.', how: fa('ringpass', { k: 0.9 }), dur: 0.6 },
  { id: 'sp-scrape', group: 'drive', title: 'scrape: a light knock (the speeder)', use: 'A nudge: a scrape against a rock or another racer.', how: fa('scrape'), dur: 0.5 },

  // ───────────── comms, alarms, menus ─────────────
  { id: 'beep', group: 'comms', title: 'beep: comms and confirmations', use: 'A message arrives, a target is set, a trade or a refuel goes through: the most-heard confirmation.', how: fa('beep'), dur: 0.5 },
  // the gravity drive engaging and dropping out (src/flight/gc-fx.js, FlightAudio.gcNow)
  { id: 'gcEngage', group: 'drive', title: 'gcEngage: the gravity drive engaged', use: 'The charge done: the engines\' last roar as the field takes hold, a deep thump and a rising shimmer, then the engines cut.', how: fa('gcEngage'), dur: 1.2 },
  { id: 'gcCollapse', group: 'drive', title: 'gcCollapse: the field collapsing', use: 'Dropping out of gravitational cruise: the field\'s collapse, a falling sweep through a ripple (under the drop\'s own thump).', how: fa('gcCollapse'), dur: 1 },
  { id: 'gcCatch', group: 'drive', title: 'gcCatch: the engines catching', use: 'Each stuttering catch of the engines relighting after the drop.', how: fa('gcCatch'), dur: 0.3 },
  { id: 'gcLit', group: 'drive', title: 'gcLit: the engines lit', use: 'The engines catching for good after the drop: a steady burn.', how: fa('gcLit'), dur: 0.6 },
  // the Redline Burn (src/flight/redline.js, src/ui/pilot/redline.js)
  { id: 'redlineOn', group: 'drive', title: 'redlineOn: the Redline Burn lit', use: 'The main drive pushed past its limit deep in a gas giant: a hard bang and a rising howl.', how: fa('redlineOn'), dur: 1.5 },
  { id: 'redlineOff', group: 'drive', title: 'redlineOff: the burn cut', use: 'The Redline Burn cut by the pilot, or by the autopilot once clear of the depths.', how: fa('redlineOff'), dur: 1 },
  { id: 'redlineVent', group: 'drive', title: 'redlineVent: the emergency vent', use: 'The burn cut and its heat dumped at a cost: a long hiss.', how: fa('redlineVent'), dur: 2.5 },
  { id: 'redlineAlarm', group: 'comms', title: 'redlineAlarm: lost control', use: 'The ship tumbling off the escape vector: a three-note klaxon.', how: fa('redlineAlarm'), dur: 1 },
  { id: 'redlineFail', group: 'comms', title: 'redlineFail: a part failing', use: 'A thruster, the drive coils or the power plant damaged or failed under the burn, or guidance lost.', how: fa('redlineFail'), dur: 0.5 },
  { id: 'hullGroan', group: 'drive', title: 'hullGroan: the frame overstressed', use: 'A tumble under the burn straining the frame, and its break-up.', how: fa('hullGroan'), dur: 2 },
  { id: 'hullCreak', group: 'drive', title: 'hullCreak: the hull under pressure', use: 'In a giant\'s air or under a sea, more often and deeper the nearer the hull\'s rating (src/audio/hull-voice.js); and the burn\'s past three quarters of it.', how: fa('hullCreak'), dur: 0.6 },
  { id: 'hullPop', group: 'drive', title: 'hullPop: the pressure climbing fast', use: 'A quick descent in a giant\'s air or under a sea: the frame taking up the load in jumps (src/audio/hull-voice.js).', how: fa('hullPop'), dur: 0.4 },
  { id: 'hullTick', group: 'drive', title: 'hullTick: the hull settling', use: 'After a fast descent, once you level off: the strain let go in small ticks (src/audio/hull-voice.js).', how: fa('hullTick'), dur: 0.1 },
  { id: 'alarm', group: 'comms', title: 'alarm: low shield, hull or heat', use: 'Repeats every 0.9 s while the ship is in trouble.', how: fa('alarm'), dur: 0.6 },
  { id: 'derelictPing', group: 'comms', title: 'ping: a derelict\'s beacon', use: 'The DSCF Charon\'s faint repeating beacon, once every 17 s within 3 million km, or whenever it is the target.', how: fa('ping'), dur: 2.4 },
  { id: 'ui', group: 'comms', title: 'ui: a menu click', use: 'Moving through the menus and panels, under the mouse or the pad.', how: fa('ui'), dur: 0.2 },
  { id: 'ping', group: 'comms', title: 'ping: the rover\'s wave scanner', use: 'The rover\'s scanner pings now and then from the strongest signal, panned to where it lies (here to starboard, near).', how: { type: 'ping', pan: 0.7, k: 1, near: 0.8 }, dur: 0.4 },

  // ───────────── on foot ─────────────
  { id: 'step', group: 'walk', title: 'step: a footstep in the suit', use: 'Walking on the surface in your suit, a step every 0.8 m.', how: fa('step', { k: 0.8 }), dur: 0.3 },
  { id: 'needle', group: 'walk', title: 'needle: the tack gun', use: 'On a job inside a site: the needle gun\'s shot.', how: fa('needle', { k: 0.8 }), dur: 0.3 },
  { id: 'arcshot', group: 'walk', title: 'arcshot: the arc gun', use: 'On a job inside a site: the arc gun\'s crackling shot.', how: fa('arcshot', { k: 0.8 }), dur: 0.3 },
  { id: 'slug', group: 'walk', title: 'slug: the maul', use: 'The maul\'s heavy slug.', how: fa('slug', { k: 0.8 }), dur: 0.6 },
  { id: 'stunshot', group: 'walk', title: 'stunshot: the hush gun', use: 'The hush gun\'s soft stun shot.', how: fa('stunshot', { k: 0.8 }), dur: 0.5 },
  { id: 'reload', group: 'walk', title: 'reload', use: 'Reloading a weapon on a job inside a site.', how: fa('reload', { k: 0.7 }), dur: 1 },
  { id: 'click', group: 'walk', title: 'click: an empty magazine', use: 'You fire with nothing left in the magazine.', how: fa('click'), dur: 0.2 },
  { id: 'thud', group: 'walk', title: 'thud: a guard goes down', use: 'A guard drops, quieter with distance.', how: fa('thud'), dur: 0.5 },
  { id: 'hurt', group: 'walk', title: 'hurt: you are hit', use: 'You take damage on foot.', how: fa('hurt', { k: 0.8 }), dur: 0.5 },
  { id: 'klaxon', group: 'walk', title: 'klaxon: the site\'s alarm', use: 'The alarm is raised, then repeats every 1.6 s at half strength until silenced.', how: fa('klaxon'), dur: 1 },
  { id: 'unlock', group: 'walk', title: 'unlock: a door opens', use: 'A door unlocks, by card or by picking the lock.', how: fa('unlock', { k: 0.8 }), dur: 0.4 },
  { id: 'grab', group: 'walk', title: 'grab: taking an item', use: 'Taking an item or a keycard, using a terminal, throwing a grenade, a heal.', how: fa('grab'), dur: 0.3 },
  { id: 'hiss', group: 'walk', title: 'hiss: an Ossuar', use: 'The Ossuar guards have no words: a hiss when they notice you.', how: fa('hiss'), dur: 1 },
  { id: 'claw', group: 'walk', title: 'claw: an Ossuar strikes', use: 'An Ossuar hits you in melee.', how: fa('claw'), dur: 0.5 },

  // ───────────── creatures (what dev/fauna-calls.html plays) ─────────────
  { id: 'rayCall', group: 'creatures', title: 'rayCall: a Vesper Ray\'s contact call', use: 'A low moan sliding down, then a second note up, with breath. Heard within about 2.5 km of one calling.', how: fa('rayCall'), dur: 4 },
  { id: 'knock', group: 'creatures', title: 'knock: a Knockbell\'s knock (one snap)', use: 'One snap of its vanes, hollow, through the hull, within about 600 m: shut, then about a second later open (the second softer).', how: fa('knock', { snap: 1 }), dur: 0.5 },
  { id: 'hookClang', group: 'creatures', title: 'hookClang: a Keelhook takes hold', use: 'A clang through the hull as one grips the ship.', how: fa('hookClang', { k: 0.8 }), dur: 1 },
  { id: 'hookScrape', group: 'creatures', title: 'hookScrape: a Keelhook holds on', use: 'A slow scrape every few seconds while they cling.', how: fa('hookScrape'), dur: 1.5 },
  { id: 'hookOff', group: 'creatures', title: 'hookOff: a Keelhook torn off', use: 'A scraping tear as one lets go (shaken off by a boost, or by thin air or wind).', how: fa('hookOff', { k: 0.6 }), dur: 1 },

  // ───────────── flight layers (FlightAudio.update) ─────────────
  { id: 'fl-idle', group: 'flight', title: 'Engines at a low throttle', use: 'Flying in normal space with the throttle low: a quiet low drone and thrust.', how: flight({ mode: 'normal', throttle: 0.15 }) },
  { id: 'fl-full', group: 'flight', title: 'Engines at full throttle with boost', use: 'Full throttle and the boost: the engine\'s pitch and the thrust rise.', how: flight({ mode: 'normal', throttle: 1, boost: true }) },
  // the hull's voice deep in a giant (src/audio/hull-voice.js), on the real schedule, over the engines at 40 % as the pilot hears it (2026-12-31: the owner heard none)
  { id: 'fl-hull-tops', group: 'flight', title: 'The hull near a giant\'s cloud tops (1 of 10 bar)', use: 'The survey ship (rated 10 bar) at the ice giant\'s cloud tops: a thin creak every minute or so over the engines. Wait for it.', how: flight({ mode: 'normal', throttle: 0.4 }, { hull: { bar: 1, rated: 10 } }) },
  { id: 'fl-hull-water', group: 'flight', title: 'The hull at the water deck (5.7 of 10 bar)', use: 'The survey ship at the ice giant\'s water deck: a creak every ~10 s, now and then a groan.', how: flight({ mode: 'normal', throttle: 0.4 }, { hull: { bar: 5.7, rated: 10 } }) },
  { id: 'fl-hull-water8', group: 'flight', title: 'The hull at the water deck, an 8 bar hull (5.7 of 8)', use: 'A hull rated 8 bar (the Courser) at the water deck: a creak every ~7 s and a groan every ~25 s.', how: flight({ mode: 'normal', throttle: 0.4 }, { hull: { bar: 5.7, rated: 8 } }) },
  { id: 'fl-hull-past', group: 'flight', title: 'The hull past its rating (11.5 of 10 bar)', use: 'Below the rating, the hull giving: creaks and groans every few seconds, deep.', how: flight({ mode: 'normal', throttle: 0.4 }, { hull: { bar: 11.5, rated: 10 } }) },
  { id: 'fl-hull-dive', group: 'flight', title: 'The hull in a fast dive, then leveling off', use: 'From 2 to 7 bar in 25 s (a steep dive through the lower decks), after 3 s held: pops while it climbs, then the settling ticks a moment after it levels.', how: flight({ mode: 'normal', throttle: 0.4 }, { hull: { bar: 2, rated: 10, dive: { rate: 0.2, to: 7 } } }) },
  { id: 'fl-speeder', group: 'flight', title: 'The speeder at a high speed', use: 'On a speeder at its top speed: the engines\' note high, the wind rushing past, the hiss of the air.', how: flight({ mode: 'ground', speeder: { throttle: 1, boost: 0, pitch: 1.3, speed: 1, wind: 1, air: 0.8 } }) },
  { id: 'fl-tube', group: 'flight', title: 'The tube at speed (closed)', use: 'In a closed tube at speed: the hollow roar over the engines and the wind.', how: flight({ mode: 'ground', speeder: { throttle: 1, boost: 0, pitch: 1.3, speed: 1, wind: 0.8, air: 0.8, tube: { section: 'tube', speed: 1, wall: 0, over: 0 } } }) },
  { id: 'fl-tube-grind', group: 'flight', title: 'The tube: the wall\'s grind', use: 'The pads pressed on the wall: a grinding scrape under the roar.', how: flight({ mode: 'ground', speeder: { throttle: 1, boost: 0, pitch: 1.3, speed: 1, wind: 0.8, air: 0.8, tube: { section: 'tube', speed: 1, wall: 1, over: 0 } } }) },
  { id: 'fl-tube-over', group: 'flight', title: 'The tube: the overcharge\'s whine', use: 'Under an overcharge: a rising whine on top (half-pipe: a thinner roar).', how: flight({ mode: 'ground', speeder: { throttle: 1, boost: 1, pitch: 1.6, speed: 1.3, wind: 1.1, air: 0.8, tube: { section: 'half', speed: 1.3, wall: 0, over: 0.8 } } }) },
  { id: 'fl-speeder-boost', group: 'flight', title: 'The speeder on the boost', use: 'On the boost: the engines\' note higher again and a louder hiss.', how: flight({ mode: 'ground', speeder: { throttle: 1, boost: 1, pitch: 1.6, speed: 1.3, wind: 1.3, air: 0.8 } }) },
  { id: 'fl-inside', group: 'flight', title: 'Engines heard from inside the ship', use: 'Walking about the ship while it flies: the drive felt more than heard (45%).', how: flight({ mode: 'normal', throttle: 0.5, inside: true }) },
  { id: 'fl-sc-slow', group: 'flight', title: 'Gravity drive, slow (3 km/s)', use: 'In gravitational cruise a drone climbs with speed: slow, near a mass.', how: flight({ mode: 'gravity', sc: 3 }) },
  { id: 'fl-sc-fast', group: 'flight', title: 'Gravity drive, fast (200,000 km/s)', use: 'The same drone at speed: higher and brighter, a wash of streaks.', how: flight({ mode: 'gravity', sc: 200000 }) },
  { id: 'fl-hyper', group: 'flight', title: 'Hyperspace', use: 'During the jump: a roaring wash that sweeps.', how: flight({ mode: 'hyper' }) },
  { id: 'fl-charge', group: 'flight', title: 'Drive charging', use: 'Spooling the drive before a jump: a whine that climbs (here at 70%).', how: flight({ mode: 'charging', charge: 0.7 }) },
  { id: 'fl-scoop', group: 'flight', title: 'Scooping a star\'s corona', use: 'Fuel scooping close to a star: a roar that grows with heat (here, hot).', how: flight({ mode: 'normal', throttle: 0.3, scoop: 0.8, heat: 0.7 }) },
  { id: 'fl-glide', group: 'flight', title: 'Gliding down through air', use: 'A glide into an atmosphere or on the drive\'s wash: wind rushing past, brighter with speed.', how: flight({ mode: 'glide', glide: 0.8 }) },
  { id: 'fl-beam', group: 'flight', title: 'A beam laser firing', use: 'Holding the trigger on a beam laser: a steady hum (the pulse and burst lasers play the zap sounds above instead).', how: flight({ mode: 'normal', throttle: 0.3, firing: true, laser: 'beam' }) },
  { id: 'fl-pulse', group: 'flight', title: 'Pulse lasers firing', use: 'Holding the trigger on pulse lasers: the zap repeating, with the engine under it.', how: flight({ mode: 'normal', throttle: 0.3, firing: true, laser: 'pulse' }) },
  { id: 'fl-alarm', group: 'flight', title: 'The alarm repeating', use: 'Low shield, hull or heat: the alarm sounds every 0.9 s until it is cleared.', how: flight({ mode: 'normal', throttle: 0.3, alarm: true }) },

  // ───────────── the ship's bed (engine.js layers) ─────────────
  { id: 'bed-reactor', group: 'bed', title: 'reactor', use: 'Deep sub-bass hum at 38 Hz tracking the reactor: strongest in engineering, deadened in the quarters.', how: bed('reactor', { gain: 0.5, lp: 260 }) },
  { id: 'bed-vent', group: 'bed', title: 'vent', use: 'Air ventilation: a soft wash, loudest in the corridors and on the bridge.', how: bed('vent', { gain: 0.16, lp: 1800 }) },
  { id: 'bed-hum', group: 'bed', title: 'hum', use: 'The 60 Hz electrical hum with its harmonics, brighter with the lights.', how: bed('hum', { gain: 0.035, lp: 1200 }) },
  { id: 'bed-water', group: 'bed', title: 'water', use: 'Hydroponics: circulating water, loudest in the hydroponics bay.', how: bed('water', { gain: 0.16, lp: 5000 }) },
  { id: 'bed-mist', group: 'bed', title: 'mist', use: 'Hydroponics: the misting cycle\'s hiss.', how: bed('mist', { gain: 0.07, lp: 7000 }) },
  { id: 'bed-lamps', group: 'bed', title: 'lamps', use: 'The grow lamps\' ballast buzz.', how: bed('lamps', { gain: 0.03, lp: 5000 }) },
  { id: 'bed-sweep', group: 'bed', title: 'sweep', use: 'The bridge sensors\' rising tone (silenced in the mix: it was heard as a whistle).', how: bed('sweep', { gain: 0.1, lp: 5000 }) },
  { id: 'bed-heater', group: 'bed', title: 'heater', use: 'Galley: the stove\'s heater, while cooking.', how: bed('heater', { gain: 0.1, lp: 5000 }) },
  { id: 'bed-kettle', group: 'bed', title: 'kettle', use: 'Galley: the kettle\'s whistle, while cooking or a meal is ready.', how: bed('kettle', { gain: 0.045, lp: 5000 }) },
  { id: 'bed-fabricator', group: 'bed', title: 'fabricator', use: 'Workshop: the fabricator\'s whir while it makes something.', how: bed('fabricator', { gain: 0.16, lp: 5000 }) },
  { id: 'bed-pumps', group: 'bed', title: 'pumps', use: 'Life support: the recycler pumps, in a slow cycle.', how: bed('pumps', { gain: 0.1, lp: 5000 }) },
  { id: 'bed-ventHiss', group: 'bed', title: 'ventHiss', use: 'Engineering: the radiators\' hiss as the ship runs hot.', how: bed('ventHiss', { gain: 0.24, lp: 5000 }) },
  { id: 'bed-buzz', group: 'bed', title: 'buzz', use: 'A fault: a failing light strip in the aft corridor.', how: bed('buzz', { gain: 0.035, lp: 5000 }) },
  { id: 'bed-cruise', group: 'bed', title: 'cruise', use: 'The drive in gravitational cruise, felt through the frame: a harmonic hum whose pitch sinks as the ship slows near a mass.', how: bed('cruise', { gain: 0.14, lp: 3000 }) },
  { id: 'bed-charge', group: 'bed', title: 'charge', use: 'The drive spooling up for a jump.', how: bed('charge', { gain: 0.2, lp: 3000 }) },
  { id: 'bed-hyper', group: 'bed', title: 'hyper', use: 'Hyperspace, felt through the frame: a wide roar.', how: bed('hyper', { gain: 0.34, lp: 3000 }) },
  { id: 'bed-plasma', group: 'bed', title: 'plasma', use: 'Scooping a star: a plasma rumble that grows with heat.', how: bed('plasma', { gain: 0.3, lp: 3000 }) },
  { id: 'bed-entry', group: 'bed', title: 'entry', use: 'Atmospheric entry: wind shear (here at moderate heat).', how: bed('entry', { gain: 0.25, lp: 3000 }) },
  { id: 'bed-rumble', group: 'bed', title: 'rumble', use: 'Buffeting in an atmosphere: a low rumble.', how: bed('rumble', { gain: 0.3, lp: 140 }) },
  { id: 'bed-breath', group: 'bed', title: 'breath (suit)', use: 'Observation-window EVA: the traveler\'s breathing inside the helmet, paced by exertion.', how: bed('breath', { gain: 0.22, lp: 16000 }) },
  { id: 'bed-comms', group: 'bed', title: 'comms (suit)', use: 'Observation-window EVA: the faint hiss of the suit radio.', how: bed('comms', { gain: 0.04, lp: 16000 }) },
  { id: 'bed-evaWind', group: 'bed', title: 'evaWind (suit)', use: 'Observation-window EVA: thin wind against the suit on a world with an atmosphere.', how: bed('evaWind', { gain: 0.12, lp: 380 }) },
  { id: 'bed-suitHum', group: 'bed', title: 'suitHum', use: 'Observation-window EVA: the suit\'s own hum.', how: bed('suitHum', { gain: 0.04, lp: 16000 }) },
  { id: 'bed-static', group: 'bed', title: 'static', use: 'A dead camera feed hisses quietly.', how: bed('static', { gain: 0.05, lp: 16000 }) },

  // ───────────── ship sounds and foley (synth.js SFX) ─────────────
  ...['deck_plate', 'grating', 'damp_deck', 'padded', 'tile', 'regolith'].map((material) => ({
    id: `foot-${material}`, group: 'foley', title: `footstep: ${material.replace('_', ' ')}`,
    use: material === 'regolith' ? 'The traveler\'s steps on a surface in the suit (observation window; the game uses the step sound).' : `The traveler's steps on ${material.replace('_', ' ')} floors (observation window only).`,
    how: sfx('footstep', { material }), dur: 0.3,
  })),
  { id: 'hatch', group: 'foley', title: 'hatch: a pneumatic hatch cycling', use: 'The traveler goes through a hatch: the latch, the hiss, the seal (observation window only).', how: sfx('hatch'), dur: 3 },
  { id: 'chime', group: 'foley', title: 'chime: the ship-wide warning', use: 'Heat warnings (every 1.2 to 3 s as it climbs) and the ship\'s PA.', how: sfx('chime', { k: 0.8 }), dur: 1.2 },
  { id: 'chime-low', group: 'foley', title: 'chime: low, the alarm', use: 'The sim\'s alarm event: the low chime twice.', how: sfx('chime', { low: true }), dur: 1.2 },
  { id: 'click-foley', group: 'foley', title: 'click: a relay', use: 'Bridge console relays, and a tool being put down.', how: sfx('click'), dur: 0.2 },
  { id: 'chirp', group: 'foley', title: 'chirp: a console', use: 'Bridge consoles chirping now and then.', how: sfx('chirp'), dur: 0.4 },
  { id: 'type', group: 'foley', title: 'type: keys', use: 'The traveler typing (a log, a scan, a route; observation window only).', how: sfx('type'), dur: 0.2 },
  { id: 'utensil', group: 'foley', title: 'utensil', use: 'Eating or cooking (observation window only).', how: sfx('utensil'), dur: 0.4 },
  { id: 'clank', group: 'foley', title: 'clank: a wrench', use: 'Repairs and maintenance (observation window only).', how: sfx('clank'), dur: 0.6 },
  { id: 'splash', group: 'foley', title: 'splash', use: 'Washing, drinking, tending trays (observation window only).', how: sfx('splash'), dur: 0.8 },
  { id: 'sigh', group: 'foley', title: 'sigh', use: 'A yawn (observation window only).', how: sfx('sigh'), dur: 1.5 },
  { id: 'creak', group: 'foley', title: 'creak: a bulkhead', use: 'Bulkhead creaks, more often when the ship runs hot; a chair creaking as the traveler sits.', how: sfx('creak'), dur: 1.2 },
  { id: 'groan', group: 'foley', title: 'groan: the hull under heat', use: 'The hull groaning while scooping a star hot.', how: sfx('groan'), dur: 1.8 },
  { id: 'pop', group: 'foley', title: 'pop: bubbles and arcs', use: 'Life support\'s oxygen bubbles; the end of an electrical arc.', how: sfx('pop'), dur: 0.1 },
  { id: 'crackle', group: 'foley', title: 'crackle: plasma and arcing', use: 'Plasma while scooping, and an arcing junction box.', how: sfx('crackle'), dur: 0.1 },
  { id: 'rattle', group: 'foley', title: 'rattle: a failing bearing', use: 'A pump bearing or a life-support part on its way out.', how: sfx('rattle'), dur: 0.4 },
  { id: 'thump', group: 'foley', title: 'thump: touchdown', use: 'Touching down, and arriving out of hyperspace (observation-window sim).', how: sfx('thump'), dur: 0.8 },
  { id: 'whoosh', group: 'foley', title: 'whoosh: lifting off', use: 'Lift-off and hyperspace entry and exit (observation-window sim).', how: sfx('whoosh', { d: 3 }), dur: 3.5 },
  { id: 'depress-out', group: 'foley', title: 'depressurize: airlock out', use: 'Cycling the airlock out for an EVA (observation window only).', how: sfx('depressurize'), dur: 3.5 },
  { id: 'depress-in', group: 'foley', title: 'depressurize: airlock in', use: 'Cycling the airlock back in.', how: sfx('depressurize', { inward: true }), dur: 3.5 },
  { id: 'rowStroke', group: 'foley', title: 'rowStroke', use: 'The traveler exercising on the rowing machine (observation window only).', how: sfx('rowStroke'), dur: 0.9 },
  { id: 'podHiss', group: 'foley', title: 'podHiss: the sleep pod', use: 'The torpor pod sealing (observation window only).', how: sfx('podHiss'), dur: 4.5 },
];

// ───────────── improved versions: a separate entry right after its original, labeled "(improved)" ─────────────
// The originals stay untouched and are the default; these are for hearing first (src/audio/improved/, src/audio/levels.js).
const IMPROVED_TEXT = {
  'improved-mood-explore': { title: 'The game\'s score: explore (improved)', use: 'Not in the game yet: the same mood as the explore score above (Lydian, 62 BPM, flying anywhere), with a walking chord progression, a melody that comes back transposed or inverted in the range of small speakers, a bass note with its octave, and an arc a minute or two long that thins and swells it. explore-v2.js.' },
  'improved-score-cosmic': { title: 'Unbounded (improved)', use: 'Not in the game yet: the same use as Unbounded (open-space exploration), with a drone that never stops, swells on three clocks that overlap so the level stays even, a slow mid-range melody, bells with an echo, and a chord path that does not come back round. cosmic-v2.js.' },
  'improved-score-last-stand': { title: 'Last Stand (improved)', use: 'Not in the game yet: the same use as Last Stand (the biggest fights), with the basses and timpani moved up where a laptop speaker can play them (a beater click and a head tone), brass that open as they swell, a hush instead of a gap, and sixteen-bar laps that differ and build for four laps. last-stand-v2.js.' },
  'improved-score-mining': { title: 'Ore Run (improved)', use: 'In the game: active asteroid mining in open space (the mining laser working for 3 s, held 8 s after); in a ring or belt Ring Harvest plays instead. (The original Ore Run is not used.) Ore Run with the bass an octave up and a filter that opens on each note, a kick with a click, a 24-bar form (grooves, a breakdown, a build, a heavier chorus) and bar-by-bar variants of the bass and lead. mining-v2.js.' },
};
for (const im of IMPROVED) {
  const at = ENTRIES.findIndex((e) => e.id === im.of);
  if (at < 0) throw new Error(`no entry ${im.of} to put ${im.id} after`);
  ENTRIES.splice(at + 1, 0, { id: im.id, group: 'music', ...IMPROVED_TEXT[im.id], how: { type: 'improved', module: im.module, cls: im.cls } });
}

export const entriesOf = (group) => ENTRIES.filter((e) => e.group === group);
export const entryById = (id) => ENTRIES.find((e) => e.id === id) || null;

// ───────────── delivered scores (proposals/scores/<id>/, listed in dev/scores.json) ─────────────
// Music that other AIs deliver as a folder of score.js, score.json and README.md shows up on the page by itself:
// tools/scores-index.mjs writes dev/scores.json from the folders, and the page reads it. No Web Audio here.

/** The group the page adds for them, when dev/scores.json lists any (not in GROUPS: it is not part of what the game has). */
export const DELIVERED_GROUP = { id: 'delivered', kind: 'delivered', title: 'Delivered scores', note: 'Music delivered in proposals/scores/ (one folder each, listed in dev/scores.json by tools/scores-index.mjs), not in the game yet. Each plays on its own, with a slider for each input its score.json declares. One at a time.' };

/**
 * One input a score.json declares, as a slider: { id, label, method, min, max, value }. An input is a string ("depth",
 * "setDepth" or "setDepth(0..1)") or an object ({ id | name | method, label, min, max, default }); the score's method
 * is `set` and the id with a capital (depth: setDepth) unless the object names `method`.
 */
export function inputSpec(input) {
  let o = input;
  if (typeof input === 'string') {
    const m = /^\s*(?:set)?([A-Za-z]\w*)\s*(?:[(:]\s*(-?[\d.]+)\s*(?:\.\.|-|to)\s*(-?[\d.]+))?/.exec(input);
    if (!m) return null;
    o = { id: m[1], ...(m[2] !== undefined ? { min: Number(m[2]), max: Number(m[3]) } : {}) };
  }
  if (!o || typeof o !== 'object') return null;
  const raw = String(o.id || o.name || (o.method && String(o.method).replace(/^set/, '')) || '');
  const id = raw.charAt(0).toLowerCase() + raw.slice(1);
  if (!id) return null;
  const min = Number.isFinite(o.min) ? o.min : 0, max = Number.isFinite(o.max) ? o.max : 1;
  const method = o.method || `set${id.charAt(0).toUpperCase()}${id.slice(1)}`;
  const value = Number.isFinite(o.default) ? o.default : Number.isFinite(o.value) ? o.value : (min + max) / 2;
  return { id, label: String(o.label || id.replace(/([A-Z])/g, ' $1').toLowerCase()), method, min, max, value };
}

/** The page's entries for dev/scores.json's pieces: { id, group: 'delivered', title, use, how: { type: 'delivered', module, inputs } }. */
export function deliveredEntries(index) {
  return (Array.isArray(index) ? index : []).map((s) => ({
    id: `delivered-${s.id}`, group: 'delivered',
    title: `${s.name} (delivered: proposals/scores/${s.id}/)`,
    use: `${s.use} ${s.mood ? `Mood: ${s.mood} ` : ''}${s.bpm ? `${s.bpm} BPM, ` : ''}${s.key ? `${s.key}, ` : ''}${s.loops ? 'loops' : 'does not loop'}. Not in the game yet.`,
    how: { type: 'delivered', module: s.module, inputs: (s.inputs || []).map(inputSpec).filter(Boolean) },
  }));
}
