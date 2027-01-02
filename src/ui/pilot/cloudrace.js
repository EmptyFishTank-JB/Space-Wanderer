// GAS GIANT CLOUD RACING, the pilot's side (docs/cloud-racing/; the course cloudtrack.js, the race cloudrace.js, its models cloudmesh.js, its HUD cloudhud.js):
// a race entered on an aerostat's board or its racing hub (pilot.js accept), flown in your own ship over the flight as it is. Entered on the pad, the
// docking computer lifts you off; you fly to the start box and hold; the lights; the gates; the finish card; back to the flight. Each step it reads where
// the ship is in the station's frame, carries it along a stream it is in (the air moving it: its position, not its drive), and hands it to the race; the
// race's lightning strikes are laid on the view as the storm's own bolts (render.js this.bolts, drawn by the processor and the card alike, their thunder
// heard), pinned to their columns in the world. Made by cloudRaceOps(pl) (docs/engine/pilot-split.md).
import { v3, rotate } from '../../flight/world3d.js';
import { trackFromSpec } from '../../flight/racetrack.js';
import { aerostatById } from '../../flight/aerostat.js';
import { frameOf, streamAt, gustAt } from '../../flight/cloudtrack.js';
import { newCloudRace, stepCloudRace, nextGate, newGhost, stepGhost, cellsAt, inStrike, standingsOf } from '../../flight/cloudrace.js';
import { gateMeshFor, chargeMesh, chevronMesh } from '../../flight/cloudmesh.js';
import { drawCloudHud } from '../../flight/cloudhud.js';
import { enterRace, finishRace, abandonRace } from '../../flight/racemission.js';
import { splitTo, bestOf, fmtTime } from '../../flight/race.js';
import { leagueOf, leagueLine } from '../../flight/racestandings.js';
import { factionName } from '../../flight/career.js';
import { CLASSES } from '../../flight/padboard.js';
import { growBolt, thunderOf } from '../../flight/lightning.js';
import { FOCAL } from '../../render/celestial.js';
import { UW, UH, UK } from '../../render/ui.js';
import { SpaceRenderer } from '../../flight/render.js';
import { mavisAt } from '../../space/authored.js';

/** How far (km) from the course's line a racer may stray while racing before the race is given up; how long the finish card stays (s). */
const LEAVE_KM = 16, CARD_S = 9;

