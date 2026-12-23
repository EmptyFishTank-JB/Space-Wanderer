// The golden run's step list and pure helpers (no browser, no game): tools/golden-run.mjs plays the steps in the real game;
// tests/golden-steps.test.mjs checks what is here. See docs/golden/README.md.

/** The world the run lands on: Earth in the real Sol system (an Earth-like world with seas; `?system=real:sol`). */
export const GOLDEN_WORLD = { system: 'real:sol', body: 'earth', name: 'Earth' };

/**
 * The steps, in order. id: what --step takes; title: the report's line; asserts: what must hold at the end (the report lists them);
 * after: the step it needs finished first (--step runs the ones before it too, unrecorded, and reports only the one asked for);
 * skip: a note, for a slot that is not built yet (it is listed in the report as skipped and never run).
 */
export const STEPS = [
  { id: 'gravity-cruise', title: 'In gravitational cruise toward the world', after: null,
    asserts: ['the ship is the survey ship', 'mode is gravitational cruise', 'the landing mark is the target', 'speed builds (km/s)', 'the world gets closer'] },
  { id: 'drop', title: 'Drop out of gravitational cruise into the glide', after: 'gravity-cruise',
    asserts: ['the glide begins by itself at the drop altitude', 'the glide ends in normal flight within a few km of the mark', 'normal flight, gravity drive speed gone', 'the GLIDE and GLIDE COMPLETE banners came up, and the cue under the compass read MARK bearing and distance'] },
  { id: 'descend', title: 'Descend through the air, gear down', after: 'drop',
    asserts: ['landing gear down', 'height over the ground falls to under 60 m', 'vertical speed under the touchdown limit', 'the approach prompt names the mark (no CLIMB ABOVE)', 'the ground check showed a state before touchdown', 'the GEAR DOWN banner'] },
  { id: 'land', title: 'Set down on the surface', after: 'descend',
    asserts: ['mode is landed', 'on the ground (height under 5 m)', 'not moving', 'dry ground under the ship', 'the LANDED banner, the chip says LANDED, the prompt box says DEPLOY THE BEETLE'] },
  { id: 'module', title: 'Fit a module on the Beetle (the helm\'s role panel)', after: 'land',
    asserts: ['the rear kit is the cargo pallet', 'the roof kit is the survey antenna'] },
  { id: 'deploy', title: 'Deploy the Trailglass Beetle', after: 'module',
    asserts: ['a rover craft exists and is the one flown', 'it is on the ground within 60 m of the ship', 'it carries the module fitted', 'deployed with SHIFT+B: the BEETLE DEPLOYED banner, the chip says BEETLE'] },
  { id: 'survey', title: 'Survey module work (slot)', after: 'deploy',
    skip: 'Skipped: the survey module is still being built by the owner. When it lands, add the step body in tools/golden-run.mjs (STEP_BODIES.survey) and delete `skip` here.',
    asserts: [] },
  { id: 'mark', title: 'Mark a spot on the planet map', after: 'deploy',
    asserts: ['the map opens on the world', 'a waypoint exists on the world 300 to 900 m from the Beetle', 'it is the target'] },
  { id: 'drive-out', title: 'Drive the Beetle to the mark', after: 'mark',
    asserts: ['the Beetle is within 12 m of the mark', 'it drove on its wheels (distance covered over 150 m)'] },
  { id: 'drive-back', title: 'Drive back to the ship', after: 'drive-out',
    asserts: ['the Beetle is within 14 m of where the lift set it down (the stow needs 35 m)'] },
  { id: 'stow', title: 'Stow the Beetle (B)', after: 'drive-back',
    asserts: ['no rover out', 'the helm is flown again', 'the ship is still landed', 'the BEETLE STOWED banner'] },
  { id: 'liftoff', title: 'Lift off, climb out and into gravitational cruise', after: 'stow',
    asserts: ['mode is normal', 'the climb passes the gravity drive ceiling', 'the gravity drive engages above it (clear of the air: the survey ship\'s way out to orbit)', 'the LIFT OFF and GRAVITY CRUISE banners, and the chip went LANDED, FLIGHT, GRAVITY CRUISE'] },
];

