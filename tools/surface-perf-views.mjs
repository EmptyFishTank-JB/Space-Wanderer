// The views of tools/surface-perf.mjs (docs/engine/surface-perf.md): where each puts the eye, how it moves, and what of the game it runs. Loaded in the page (the
// game's own modules by URL) and in Node (the list only): no Node module in it.
//
// Every view is in the real game (index.html), in the session's own frame: the free camera for the views of a place (it holds the game's clock still but draws the whole
// frame; it drifts along at a walking or low-flying pace so the ground's rings, the plants' cells and the rocks move as they do in play), the Trailglass Beetle driven by the
// keys for the rover, the suit walked by the keys for on foot. The clock is moved on (never back) to a morning at the place: the star a little past 35 degrees up.

/** The views: system ('sol' Sol, 'mavis' the Mavis system: Damian 1020 and Tamsin), what it is, and its kind (cam: the free camera drifting; descent; rover; foot). */
export const VIEWS = {
  orbit: { system: 'sol', kind: 'cam', why: 'Earth from 1,200 km over its day side, looking toward the horizon' },
  forest: { system: 'sol', kind: 'cam', why: 'a temperate forest on Earth (50.5 N, 10 E) from 28 m, drifting at 12 m/s' },
  desert: { system: 'sol', kind: 'cam', why: 'Mars, a desert world, from 25 m, drifting at 12 m/s' },
  moon: { system: 'sol', kind: 'cam', why: 'the Moon\'s craters and rocks from 12 m, drifting at 6 m/s' },
  rover: { system: 'sol', kind: 'rover', why: 'the Trailglass Beetle driven at up to 14 m/s on a weave over dry ground on Earth (chase view)' },
  descent: { system: 'sol', kind: 'descent', why: 'from 100 km to 100 m over 20 s (even in the logarithm of the height) over an Earth coast, looking forward and down' },
  coast: { system: 'mavis', kind: 'cam', why: 'Damian 1020\'s coast (Tideglass reef and its lagoon) from 30 m, drifting at 8 m/s toward it' },
  storm: { system: 'mavis', kind: 'cam', why: 'Blackwater, Damian 1020\'s squall, from 900 m inside its reach, looking into it, drifting at 40 m/s' },
  city: { system: 'mavis', kind: 'cam', why: 'Port Merrow on Tamsin by day, along a street at 40 m, drifting at 15 m/s: its buildings, streets, traffic and people' },
  foot: { system: 'mavis', kind: 'foot', why: 'on foot in Port Merrow by day, walking along a street' },
};
export const SYSTEMS = { sol: 'real:sol', mavis: 'mw1:-1.0.0.11' };
/** The descent's heights (km) and length (s). */
export const DESCENT = { fromKm: 100, toKm: 0.1, seconds: 20 };
/** The eye's pitch down (rad) by height (km) on the descent: high up it looks out over the coast, low down along it (tools/near-descent.mjs's table). */
const PITCHES = [[300, 0.62], [100, 0.5], [20, 0.38], [2, 0.26], [0.03, 0.06], [0.002, 0.05]];
export const pitchAt = (km) => { for (let i = 0; i < PITCHES.length - 1; i++) { const [a, pa] = PITCHES[i], [b, pb] = PITCHES[i + 1]; if (km <= a && km >= b) { const t = Math.log(a / km) / Math.log(a / b); return pa + (pb - pa) * t; } } return km > 300 ? 0.62 : 0.05; };
export const descentKm = (t) => DESCENT.fromKm * (DESCENT.toKm / DESCENT.fromKm) ** Math.min(1, Math.max(0, t / DESCENT.seconds));

// ───────── in the page ─────────
const D2R = Math.PI / 180;
let M = null;
async function mods() {
  if (M) return M;
  const [W, C, D, K] = await Promise.all([import('/src/flight/world3d.js'), import('/src/flight/craft.js'), import('/src/flight/divedev.js'), import('/src/flight/coast.js')]);
  return (M = { W, C, D, K, V: W.v3 });
}
const ground = (body, n) => { const h = M.W.relief(body, n); return body.seas ? Math.max(0, h) : h; };
/** A unit tangent at n pointing along a compass bearing (degrees from the body's north). */
function bearing(body, n, deg) {
  const V = M.V, axis = body.basis ? body.basis[2] : [0, 0, 1], east = V.norm(V.cross(axis, n)), north = V.cross(n, east);
  return V.norm(V.add(V.mul(north, Math.cos(deg * D2R)), V.mul(east, Math.sin(deg * D2R))));
}
const along = (body, n, t, km) => { const a = km / body.R, V = M.V; return V.norm(V.add(V.mul(n, Math.cos(a)), V.mul(t, Math.sin(a)))); };

