// A synthetic closed tube track with one huge drop (README "Drops and climbs"), as a track.json object: a race-track oval in plan, flat at the bottom (z 0) where the start is, a long steady climb
// up the far leg to a flat at the top, then the drop back down the near leg. The drop: a crest arc (radius rTop), a straight at `pitch`, and the pull-out arc (radius rBot) into the flat bottom.
// Hand-built, no generator: the line is stepped 4 m at a time with its pitch and heading changing at the rates of the arcs, and the one free length (the flat before the drop) closes the loop exactly.
//   node tests/fixtures/drop-track-fixture.mjs <file.json>   writes it
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const DROP = { fall: 400, pitch: 40, rTop: 600, rBot: 400, climbPitch: 15, rClimb: 800, rTurn: 500, startFlat: 500, flatEnds: 400, ds: 4 };

/** The track.json of the big drop. o overrides DROP. Also returns, as `info`, where things are (s along the line): the drop's crest `drop.s0`, its straight `drop.s1..s2`, the bottom `drop.s3` (the pull-out ends), the climb. */
export function dropTrack(o = {}) {
  const D = { ...DROP, ...o }, rad = Math.PI / 180, th = D.pitch * rad, cp = D.climbPitch * rad, ds = D.ds;
  // lengths: the drop's straight from the fall (the arcs fall R (1 - cos) each); the climb's straight from the rise
  const arcFall = D.rTop * (1 - Math.cos(th)) + D.rBot * (1 - Math.cos(th)), dropStraight = (D.fall - arcFall) / Math.sin(th);
  const climbArcRise = 2 * D.rClimb * (1 - Math.cos(cp)), climbStraight = (D.fall - climbArcRise) / Math.sin(cp);
  if (dropStraight < 0 || climbStraight < 0) throw new Error('the arcs fall more than the drop does');
  const Hb = 2 * D.rClimb * Math.sin(cp) + climbStraight * Math.cos(cp) + 2 * D.flatEnds, Hdrop = (D.rTop + D.rBot) * Math.sin(th) + dropStraight * Math.cos(th);
  const c1 = 150, c0 = Hb - D.startFlat - Hdrop - c1; // (the flat before the drop: closes the oval)
  if (c0 < 200) throw new Error(`the flat before the drop is ${c0.toFixed(0)} m`);
  // the plan: [length, d pitch / ds, d heading / ds] pieces; marks the drop's places
  const U = Math.PI * D.rTurn, pieces = [], mark = {}, at = () => pieces.reduce((s, q) => s + q[0], 0);
  const flat = (L) => pieces.push([L, 0, 0]), arc = (R, a) => pieces.push([R * Math.abs(a), Math.sign(a) / R, 0]), turn = () => pieces.push([U, 0, 1 / D.rTurn]);
  flat(D.startFlat); turn();
  flat(D.flatEnds); mark.climb0 = at(); arc(D.rClimb, cp); pieces.push([climbStraight, 0, 0]); arc(D.rClimb, -cp); mark.climb1 = at(); flat(D.flatEnds);
  turn();
  flat(c0); mark.s0 = at(); arc(D.rTop, -th); mark.s1 = at(); pieces.push([dropStraight, 0, 0]); mark.s2 = at(); arc(D.rBot, th); mark.s3 = at(); flat(c1);
  const pts = []; let x = 0, y = 0, z = 0, ph = 0, ps = 0, s = 0;
  for (const [L, dph, dps] of pieces) {
    const n = Math.max(1, Math.round(L / ds)), d = L / n;
    for (let i = 0; i < n; i++) {
      const p2 = ph + dph * d / 2, s2 = ps + dps * d / 2;
      const t = [Math.cos(ph) * Math.cos(ps), Math.cos(ph) * Math.sin(ps), Math.sin(ph)], u = [-t[2] * t[0], -t[2] * t[1], 1 - t[2] * t[2]], ul = Math.hypot(...u);
      pts.push({ x, y, z, up: u.map((v) => Math.round(v / ul * 1e4) / 1e4), tilt: 0, section: 'tube', hw: 24, hh: 24, n: 2 });
      x += d * Math.cos(p2) * Math.cos(s2); y += d * Math.cos(p2) * Math.sin(s2); z += d * Math.sin(p2); ph += dph * d; ps += dps * d; s += d;
    }
  }
  const last = pts[pts.length - 1], closeErr = Math.hypot(x, y, z);
  const r2 = (v) => Math.round(v * 100) / 100; for (const q of pts) { q.x = r2(q.x); q.y = r2(q.y); q.z = r2(q.z); }
  // (the file's Y is to starboard: this line turns left, so mirrored; the loader mirrors it back, and the picture is the same either way up)
  const markers = { start: [0, 0, 0] }; for (let k = 1; k <= 8; k++) { const q = pts[Math.round((pts.length * k) / 9)]; markers[`check_${k}`] = [q.x, q.y, q.z]; }
  void last;
  return { schema: 1, assetType: 'track', id: 'big-drop', name: 'Big Drop', units: 'meters', closed: true, length: r2(s), points: pts, markers, info: { ...mark, flatBefore: c0, closeErr, dropStraight, climbStraight, L: s, fall: D.fall, pitch: D.pitch } };
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2]) { const J = dropTrack(); fs.writeFileSync(process.argv[2], JSON.stringify(J)); console.log(JSON.stringify(J.info)); }