export const STEP_IDS = STEPS.map((s) => s.id);
export const stepById = (id) => STEPS.find((s) => s.id === id) || null;
/** The steps to play to reach `id` (the ones before it, then it), in order; skipped slots are left out. [] for an unknown id. */
export function planFor(id) {
  if (!id) return STEPS.filter((s) => !s.skip).map((s) => s.id);
  const want = stepById(id);
  if (!want) return [];
  const chain = [];
  for (let s = want; s; s = s.after ? stepById(s.after) : null) chain.unshift(s);
  return chain.filter((s) => !s.skip).map((s) => s.id);
}

// ───────── frame times ─────────
/** Frame-time statistics of a list of frame intervals (ms): count, mean, median, p95, worst, and the counts over 16.7 and 33.3 ms. */
export function frameStats(ms) {
  const a = ms.filter((x) => Number.isFinite(x) && x >= 0).sort((x, y) => x - y), n = a.length;
  if (!n) return { n: 0, mean: 0, median: 0, p95: 0, worst: 0, over16: 0, over33: 0, fps: 0 };
  const q = (f) => a[Math.min(n - 1, Math.floor(f * n))], sum = a.reduce((s, x) => s + x, 0), r = (x) => Math.round(x * 100) / 100;
  return { n, mean: r(sum / n), median: r(n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2), p95: r(q(0.95)), worst: r(a[n - 1]), over16: a.filter((x) => x > 16.7).length, over33: a.filter((x) => x > 33.3).length, fps: r(1000 / (sum / n)) };
}

// ───────── geometry (a sphere of radius R km; lat/lon in degrees) ─────────
const D2R = Math.PI / 180;
/** Great-circle distance (m) between two lat/lon points on a sphere of radius R (km). */
export function distanceM(R, a, b) {
  const la = a.lat * D2R, lb = b.lat * D2R, dl = (b.lon - a.lon) * D2R;
  const c = Math.sin(la) * Math.sin(lb) + Math.cos(la) * Math.cos(lb) * Math.cos(dl);
  return Math.acos(Math.max(-1, Math.min(1, c))) * R * 1000;
}
/** The point `dM` meters from `a` along a compass bearing (degrees from north, clockwise), on a sphere of radius R (km). */
export function offsetLatLon(R, a, bearingDeg, dM) {
  const d = dM / 1000 / R, br = bearingDeg * D2R, la = a.lat * D2R, lo = a.lon * D2R;
  const lat = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(br));
  const lon = lo + Math.atan2(Math.sin(br) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(lat));
  return { lat: lat / D2R, lon: ((lon / D2R + 540) % 360) - 180 };
}
/** The signed angle (radians, + to the right/starboard) from a heading to a bearing, both as 2D unit-ish vectors [forward, right]: how far to turn. */
export const turnError = (want, have) => Math.atan2(want[1] * have[0] - want[0] * have[1], want[0] * have[0] + want[1] * have[1]);

// ───────── the scripted pilot's decisions (pure: state in, keys out) ─────────
/** The steering keys for a drive: turn error (rad, + wants right). Dead band so it doesn't hunt. */
export function steerKeys(err, dead = 0.06) { return Math.abs(err) < dead ? [] : [err > 0 ? 'd' : 'a']; }
/** The drive keys: forward when roughly aimed, easing off close in. */
export function driveKeys(err, distM) {
  const keys = steerKeys(err);
  if (Math.abs(err) < 1.1 && distM > 6) keys.push('w'); else if (Math.abs(err) >= 1.1 && distM > 6) keys.push('w'); // (a wide turn is made rolling; the Beetle steers on the move)
  return keys;
}
/** Which way to back off and go round something that stopped the drive: the first attempt to the right, then left, right, ... */
export const detourSide = (attempt) => (attempt % 2 ? 'right' : 'left');
/** The keys while landing, from the height over the ground (m) and the climb rate (m/s): hold "down" (C), except near the ground at a rate above the limit. */
export function landingKeys(aglM, vz, limit = 6) { if (aglM > 60) return ['c']; return vz < -limit ? [] : ['c']; }

