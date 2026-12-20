// What holds the flight simulation still, and what the music does meanwhile. Pure: src/ui/pilot.js asks these each frame.
// The main menu, the pause screen and the screens off them (options, audio, video, controls) are all one thing to the
// simulation: nothing steps (no physics, AI, traffic, combat, timers, missions, fuel or heat: step() isn't run), and the
// music leaves the flight's state alone (and the in-game benchmark, src/bench/, which draws its own tour, is one of them: the game is held still under it), so a fight going on behind the menu never plays its combat music.

/** The `flying` states that hold the game still. */
export const PAUSED_STATES = ['pause', 'optmenu', 'audio', 'controls', 'options', 'graphics', 'menu', 'bench'];
/** Whether the simulation is held still in this state. */
export const isSuspended = (flying) => PAUSED_STATES.includes(flying);
/** The mood the score takes while the game is held still: the calm one, whatever is happening behind the menu. */
export const SUSPENDED_MOOD = 'explore';
/**
 * The music's mood for a frame. Held still: always the calm mood, the flight's state (hostile ships near, the site's
 * alarm) not read at all. Otherwise: a site's (combat if it's alarmed), else combat near hostile ships, else the
 * station's when at a port, else explore.
 */
export function musicMood({ suspended = false, site = undefined, hostile = false, atPort = false } = {}) {
  if (suspended) return SUSPENDED_MOOD;
  if (site !== undefined) return site; // (the site run's own: 'combat' or null)
  return hostile ? 'combat' : atPort ? 'station' : 'explore';
}