export function cloudRaceOps(pl) {
  const { profile, sound } = pl;
  let R = null, mission = null, sp = null, F = null, ghost = null, splitT = -9, split = null, msg = null, flashT = 0, doneAt = null, record = false, league = null;
  let noseAt = null; // (the nose's height on the layer that the race's column was laid out by: it steps over the pitch markers there)
  const bolts = []; // (the strikes on the view: each { q (the renderer's bolt), cell })

  const body = () => sp && sp.body;
  /** A point of the station's frame in the world (km) now. */
  const world = (q) => { const b = body(); return v3.add(b.c, rotate(F.toFixed(q), b.axis, b.spin)); };
  const worldDir = (d) => { const b = body(); return v3.norm(rotate(F.dirFixed(d), b.axis, b.spin)); };
  const say = (text, bad = false) => { msg = { text, bad, t: pl.session.t }; };

  /**
   * Enter a cloud race. m: a mission off an aerostat's board ({ kind: 'race', discipline: 'cloud', track: { kind: 'cloud', apId }, fee, practice, rivals... }). opts: { dev (no entry),
   * seed, auto (a stand-in flies the ship round the line: the developer's scripted lap), laps, difficulty }. Returns why not, or null.
   */
  function start(m, opts = {}) {
    const session = pl.session;
    if (!session) return 'No flight to race in';
    if (R) return 'You are racing already';
    const sc = session.scene, track = trackFromSpec(sc, m.track);
    if (!track || !track.cloud) return 'No course could be laid here';
    if (!opts.dev) { const r = enterRace(profile, m); if (!r.ok) return r.why; mission = r.mission; } else mission = null;
    sp = aerostatById(sc, track.apId); F = frameOf(sp);
    R = newCloudRace(track, { name: 'You', rivals: m.rivals, practice: !!m.practice, seed: opts.seed ?? m.id ?? 0, fee: m.fee || 0, venue: m.venue, difficulty: opts.difficulty, laps: opts.laps || undefined });
    R.mission = m;
    ghost = opts.auto ? newGhost(R, 1) : null;
    split = null; splitT = -9; msg = null; doneAt = null; record = false; league = null; bolts.length = 0;
    pl.panel = null;
    // (on the pad: the docking computer lifts you off; the start box is a short way out)
    if (session.ship.mode === 'landed' && !ghost) pl.launchHere();
    pl.comm(`${sp.name} race control`, `${m.practice ? 'Time trial' : 'Race'} on the ${track.name}. Fly to the start box, ${(Math.hypot(track.box.x, track.box.y) / 1000).toFixed(1)} km out, and hold under 90 m/s for the lights.`);
    pl.save();
    return null;
  }
  const active = () => !!R;

  /** The race given up (flown off, landed, left the system): the entry kept, the race gone. */
  function quit(why) {
    if (!R) return;
    if (R.player.finished == null) { const f = abandonRace(profile, mission); pl.comm(`${sp ? sp.name : 'Race'} control`, `${why}. ${f.forfeit ? `The ${f.forfeit.toLocaleString('en-US')} CR entry is kept.` : 'The race is off.'}`); }
    end();
  }
  function end() {
    R = null; mission = null; ghost = null;
    for (const b of bolts) b.q.over = true;
    bolts.length = 0;
    pl.save();
  }

  /** The result: paid, the best time kept, the league counted, said (once, at your line). */
  function settle() {
    const res = finishRace(profile, mission, R), m = R.mission;
    record = !!res.record;
    if (m && m.issuer && m.issuer.faction && !R.practice) league = leagueOf(profile, m.issuer.faction, factionName(m.issuer.faction));
    const who = `${sp.name} race control`;
    if (res.prize > 0) { const cut = pl.earn ? pl.earn(res.prize) : 0; pl.comm(who, `${res.place === 1 ? 'Winner' : res.place === 2 ? 'Second' : 'Third'}: ${res.prize.toLocaleString('en-US')} CR${cut ? ` (${cut} to the crew)` : ''}.${res.record ? ' And a new best time.' : ''}${league ? ` ${league.name} league: ${leagueLine(league)}.` : ''}`); sound.play('gate'); }
    else if (res.dnf) pl.comm(who, 'The field is home: you are given a time out.');
    else if (m && !m.practice) pl.comm(who, `${res.place}th: no purse this time.${res.record ? ' A new best time, though.' : ''}${league ? ` ${league.name} league: ${leagueLine(league)}.` : ''}`);
    else pl.comm(who, `${fmtTime(R.player.finished)}${res.record ? ': a new best time' : ''}.`);
    mission = null;
    pl.save();
  }

  /** A strike on the view: a bolt grown whole (lightning.js), pinned to its column, its stroke now, its thunder by how far it is. */
  function strike(e, k) {
    const sess = pl.session, ship = sess.ship, me = F.toLocal(ship.p), d = Math.hypot(me[0] - e.x, me[1] - e.y) / 1000;
    const st = growBolt({ w: 32, h: 48, eta: 1.15 + 0.6 * ((k * 0.37) % 1), mode: 'down', seed: 9001 + k * 131 + e.cell, maxSteps: 420 });
    const snd = { distKm: Math.max(0.2, d), turn: 0, seed: 77 + k, spanKm: (e.z1 - e.z0) / 1000 };
    const q = { st, rx: -999, ry: -999, cw: 1, ch: 1, doneAt: sess.t, snd, cloudRace: true };
    const rend = pl.renderer;
    (rend.bolts = rend.bolts || []).push(q);
    if (rend.thunder) rend.thunder.push(thunderOf(st, snd)); else rend.thunder = [thunderOf(st, snd)];
    bolts.push({ q, cell: e });
  }
  const sessCam = (cam) => { const b = body(); return rotate(v3.sub(cam.p, b.c), b.axis, -b.spin); }; // (the camera's place, body-fixed km)
  /**
   * Each bolt laid on the view where its column is (the picture's 320-wide units, as the card draws them), from this frame's camera once it is drawn: the next
   * frame draws it there (a frame behind, which a bolt's half second hides; laid out while the frame's models were being gathered it came out a long way off).
   */
  function layBolts(cam) {
    for (let i = bolts.length - 1; i >= 0; i--) {
      const { q, cell } = bolts[i];
      if (q.over || pl.session.t - q.doneAt > 2) { bolts.splice(i, 1); continue; }
      if (!cam) continue;
      // (where the column is across the view: its point level with the eye; its ends up and down the view, an end behind the eye off the view's edge)
      const cs = (z) => { const d = v3.mul(v3.sub(world([cell.x, cell.y, z]), cam.p), 1000); return [v3.dot(d, cam.r), v3.dot(d, cam.u), v3.dot(d, cam.f), v3.len(d)]; };
      const zc = Math.max(cell.z0, Math.min(cell.z1, F.toLocal(sessCam(cam))[2])), C = cs(zc);
      if (C[2] < 40) { q.rx = -999; continue; }
      const A = cs(cell.z1), B = cs(cell.z0), y = (P, off) => (P[2] > 40 ? 90 - (FOCAL * P[1]) / P[2] : off);
      const ya = Math.max(-120, Math.min(300, y(A, -120))), yb = Math.max(-120, Math.min(300, y(B, 300)));
      const dist = Math.max(60, C[3]), wpx = Math.max(4, (FOCAL * 220) / dist), xc = 160 + (FOCAL * C[0]) / C[2]; // (the channel wanders some 220 m either way of its column)
      q.rx = xc - wpx / 2; q.ry = Math.min(ya, yb); q.cw = wpx / q.st.w; q.ch = Math.max(4, Math.abs(yb - ya)) / q.st.h;
      q.snd.distKm = dist / 1000;
    }
  }

  // ───────── a step ─────────
  function step(dt) {
    if (!R) return;
    const sess = pl.session, ship = sess.ship;
    if (!sp || sess.scene !== R.scene0 && R.scene0) { quit('You left the system'); return; }
    R.scene0 = sess.scene;
    if (!ship.fr || ship.fr.kind !== 'spin' || ship.fr.id !== sp.body.id) { if (R.phase !== 'stage' || R.stageT > 20) { quit('You left the course'); return; } }
    // the stand-in flies the ship (the scripted lap), else the stream carries it
    if (ghost) {
      stepGhost(R, ghost, ghost.hold ? 0 : dt); // (hold: the tools' pictures keep the stand-in where they put it)
      if (ghost.hold) ghost.vel = v3.mul(ghost.fwd, ghost.v);
      const f = v3.norm(F.dirFixed(ghost.fwd)), r = v3.norm(v3.cross(sp.u, f)), u = v3.cross(f, r); // (the craft's axes in its own frame, the world's turning one: u = f x r)
      Object.assign(ship, { mode: 'normal', gear: false, dock: null, atSpire: null, dockSpire: null, tubeT: 0, fr: { kind: 'spin', id: sp.body.id }, p: F.toFixed(ghost.p), v: F.dirFixed(ghost.vel).map((x) => x / 1000), throttle: 0.9, f, r, u });
    } else if (ship.mode !== 'landed' && ship.mode !== 'docked' && ship.fr && ship.fr.kind === 'spin') {
      const cur = streamAt(R.track, F.toLocal(ship.p), gustAt(R.t > 0 ? R.t : 0));
      if (cur.k > 0.01) ship.p = v3.add(ship.p, v3.mul(F.dirFixed(cur.v), dt / 1000));
      R.cur = cur;
    }
    const pLoc = F.toLocal(ship.p), vLoc = F.dirLocal(ship.v || [0, 0, 0]).map((x) => x * 1000);
    const evs = stepCloudRace(R, R.freeze ? 0 : dt, { p: pLoc, v: vLoc }); // (freeze: the tools' pictures hold the race's clock)
    for (const e of evs) {
      if (e.type === 'staged') { say(e.inBox ? 'IN THE BOX: THE LIGHTS' : 'THE LIGHTS: GO FOR THE START GATE'); sound.play('ui'); }
      else if (e.type === 'count') sound.play('count');
      else if (e.type === 'go') sound.play('go');
      else if (e.type === 'jumpstart') { say(`JUMP START +${e.penalty} S`, true); sound.play('ui', { k: 0.5 }); }
      else if (e.type === 'gate') { sound.play('ringpass', { k: Math.min(1, v3.len(vLoc) / 260) }); const best = bestOf(profile, R.track.id), d = splitTo(best, R.player); if (d != null) { split = d; splitT = sess.t; } }
      else if (e.type === 'missed') say('MISSED THE GATE: GO BACK THROUGH', true);
      else if (e.type === 'lap') say(`LAP ${fmtTime(e.time)}`);
      else if (e.type === 'strike') strike(e, R.strikes.length);
      else if (e.type === 'struck') { say(`STRUCK BY LIGHTNING +${e.penalty} S`, true); flashT = sess.t; ship.shake = Math.max(ship.shake || 0, 0.7); if (ship.hull !== undefined) ship.hull = Math.max(0.05, ship.hull - 0.02); }
      else if (e.type === 'finish') settle();
      else if (e.type === 'done') doneAt = sess.t;
    }
    // given up: far off the course, or put down on a pad, once the race runs
    if (R.phase === 'run' && R.player.finished == null) {
      const p = R.track.pts[Math.max(0, R.player.si)], off = p ? Math.hypot(pLoc[0] - p.x, pLoc[1] - p.y, pLoc[2] - p.z) / 1000 : 0;
      if (off > LEAVE_KM) { quit('You flew off the course'); return; }
      if (ship.mode === 'landed' || ship.mode === 'docked') { quit('You set down'); return; }
    }
    if (doneAt != null && sess.t - doneAt > CARD_S) end();
  }

  // ───────── the world's models ─────────
  /** The course's models near the eye (from: world km): the gates, the rivals' ships, the cells charging, the streams' chevrons. */
  function models(from) {
    if (!R) return [];
    const out = [], track = R.track, up = worldDir([0, 0, 1]), near = (q, km) => v3.len(v3.sub(q, from)) < km;
    const next = nextGate(R, R.player), nk = next ? next.k : -1, done = R.player.gatesDone, n = track.gates.length;
    for (const g of track.gates) {
      const P = world([g.x, g.y, g.z]);
      if (!near(P, 40)) continue;
      // (its state: the next one, the ones taken this lap, the rest)
      const lapDone = R.player.finished != null || g.k < done % n || (done > 0 && done % n === 0);
      const state = g.k === nk ? 'next' : lapDone ? 'done' : 'later';
      const nL = g.n, uL = v3.norm(v3.sub([0, 0, 1], v3.mul(nL, nL[2]))), rL = v3.cross(uL, nL);
      const anchors = (g.anchors || []).map((a) => { const d = [a[0] - g.x, a[1] - g.y, a[2] - g.z]; return [v3.dot(d, nL), v3.dot(d, rL), v3.dot(d, uL)]; });
      const f = worldDir(nL), u = worldDir(uL), r = v3.cross(u, f);
      out.push({ id: `cloudgate:${g.k}`, polys: gateMeshFor(track, g, state, anchors), polysLabel: `cloudgate:${track.id}:${g.k}:${state}`, p: P, f, r, u, amb: 0.55 });
    }
    for (const r of R.racers) {
      if (r.player) continue;
      const P = world(r.p);
      if (!near(P, 30)) continue;
      const f = worldDir(r.fwd), rr = v3.norm(v3.cross(up, f)), u = v3.cross(f, rr), cls = CLASSES.find((c) => c.id === r.ship) || CLASSES[1];
      out.push({ id: `cloudrival:${r.id}`, mesh: 'npc', cls, p: P, f, r: rr, u, thrust: r.boostT > 0 ? 1 : 0.7, boost: r.boostT > 0, flash: r.slowT > 0 ? 0.5 : 0 });
    }
    if (R.phase === 'run') for (const c of cellsAt(track, R.t)) {
      if (c.phase === 'quiet') continue;
      const C = c.cell, P = world([C.x, C.y, C.z0]);
      if (!near(P, 25)) continue;
      const stepN = c.phase === 'stroke' ? 2 : c.k > 0.66 ? 2 : c.k > 0.33 ? 1 : 0, fw = worldDir([1, 0, 0]);
      out.push({ id: `cloudcell:${c.i}`, polys: chargeMesh(C.z1 - C.z0, stepN), polysLabel: `cloudcell:${Math.round(C.z1 - C.z0)}:${stepN}`, p: P, f: fw, r: v3.cross(up, fw), u: up, amb: 1 });
    }
    for (const S of track.streams) {
      const ab = v3.sub(S.b, S.a), L = v3.len(ab), side = v3.norm(v3.cross(S.dir, [0, 0, 1])), f = worldDir(S.dir), r = v3.cross(up, f);
      for (let s = 0; s <= L; s += 450) {
        for (const k of [-1, 1]) {
          const q = v3.add(v3.add(S.a, v3.mul(ab, s / L)), v3.mul(side, k * S.w * 0.75)), P = world(q);
          if (!near(P, 6)) continue;
          out.push({ id: `cloudchev:${s}:${k}`, polys: chevronMesh(), polysLabel: 'cloudchev', p: P, f, r, u: up, amb: 1 });
        }
      }
    }
    return out;
  }

  // ───────── the HUD ─────────
  /** A point of the station's frame on the UI layer: { x, y, on, ang (its way from the middle, off the screen), d (m) }. */
  function onScreen(cam, q, W, H) {
    const d = v3.mul(v3.sub(world(q), cam.p), 1000), z = v3.dot(d, cam.f), x = v3.dot(d, cam.r), y = v3.dot(d, cam.u), k = (FOCAL * W) / 320;
    const sx = W / 2 + (k * x) / Math.max(1, z), sy = H / 2 - (k * y) / Math.max(1, z);
    return { x: sx, y: sy, on: z > 50 && sx > 8 && sx < W - 8 && sy > 8 && sy < H - 8, ang: Math.atan2(y, x), d: v3.len(d), z, k };
  }
  /** What the HUD draws now. */
  function hudData(cam, W = UW, H = UH) {
    const sess = pl.session, P = R.player, track = R.track, n = track.gates.length, g = nextGate(R, P), t = sess.t;
    const best = bestOf(profile, track.id);
    const h = { phase: R.phase, t: R.phase === 'run' || R.phase === 'done' ? R.t : 0, now: t, practice: R.practice, place: P.place, of: R.racers.length, lap: Math.min(R.laps, P.lap + 1), laps: R.laps, gate: g ? g.k + 1 : n, gates: n,
      finished: P.finished, result: R.result, bestLap: P.bestLap, best: best ? best.total : null, split: t - splitT < 3.5 ? split : null, splitAge: t - splitT, penalty: P.penalty, count: R.phase === 'grid' ? Math.ceil(-R.t) : null, go: R.phase === 'run' && R.t < 1.4,
      msg, flash: flashT ? Math.max(0, 1 - (t - flashT) / 0.35) : 0, record, league, closeIn: doneAt != null ? CARD_S - (t - doneAt) : null, inBox: R.inBox, stageLeft: 150 - R.stageT };
    const B = track.box, me = P.p;
    h.boxDist = Math.hypot(me[0] - B.x, me[1] - B.y, me[2] - B.z);
    if (cam) {
      if (g) { const q = onScreen(cam, [g.x, g.y, g.z], W, H); h.next = { ...q, r: (q.k * g.r) / Math.max(1, q.z) }; const g2 = track.gates[(g.k + 1) % n]; if (R.phase !== 'stage') h.after = onScreen(cam, [g2.x, g2.y, g2.z], W, H); }
      if (R.phase === 'stage') { const q = onScreen(cam, [B.x, B.y, B.z], W, H); h.next = { ...q, r: (q.k * B.r * 0.5) / Math.max(1, q.z) }; }
      h.cells = R.phase === 'run' ? cellsAt(track, R.t).filter((c) => c.phase === 'charge').map((c) => { const C = c.cell, q = onScreen(cam, [C.x, C.y, Math.max(C.z0, Math.min(C.z1, me[2]))], W, H); return q.d < 5000 ? q : null; }).filter(Boolean) : [];
    }
    // the air along your way, and the nearest charging cell
    const v = P.vel || [0, 0, 0], sp0 = v3.len(v), way = sp0 > 20 ? v3.mul(v, 1 / sp0) : g ? g.n : [1, 0, 0], cur = streamAt(track, me, gustAt(Math.max(0, R.t)));
    let nearS = 0;
    if (cur.k < 0.15) for (const dz of [-400, 400]) if (streamAt(track, [me[0], me[1], me[2] + dz]).k > 0.3) nearS = dz > 0 ? 1 : -1;
    h.air = { along: v3.dot(cur.v, way), k: cur.k, climb: cur.k > 0.3, near: nearS };
    if (R.phase === 'run') {
      let w = null;
      for (const c of cellsAt(track, R.t)) { if (c.phase !== 'charge') continue; const C = c.cell, d = Math.hypot(me[0] - C.x, me[1] - C.y); if (d < 2500 && me[2] > C.z0 - 600 && me[2] < C.z1 + 600 && (!w || d < w.d)) w = { d, inside: inStrike(C, me), k: c.k }; }
      h.warn = w;
    }
    // the standings
    h.board = R.racers.slice().sort((a, b) => a.place - b.place).map((r) => ({ place: r.place, name: r.player ? 'YOU' : r.name.split(' ')[0].toUpperCase(), you: r.player }));
    if (P.finished != null) h.standings = standingsOf(R);
    return h;
  }
  /** The HUD over the flight's own (the frame's camera). */
  function hud(ctx, cam) {
    if (!R || !cam) return;
    layBolts(cam);
    const h = hudData(cam, UW, UH), c = pl.session.ship;
    // (where the pitch ladder's markers ride: the nose's line on the layer, as the ship HUD finds it)
    const q = c && !c.launch ? SpaceRenderer.projectPicture(cam, v3.add(pl.W(c).p, v3.mul(pl.W(c).f, 1e5))) : null;
    // (held where it was until the nose is 5 units away from it, so the column doesn't twitch as the chase camera lags a turn: a third down in the chase
    // view, a little lower in the cockpit)
    if (q) { const y = Math.round(q.y * UK); if (noseAt == null || Math.abs(y - noseAt) > 5) noseAt = Math.max(Math.round(UH * 0.2), Math.min(Math.round(UH * 0.6), y)); }
    h.noseY = noseAt ?? Math.round(UH * 0.34);
    drawCloudHud(ctx, h, UW, UH);
  }

  /**
   * The developer's way onto a course (?cloudrace=sagan|huygens on the game's address, main.js; tools/cloud-race-shots.mjs): to Mavis 1102's system if this isn't it, the ship set
   * down on a pad of the aerostat, then the race entered from there with no entry (o.rivals 0: a time trial), and with o.auto a stand-in flying the ship round the line.
   * o: { ap, rivals, auto, seed, laps, mode ('hub': the racing hub open there instead; 'pad': only set down), page }. Returns why not, or null.
   */
  function dev(o = {}) {
    const session = pl.session;
    if (!session) return 'no flight';
    const apId = o.ap || 'sagan';
    let ap = aerostatById(session.scene, apId);
    const sys = o.system || (() => { try { return mavisAt(session.seed, pl.data.space).systemId; } catch { return null; } })(); // (Mavis 1102's system, by default)
    if (!ap && sys && sys !== session.systemId) { pl.arrive({ id: sys }); ap = aerostatById(pl.session.scene, apId); }
    if (!ap) return 'no aerostat here: ?cloudrace=sagan&system=<Mavis 1102\'s system>';
    const sh = pl.session.ship, b = ap.body, pad = ap.pads[0];
    Object.assign(sh, { fr: { kind: 'spin', id: b.id }, p: v3.add(pad.P, v3.mul(ap.u, (sh.spec && sh.spec.clear) || 0.0098)), v: [0, 0, 0], mode: 'landed', gear: true, throttle: 0, atSpire: pad.n, dockSpire: pad.n, spireId: ap.id, tubeT: 1, dock: null });
    const f = v3.norm(v3.sub(pad.P, ap.P)), fh = v3.norm(v3.sub(f, v3.mul(ap.u, v3.dot(f, ap.u))));
    sh.f = fh; sh.u = ap.u; sh.r = v3.cross(ap.u, fh); // (facing out along the pad's arm; u = f x r)
    pl.flying = 'ship'; pl.panel = null; pl.session.inside = false; pl.session.look = null; pl.session.at = `spire:${ap.id}`;
    if (o.mode === 'hub') { pl.hub.open(o.page || 0); return null; } // (the racing hub at the aerostat, as its RACING row opens it)
    if (o.mode === 'pad') return null; // (just set down on its pad: the docked menu and its RACING row)
    const n = o.rivals == null || o.rivals === '' ? 4 : Math.max(0, Math.min(5, Number(o.rivals)));
    const m = { id: `dev:cloud:${apId}`, kind: 'race', variant: 'cloud', discipline: 'cloud', track: { kind: 'cloud', apId, seed: 'course' }, practice: n === 0, fee: 1800, prizes: [0, 0, 0], rivals: n, issuer: { id: `spire:${apId}`, name: ap.name, faction: null }, title: `Dev cloud race: ${ap.name}`, stand: 0 };
    return start(m, { dev: true, seed: o.seed ?? 'dev', auto: !!o.auto, laps: +o.laps || undefined });
  }

  return { start, active, step, models, hud, hudData, dev, quit, get race() { return R; }, get ghost() { return ghost; }, get frame() { return F; }, world };
}