// ───────── the report ─────────
const f1 = (x) => (Number.isFinite(x) ? (Math.round(x * 10) / 10).toString() : '-');
/** One markdown table of the steps: result and frame times. results: [{ id, title, status: 'pass'|'fail'|'skipped', frames, wallS, checks[] }]. */
export function reportTable(results) {
  const rows = ['| step | result | frames | median ms | p95 ms | worst ms | >16.7 ms | >33 ms | wall s |', '|---|---|---:|---:|---:|---:|---:|---:|---:|'];
  for (const r of results) {
    const f = r.frames || { n: 0 };
    rows.push(`| ${r.id} | ${r.status.toUpperCase()} | ${f.n || 0} | ${f1(f.median)} | ${f1(f.p95)} | ${f1(f.worst)} | ${f.over16 ?? '-'} | ${f.over33 ?? '-'} | ${f1(r.wallS)} |`);
  }
  return rows.join('\n');
}
/**
 * The card's verdict for a step's frames ([readPixels, pictures, sent (names), syncs] each, null where the card's frame did not draw it): ok only if no frame read back or sent a processor-drawn
 * picture (the raster, a layer of it, a canvas of its size; records do not count).
 */
export function cardVerdict(frames) {
  const card = (frames || []).filter(Boolean), back = card.filter((f) => f[0] > 0), sent = card.filter((f) => f[1] > 0);
  const why = (list, i) => [...new Set(list.map((f) => f[i]).filter(Boolean))].slice(0, 4).join(', ');
  const line = `${card.length} card frames, ${back.length} with readPixels${back.length && why(back, 3) ? ` (${why(back, 3)})` : ''}, ${sent.length} sending a processor picture${sent.length && why(sent, 2) ? ` (${why(sent, 2)})` : ''}`;
  return { ok: card.length > 0 && !back.length && !sent.length, frames: card.length, readbackFrames: back.length, pictureFrames: sent.length, line };
}
/** The run's pass or fail line for the card: every step that ran on the card, and the totals. */
export function cardSummary(results) {
  const on = results.filter((r) => r.frames && r.frames.card), bad = on.filter((r) => !r.frames.card.ok);
  const sum = (k) => on.reduce((s, r) => s + r.frames.card[k], 0);
  return `CARD ONLY: ${!on.length ? 'NOT RUN' : bad.length ? 'FAIL' : 'PASS'} (${sum('frames')} card frames, ${sum('readbackFrames')} with readPixels, ${sum('pictureFrames')} sending a processor picture)${bad.length ? `; failing steps: ${bad.map((r) => r.id).join(', ')}` : ''}`;
}

/** The whole run as numbers.json: { renderer, viewport, machine, when, steps }. */
export function numbersOf(meta, results) { return { ...meta, steps: results.map((r) => ({ id: r.id, title: r.title, status: r.status, note: r.note || null, wallS: r.wallS, frames: r.frames || null, checks: r.checks || [], shot: r.shot || null })) }; }

/** The README's numbers section from the runs so far (one numbers-<renderer>.json each): a table per renderer, the failing checks and the notes. */
export function reportMarkdown(docs) {
  const out = [];
  for (const d of docs) {
    out.push(`### ${d.renderer === 'gpu' ? 'The card path (`?gpureal=1`, SwiftShader standing in for a card)' : 'The software path (`?renderer=cpu`)'}`, '', `${d.world}, viewport ${d.viewport}, ${d.when}, ${d.machine}.`, '');
    out.push(reportTable(d.steps.map((s) => ({ ...s, frames: s.frames }))), '');
    const bad = d.steps.flatMap((s) => (s.checks || []).filter((c) => !c.ok).map((c) => `- **${s.id}**: ${c.name}: ${c.value} (wanted ${c.expect})`));
    if (bad.length) out.push('Failing checks:', '', ...bad, '');
    const notes = d.steps.filter((s) => s.note).map((s) => `- **${s.id}**: ${s.note}`);
    if (notes.length) out.push(...notes, '');
  }
  return out.join('\n');
}
