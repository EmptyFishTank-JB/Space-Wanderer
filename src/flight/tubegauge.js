// The tube's CROSS-SECTION GAUGE: a ring the HUD draws for a tube race, the tube's section seen from behind with you at the bottom (the camera's up is yours, so the wall under you is the floor)
// and the racers near you round the ring where they are on the wall: a racer high on the wall to your right is a dot at the right, one across on the ceiling a dot at the top, one on the floor
// beside you a dot just off the bottom. A filled dot is a racer ahead of you along the tube, a ring a racer behind. Where the section is open (a half-pipe, a trough) only the wall is a bright arc and the
// opening is dim. It tells you what the mirrors would: who is above and below you on the wall, which side to pass or defend. Pure: data in, dots out, no DOM.
import { wrapPi } from './tubetrack.js';

export const GAUGE = {
  range: 240, // m along the tube, ahead or behind, within which a racer is a dot
  radius: 13, // px of the ring
  near: 18, // m along the tube within which a racer is beside you (a big dot)
};
const wrapS = (L, d) => { d = ((d % L) + L) % L; return d > L / 2 ? d - L : d; };

/**
 * The gauge's data for a racer in a tube race: { th (where you are round the wall, rad), half (the wall's half span at your place), open, dots: [{ id, name, a (rad round the ring from the bottom, + to your right),
 * ds (m ahead of you along the tube, + ahead), place, near (alongside), i (the racer's number in the race, for its color) }] }, the nearest first. race: a tube race (tuberace.js), me: a racer of it.
 */
export function gaugeOf(race, me, range = GAUGE.range) {
  const tube = race.tube, c = me.c, q = tube.tubeAt(c.s), dots = [];
  race.racers.forEach((o, i) => {
    if (o === me || o.out || o.c.fell) return;
    const ds = wrapS(tube.L, o.c.s - c.s);
    if (Math.abs(ds) > range) return;
    dots.push({ id: o.id, name: o.name, a: wrapPi(o.c.th - c.th), ds, place: o.place, near: Math.abs(ds) <= GAUGE.near, i });
  });
  dots.sort((x, y) => Math.abs(x.ds) - Math.abs(y.ds));
  return { th: c.th, half: q.span.half, open: q.span.open, dots };
}

/** A dot's place on the ring (px from its middle) for the angle a round it from the bottom, + to the right: [x, y] (y down). */
export const ringPoint = (a, R = GAUGE.radius) => [Math.sin(a) * R, Math.cos(a) * R];