/** The free camera at body-fixed n, upKm over the ground, looking along tangent t pitched `pitch` rad down; the ship kept just behind it (the camera's reach). */
function putCam(body, n, t, upKm, pitch) {
  const { W, V } = M, pl = window.__pilot, s = pl.session, sh = s.ship;
  if (!s.fcam) pl.enterFreeCam();
  const fc = s.fcam, P = V.mul(n, body.R + ground(body, n) + upKm);
  const tt = V.norm(V.sub(t, V.mul(n, V.dot(t, n)))), f = V.norm(V.add(V.mul(tt, Math.cos(pitch)), V.mul(n, -Math.sin(pitch)))), r = V.norm(V.cross(f, n)), u = V.cross(r, f);
  const wp = (b) => V.add(body.c, W.fromBody(body, b)), wd = (b) => W.fromBody(body, b);
  fc.p = wp(P); fc.f = wd(f); fc.u = wd(u); fc.r = wd(r); fc.v = [0, 0, 0]; fc.hud = false; fc.note = null; fc.lock = true; fc.attach = 'world'; fc.rel = null;
  s.look = null; sh.dock = null; sh.atSpire = null; sh.fr = { kind: 'spin', id: body.id }; sh.gear = false; sh.v = [0, 0, 0]; sh.throttle = 0; sh.mode = 'normal'; sh.flash = 0;
  sh.p = V.add(P, V.mul(f, -0.6));
}
/** The clock on to a morning at n (the star past 35 degrees and climbing: divedev.js morningAt). */
const morning = (body, n) => { const P = Math.abs(body.period || body.rotS || 86400); return M.D.morningAt(window.__pilot.session, body, n, Math.max(240, P / 720), Math.max(6 * 86400, P * 1.1)); };

/** A dry, sunlit, gently rolling site with land 1.5 km round (tools/drive-profile.mjs's choice), or null. */
function drySite(body) {
  const { W, V } = M;
  const flatEnough = (n, lim) => {
    if (W.wetAt(body, n)) return false;
    const h0 = W.relief(body, n), east = V.norm(V.cross(body.basis ? body.basis[2] : [0, 0, 1], n)), north = V.cross(n, east);
    for (const [d, l] of [[0.06, lim], [0.15, lim * 2]]) for (let a = 0; a < 8; a++) { const t = V.add(V.mul(east, Math.cos(a * 0.785)), V.mul(north, Math.sin(a * 0.785))), q = V.norm(V.add(n, V.mul(t, d / body.R))); if (W.wetAt(body, q) || Math.abs(W.relief(body, q) - h0) > l) return false; }
    let lo = h0, hi = h0;
    for (const d of [0.5, 1, 1.5]) for (let a = 0; a < 8; a++) { const t = V.add(V.mul(east, Math.cos(a * 0.785)), V.mul(north, Math.sin(a * 0.785))), q = V.norm(V.add(n, V.mul(t, d / body.R))); if (W.wetAt(body, q)) return false; const h = W.relief(body, q); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    return hi - lo > 0.012;
  };
  for (const lim of [0.004, 0.008]) for (const lat of [0.6, 0.5, 0.7, 0.4, 0.3, 0.2, 0.1, -0.1, -0.3, -0.5]) for (let k = 0; k < 720; k++) {
    const n = W.atLatLon(body, lat, (k / 720) * 2 * Math.PI);
    if (W.relief(body, n) > 0.05 && W.relief(body, n) < 2 && flatEnough(n, lim)) return n;
  }
  return null;
}
/** A dry spot 9 km in from a coast, and the bearing out to sea (tools/near-descent.mjs's search), or null. */
function coastSpot(body) {
  const { W, V } = M;
  const mv = (n, t, d) => along(body, n, t, d);
  for (let li = 0; li < 9; li++) for (let k = 0; k < 360; k++) {
    const lat = [0.35, 0.2, 0.5, 0.05, -0.15, 0.7, -0.35, 0.85, -0.55][li], n = W.atLatLon(body, lat, (k / 360) * 2 * Math.PI);
    if (W.wetAt(body, n)) continue;
    const east = V.norm(V.cross(body.basis ? body.basis[2] : [0, 0, 1], n));
    for (let a = 0; a < 8; a++) {
      const t = V.norm(V.add(V.mul(east, Math.cos(a * 0.785)), V.mul(V.cross(n, east), Math.sin(a * 0.785))));
      if (!W.wetAt(body, mv(n, t, 40))) continue;
      let lo = 0, hi = 40; for (let q = 0; q < 14; q++) { const m = (lo + hi) / 2; if (W.wetAt(body, mv(n, t, m))) hi = m; else lo = m; }
      if (lo < 12) continue;
      const spot = mv(n, t, lo - 9); if (W.wetAt(body, spot)) continue;
      return { n: spot, t: V.norm(V.sub(t, V.mul(spot, V.dot(t, spot)))) };
    }
  }
  return null;
}

/** The state a view's motion reads each frame (set by setup). */
const live = { name: null, t0: 0, step: null, frames: 0, f0: 0, virtual: false };
/** Seconds along the view's path: the clock's, or (virtual, on a software card whose frames are a second long) the frames since its start at 60 a second, so a frame moves the eye as far as a player's frame does. */
const elapsed = () => (live.virtual ? (live.frames - live.f0) / (live.descent ? DESCENT_VFPS : 60) : (performance.now() - live.t0) / 1000);
/** The descent's virtual frames a second (its 20 s would be 1,200 frames of a software card at 60). */
export const DESCENT_VFPS = 20;
/** Virtual time on or off (tools/surface-perf.mjs: on unless --realgpu or --realtime). */
export function virtualTime(on) { live.virtual = !!on; }
const keys = () => window.__pilot.keys;
const press = (want) => { const K = keys(); for (const k of ['w', 'a', 's', 'd']) { if (want.includes(k)) K.add(k); else K.delete(k); } };

/** A drifting free camera: from n along t at `mps`, upKm over the ground, pitched down `pitch`. */
function drift(body, n0, t0v, upKm, pitch, mps) {
  return (el) => { const n = along(body, n0, t0v, (mps * el) / 1000), V = M.V, t = V.norm(V.sub(t0v, V.mul(n, V.dot(t0v, n)))); putCam(body, n, t, upKm, pitch); };
}

/** Set a view up (the game's own state moved there). Returns a note for the report. */
export async function setup(name) {
  await mods();
  const { W, C, K, V } = M, pl = window.__pilot, s = pl.session, sc = s.scene;
  s.noEncounters = true;
  press([]);
  if (!pl.flying || (pl.flying === 'ship' && (s.ship.dock || s.inside))) pl.devOcean({ mode: 'ground' }); // (out of the dock, flying: the free camera, the landing and the lift need it)
  if (s.suit && name !== 'foot') { try { pl.takeHelm && pl.takeHelm(); } catch { /* fine */ } }
  if (pl.flying === 'rover' && name !== 'rover') { /* (left out: the rover view runs last in its system) */ }
  live.name = name; live.step = null;
  const sys = (id) => sc.byId[id];
  let note = '';
  if (name === 'orbit') {
    const body = sys('earth'), n = W.atLatLon(body, 20 * D2R, 0); morning(body, n);
    const t = bearing(body, n, 60);
    live.step = drift(body, n, t, 1200, 0.75, 3000); note = 'earth 20N 0E';
  } else if (name === 'forest') {
    const body = sys('earth'), n = W.atLatLon(body, 50.5 * D2R, 10 * D2R); morning(body, n);
    live.step = drift(body, n, bearing(body, n, 70), 0.028, 0.08, 12); note = 'earth 50.5N 10E';
  } else if (name === 'desert') {
    const body = sys('mars'), n = W.atLatLon(body, 0.2, 0.6); morning(body, n);
    live.step = drift(body, n, bearing(body, n, 40), 0.025, 0.07, 12); note = 'mars 0.2 0.6 rad';
  } else if (name === 'moon') {
    const body = sys('luna'), n = W.atLatLon(body, -0.3, 0.4); morning(body, n);
    live.step = drift(body, n, bearing(body, n, 40), 0.012, 0.09, 6); note = 'luna -0.3 0.4 rad';
  } else if (name === 'descent') {
    const body = sys('earth'), c = coastSpot(body);
    if (!c) return 'no coast found';
    morning(body, c.n);
    // (the eye a glide of 1.5 heights back of the spot, looking along the bearing out to sea, pitched by height: tools/near-descent.mjs's path)
    const at = (km) => { const ang = Math.min(0.2, (km * 1.5) / body.R), ne = V.norm(V.add(V.mul(c.n, Math.cos(ang)), V.mul(c.t, -Math.sin(ang)))); putCam(body, ne, c.t, km, pitchAt(km)); };
    live.step = (el) => at(descentKm(el));
    note = 'earth coast';
  } else if (name === 'coast') {
    const body = sys('p4d');
    const n = K.coastToBody(body, 400, -1500), home = K.coastToBody(body, 0, -150); morning(body, n);
    const t = V.norm(V.sub(home, V.mul(n, V.dot(home, n))));
    live.step = drift(body, n, t, 0.03, 0.06, 8); note = 'damian coast';
  } else if (name === 'storm') {
    const body = sys('p4d'), B = K.BLACKWATER;
    const n = K.coastToBody(body, B.x, B.y - 16000), mid = K.coastToBody(body, B.x, B.y); morning(body, n);
    const t = V.norm(V.sub(mid, V.mul(n, V.dot(mid, n))));
    live.step = drift(body, n, t, 0.9, 0.05, 40); note = 'blackwater';
  } else if (name === 'city' || name === 'foot') {
    const body = sys('pw'), site = sc.bases.find((x) => x.city);
    if (!site) return 'no city';
    const P0 = V.mul(site.nb, body.R + site.h), at = (x, y, z) => V.add(P0, V.mul(V.add(V.add(V.mul(site.f, x), V.mul(site.r, y)), V.mul(site.nb, z)), 0.001));
    const n = V.norm(at(-300, 48, 0)); morning(body, n);
    if (name === 'city') { live.step = drift(body, n, site.f, 0.04, 0.05, 15); note = 'port merrow street'; }
    else {
      if (s.fcam) pl.leaveFreeCam();
      const sh = s.ship, nS = V.norm(at(-60, 48, 0));
      sh.dock = null; sh.atSpire = null; sh.v = [0, 0, 0]; sh.gear = true; sh.fr = { kind: 'spin', id: body.id };
      C.placeOnGround(sc, sh, body.id, nS, site.f); sh.mode = 'landed';
      pl.goOutside();
      live.walkSide = 1;
      live.step = (el) => { if (pl.flying !== 'suit') return; const ph = Math.floor(el / 6) % 2; press(ph ? ['w', 'd'] : ['w', 'a']); };
      note = `port merrow on foot (${pl.flying})`;
    }
  } else if (name === 'rover') {
    const body = sys('earth'), n = drySite(body);
    if (!n) return 'no dry site';
    if (s.fcam) pl.leaveFreeCam();
    morning(body, n);
    const sh = s.ship, east = V.norm(V.cross(body.basis[2], n)), head = V.norm(V.cross(n, east));
    sh.dock = null; sh.atSpire = null; sh.fr = { kind: 'spin', id: body.id }; sh.gear = true; C.placeOnGround(sc, sh, body.id, n, head); sh.v = [0, 0, 0]; sh.mode = 'landed';
    pl.dev.boardRover();
    const R = { stuck: 0, back: 0 };
    live.step = (el) => {
      const r = s.rover; if (pl.flying !== 'rover' || !r) return;
      const sp = Math.abs(r.speedRover || 0) * 1000;
      if (el < R.back) { press(['s', 'a']); return; }
      if (sp < 0.4 && el > 3) { R.stuck = R.stuck || el; if (el - R.stuck > 2.5) { R.back = el + 2.5; R.stuck = 0; } } else R.stuck = 0;
      const turn = Math.sin((el / 14) * 2 * Math.PI);
      press(sp < 14 ? (turn > 0.3 ? ['w', 'd'] : turn < -0.3 ? ['w', 'a'] : ['w']) : (turn > 0.3 ? ['d'] : turn < -0.3 ? ['a'] : []));
    };
    note = 'earth dry site';
  } else return `unknown view ${name}`;
  live.t0 = performance.now(); live.f0 = live.frames; live.held = null; live.paused = false; live.descent = VIEWS[name].kind === 'descent';
  if (!live.raf) {
    live.raf = true;
    const tick = () => { try { live.frames++; if (live.step && !live.paused) live.step(live.held != null ? live.held : elapsed()); } catch (e) { live.err = String(e && e.message); } requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }
  if (live.step) live.step(0);
  return note;
}
/** The view's motion restarted from its start (the descent: held at its first height until `start()`). */
export function restart() { live.t0 = performance.now(); live.f0 = live.frames; }
export function pause(on) { live.paused = !!on; if (on) press([]); }
/** The motion held at `el` seconds along its path (a still picture), or let go again (null: it goes on from where the clock says). */
export function hold(el) { live.held = el == null ? null : el; live.paused = false; }
/**
 * The worlds made ready where the eye is now (world-prep.js prepTick until nothing is pending, the page let breathe between: tools/drive-profile.mjs's way), as a session that came down from
 * orbit over minutes has them. Returns { ms, pending }.
 */
export async function settle(maxMs = 90000) {
  const WP = await import('/src/flight/world-prep.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, t0 = performance.now();
  const eye = () => (s.fcam ? s.fcam.p : C.toWorld(s.scene, (s[pl.flying] || s.ship).fr, (s[pl.flying] || s.ship).p));
  let r = null, best = Infinity, still = 0;
  do {
    const t1 = performance.now();
    do { r = WP.prepTick(s.scene, eye(), 0, { targetId: s.target, budgetMs: 60 }); } while (r.pending && performance.now() - t1 < 250);
    if (r.pending < best) { best = r.pending; still = 0; } else still++;
    await new Promise((ok) => setTimeout(ok, 0));
  } while (r.pending && still < 60 && performance.now() - t0 < maxMs);
  return { ms: Math.round(performance.now() - t0), pending: r.pending };
}
export const state = () => ({ name: live.name, err: live.err || null, flying: window.__pilot.flying, el: elapsed(), virtual: live.virtual });
