// A job inside a site, on foot: the site (src/walk/site.js) walked as any other
// place, the fight (src/walk/fight.js) stepped with every frame. This turns
// the fight's events into what you see and hear (tracers and muzzle flashes,
// blasts, the guards' shouts, the klaxon, being hit), offers what E does here
// (a keycard or the bypass at a locked door, searching the fallen, the job's
// own thing, the keycard locker, the alarm panel, the caches, the lock out),
// takes the weapon's buttons, and draws the HUD: health and shield, the
// weapon and its rounds, the grenades, the job and how it stands, who's wary
// of you and from where, and the weapon in your hand.
import { armSite, OPS } from '../walk/site.js';
import { makeFight, stepFight, fire, reload, nextArm, nextThrown, throwNade, useMedkit, loot, takeCache, doGoal, canLeave, silenceAlarm, unlock, lockNeeds, wariness, endFight, clearLine, ARMS, THROWN, HOLD, HP } from '../walk/fight.js';
import { doorNear } from '../walk/world.js';
import { rect, text, textWidth, mix } from '../render/gfx.js';
import { UW, UH, UK } from '../render/ui.js';

const ARM_COLOR = { kinetic: [255, 220, 120], energy: [110, 230, 255], stun: [200, 140, 255] };
const ARM_SOUND = { tack: 'needle', arc: 'arcshot', maul: 'slug', hush: 'stunshot' };
const GOAL_VERB = { item: 'TAKE', terminal: 'SPIKE', reactor: 'PLANT THE CHARGE AT', captive: 'FREE' };

/** The runner: one job at a time. walk: the walk (src/ui/walk.js); sound: the flight's audio; say: a caption. */
export function siteRunner({ walk, sound }) {
  let run = null;
  const now = () => performance.now() / 1000;
  const say = (s, secs = 3) => walk.say(s, secs);
  const play = (name, k = 1, size) => { if (sound && sound.ctx) sound.play(name, { k, size }); };

  /**
   * Into a site: { layout (siteLayout's), kit (yours: what you use comes off it), mission (the job), onEnd (result) }.
   * The result: { how: 'done' | 'abandon' | 'down', seen, alarm, kills, stuns, goal }.
   */
  function start({ layout, kit, mission, onEnd, seed = 1 }) {
    const name = `site:${mission.id}`;
    walk.setPlace(name, layout);
    const here = walk.here, w = here.world;
    if (!w.site) armSite(w, layout);
    const f = makeFight(w, layout, kit, seed);
    const S = layout.site;
    here.walker.place(S.entry.room, S.entry.x, S.entry.y, S.entry.yaw);
    here.walker.crouch = false;
    here.view.fx = [];
    run = { name, f, layout, mission, kit, onEnd, fx: here.view.fx, hurtAt: -9, fireAt: -9, klaxon: 0, downAt: null, bob: 0 };
    walk.hooks.combat = combat; walk.hooks.overlay = overlay; walk.hooks.picture = picture; walk.hooks.frozen = () => !!(run && run.f.me.down);
    say(`${OPS[S.op].name}: ${S.name}. ${OPS[S.op].brief}`, 7);
    return run;
  }
  function finish(how) {
    if (!run) return;
    const r = run, f = r.f;
    endFight(f, r.kit);
    walk.hooks.combat = null; walk.hooks.overlay = null; walk.hooks.picture = null; walk.hooks.frozen = () => false;
    if (walk.here && walk.here.view) walk.here.view.fx = [];
    run = null;
    r.onEnd({ how, seen: f.seen, alarm: f.alarm || f.silenced, kills: f.kills, stuns: f.stuns, goal: f.goal.done || (f.goal.kind === 'captive' && f.goal.follow && how === 'done'), mission: r.mission });
  }
  const here = () => run && walk.place === run.name;
  const lookDir = (wk) => [Math.cos(wk.pitch) * Math.cos(wk.yaw), Math.cos(wk.pitch) * Math.sin(wk.yaw), Math.sin(wk.pitch)];

  // ───── each frame ─────
  function tick(dt) {
    if (!here()) return;
    const f = run.f, wk = walk.here.walker;
    const ev = stepFight(f, dt, { x: wk.x, y: wk.y, z: wk.z, eye: wk.eye, room: wk.room ? wk.room.id : null, crouch: wk.crouch, moving: wk.moving, run: !!wk.running });
    const t = now(), fx = run.fx, me = f.me;
    const dist = (p) => Math.hypot(p[0] - me.x, p[1] - me.y);
    for (const e of ev) {
      if (e.kind === 'shot') {
        const A = ARMS[e.arm] || ARMS.tack;
        // yours from the muzzle (low and to the right of your eye); theirs stop short of your face
        let a = e.from, b = e.to;
        if (e.by === 'me') { const y = wk.yaw; a = [e.from[0] + Math.cos(y) * 0.5 - Math.sin(y) * 0.16, e.from[1] + Math.sin(y) * 0.5 + Math.cos(y) * 0.16, e.from[2] - 0.2]; }
        else { const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), k = Math.max(0, 1 - 1.5 / L); b = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; }
        fx.push({ kind: 'tracer', a, b, t0: t, color: ARM_COLOR[A.kind] });
        if (e.by !== 'me') fx.push({ kind: 'flash', at: e.from, t0: t, color: ARM_COLOR[A.kind] });
        play(ARM_SOUND[e.arm] || 'needle', e.by === 'me' ? 0.8 : Math.max(0.05, 1 - dist(e.from) / 40));
        if (e.by === 'me') run.fireAt = t;
      } else if (e.kind === 'bark') { const g = f.guards.find((q) => q.id === e.g); if (g && dist([g.x, g.y]) < 22) say(`${e.name.split(' ')[0]}: "${e.text}"`, 2.5); }
      else if (e.kind === 'alarm') { say(`ALARM. ${e.text}`, 4); play('klaxon'); }
      else if (e.kind === 'silenced') say('The alarm is off. They\'re still looking.', 3);
      else if (e.kind === 'drop') { play('thud', Math.max(0.1, 1 - dist([f.guards.find((q) => q.id === e.g).x, f.guards.find((q) => q.id === e.g).y]) / 30)); if (e.target) say(`${e.name} is down.`, 3); }
      else if (e.kind === 'hurt') { run.hurtAt = t; play('hurt', 0.8); }
      else if (e.kind === 'boom') { fx.push({ kind: 'boom', at: e.at, r: e.r, t0: t, nade: e.nade, big: e.big, seed: t * 7 }); play('boom', Math.max(0.15, 1 - dist(e.at) / 50), e.big ? 160 : 40); if (dist(e.at) < e.r * 2) run.flashAt = t; }
      else if (e.kind === 'hiss') play('hiss', Math.max(0.08, 1 - dist(e.at) / 30));
      else if (e.kind === 'claw') play('claw');
      else if (e.kind === 'reload') play('reload', 0.7);
      else if (e.kind === 'click') play('click');
      else if (e.kind === 'unlock') play('unlock', 0.8);
      else if (e.kind === 'heal') play('grab');
      else if (e.kind === 'goal') say(e.text, 4);
      else if (e.kind === 'down') { run.downAt = t; say('You\'re down.', 4); }
    }
    // the klaxon, while the alarm's on
    if (f.alarm) { run.klaxon -= dt; if (run.klaxon <= 0) { run.klaxon = 1.6; play('klaxon', 0.5); } }
    // grenades in the air, and old flashes gone
    for (let i = fx.length - 1; i >= 0; i--) if (fx[i].kind === 'nade' || t - fx[i].t0 > 1.4) fx.splice(i, 1);
    for (const n of f.nades) fx.push({ kind: 'nade', at: n.p, t0: t });
    // a while after you're down, it's over
    if (run.downAt != null && t - run.downAt > 2.5) finish('down');
  }

  // ───── the weapon's buttons ─────
  function combat(id) {
    if (!here()) return;
    const f = run.f, wk = walk.here.walker;
    if (f.me.down || wk.busy || walk.holding) return;
    const d = lookDir(wk);
    if (id === 'walk.fire') fire(f, d);
    else if (id === 'walk.reload') reload(f);
    else if (id === 'walk.throw') { if (throwNade(f, d)) play('grab'); else say(`No ${THROWN[f.me.throwSel].name.toLowerCase()}s left`, 2); }
    else if (id === 'walk.arm') say(ARMS[nextArm(f)].name, 1.5);
    else if (id === 'walk.grenade') { const k = nextThrown(f); say(`${THROWN[k].name}: ${f.me.thrown[k] || 0}`, 1.5); }
    else if (id === 'walk.medkit') { if (!useMedkit(f)) say(f.me.medkits ? 'You\'re not hurt' : 'No medkits', 2); }
  }

  // ───── what E does here ─────
  function actions(wk, out) {
    if (!here() || wk.mode !== 'room' || !wk.room) return out;
    const f = run.f, me = f.me, lk = walk.here.view.look;
    if (me.down) return out;
    // a locked door, looked at or beside you
    const d = (lk && lk.kind === 'door' && lk.dist < 2.6 && lk.door) || doorNear(f.world, wk.deck, wk.x, wk.y, wk.yaw);
    if (d && d.locked) {
      const need = lockNeeds(f, d);
      if (need.have) out.push({ key: 'E', label: `KEYCARD: OPEN THE LEVEL-${d.lock} LOCK`, run: () => { unlock(f, d, 'card'); d.wantOpen = true; } });
      else if (need.pick) out.push({ key: 'E', label: `BYPASS THE LEVEL-${d.lock} LOCK`, hold: need.pick, run: () => { unlock(f, d, 'pick'); d.wantOpen = true; say('Lock bypassed', 2); } });
      else out.push({ key: 'E', label: `LOCKED: LEVEL-${d.lock} KEYCARD`, run: () => say(`Locked. A level-${d.lock} keycard opens it: some guards carry them, and there's a locker in the security office. A lock bypass (from an outfitter) forces it.`, 6) });
    }
    // someone: a fallen guard to search (looked at, or lying at your feet ahead), the one you came for
    const ahead = (x, y, r) => { const dx = x - wk.x, dy = y - wk.y, d = Math.hypot(dx, dy); return d < r && (d < 0.6 || (dx * Math.cos(wk.yaw) + dy * Math.sin(wk.yaw)) / d > 0.4); };
    const body = f.guards.find((g) => g.down && !g.looted && g.npc && ahead(g.x, g.y, 2.0));
    const who = lk && lk.kind === 'person' && lk.npc && lk.dist < 2.4 ? lk.npc : body ? body.npc : f.captive && !f.goal.follow && ahead(f.captive.at[0], f.captive.at[1], 2.2) ? f.captive : null;
    if (who) {
      const q = who, g = f.guards.find((x) => x.id === q.guard || x.id === q.id);
      if (g && g.down && !g.looted) out.push({ key: 'E', label: `SEARCH ${g.name.split(' ')[0].toUpperCase()}`, hold: 0.8, run: () => {
        const got = loot(f, g);
        play('grab');
        say([got.card ? `a level-${got.card} keycard` : null, got.ammo ? `${got.ammo} rounds` : null, got.medkit ? 'a medkit' : null].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase()) || 'Nothing of use.', 3);
      } });
      if (q.id === 'captive' && !f.goal.follow) out.push({ key: 'E', label: `FREE ${q.name.split(' ')[0].toUpperCase()}`, hold: HOLD.captive, run: () => say(doGoal(f), 4) });
    }
    // a thing standing here: the job's, the locker, the alarm, a cache
    if (lk && lk.kind === 'prop' && lk.prop && lk.dist < 2.6) {
      const p = lk.prop, gk = f.goal.kind;
      if (p.id === 'goal' && !f.goal.done && !f.goal.planted) {
        const label = gk === 'terminal' ? (f.site.op === 'virus' ? 'UPLOAD THE VIRUS' : f.site.op === 'recorder' ? 'PULL THE FLIGHT RECORDER' : 'SPIKE THE TERMINAL') : gk === 'reactor' ? 'PLANT THE CHARGE' : `TAKE ${p.name.toUpperCase()}`;
        out.push({ key: 'E', label: label.slice(0, 34), hold: HOLD[gk] || 1, run: () => { const s = doGoal(f); if (gk === 'item') p.gone = true; if (gk === 'terminal') p.lit = false; play('grab'); say(s, 4); } });
      } else if (p.id === 'locker' && !p.taken) out.push({ key: 'E', label: 'TAKE THE LEVEL-2 KEYCARD', hold: HOLD.locker, run: () => { p.taken = true; p.lit = false; me.cards = Math.max(me.cards, 2); play('grab'); say('A level-2 keycard: every door here.', 3); } });
      else if (p.id === 'alarm') out.push(f.alarm ? { key: 'E', label: 'SILENCE THE ALARM', hold: HOLD.alarm, run: () => silenceAlarm(f) } : { key: 'E', label: 'ALARM PANEL: QUIET', run: () => say('The alarm is quiet. Keep it that way.', 2) });
      else if (p.id.startsWith('cache') && !p.gone) out.push({ key: 'E', label: `TAKE: ${p.name.toUpperCase()}`, run: () => { const c = f.site.caches[+p.id.slice(5)]; say(takeCache(f, c) || 'Empty.', 3); p.gone = true; play('grab'); } });
    }
    // the way out
    const ex = f.site.exit;
    if (wk.room.id === ex.room && Math.hypot(wk.x - ex.x, wk.y - ex.y) < 1.8) {
      if (canLeave(f)) out.push({ key: 'E', label: f.site.dark ? 'BACK ABOARD: THE JOB\'S DONE' : 'OUT THROUGH THE LOCK: THE JOB\'S DONE', run: () => finish('done') });
      else out.push({ key: 'E', label: 'GIVE UP AND LEAVE', hold: 1.5, run: () => finish('abandon') });
    }
    return out;
  }

  // ───── the HUD ─────
  /** The weapon in your hand, on the picture itself (the walk's view draws it after the interior: on the card before the picture's end, src/walk/render.js m.over). */
  function picture(fb, wk) { if (here()) gun(fb, run.f.me, wk, now()); }
  function overlay(ui, { walker: wk, view, holding, fb }) {
    if (!here()) return;
    const f = run.f, me = f.me, t = now(), W = UW, H = UH, k = UK;
    // the weapon in your hand, in the picture's own pixels
    if (fb) gun(fb, me, wk, t);
    // being hit: red at the edges; a blast close by: white
    if (t - run.hurtAt < 0.3) { const a = 0.35 * (1 - (t - run.hurtAt) / 0.3); rect(ui, [200, 20, 10], 0, 0, W, 6, a); rect(ui, [200, 20, 10], 0, H - 6, W, 6, a); rect(ui, [200, 20, 10], 0, 0, 6, H, a); rect(ui, [200, 20, 10], W - 6, 0, 6, H, a); }
    if (run.flashAt && t - run.flashAt < 0.4) rect(ui, [255, 250, 230], 0, 0, W, H, 0.5 * (1 - (t - run.flashAt) / 0.4));
    if (me.down) { rect(ui, [0, 0, 0], 0, 0, W, H, Math.min(0.8, (t - (run.downAt || t)) * 0.5)); const s = 'YOU\'RE DOWN'; text(ui, s, W / 2 - textWidth(s) / 2, H / 2 - 3, [240, 120, 100]); return; }
    // the job, top right
    const S = f.site, g = f.goal, lines = [`${OPS[S.op].name.toUpperCase()}: ${(g.kind === 'captive' || g.kind === 'target' ? g.name : g.kind === 'item' ? g.name : view.world.rooms[g.room].name).toUpperCase()}`.slice(0, 44)];
    if (g.kind === 'reactor' && g.planted && !g.blown) lines.push(`CHARGE: ${Math.max(0, Math.ceil(g.planted - f.t))} S. GET CLEAR`);
    else if (canLeave(f) || g.done || (g.kind === 'captive' && g.follow)) lines.push('DONE: BACK TO THE LOCK');
    else lines.push(`IN THE ${view.world.rooms[g.room].name.toUpperCase()}`.slice(0, 44));
    lines.push(`${f.alarm ? 'ALARM' : f.silenced ? 'ALARM SILENCED' : f.seen ? 'SEEN' : 'UNSEEN'}${me.cards ? `  KEYCARD ${me.cards}` : ''}`);
    const bw = Math.max(...lines.map(textWidth)) + 6;
    rect(ui, [0, 0, 0], W - bw - 2, 2, bw, lines.length * 7 + 4, 0.55);
    lines.forEach((s, i) => text(ui, s, W - bw + 1, 4 + i * 7, i === 2 && f.alarm ? (Math.sin(t * 8) > 0 ? [255, 90, 70] : [160, 50, 40]) : i ? [170, 190, 180] : [240, 214, 150]));
    // health and shield, the weapon, the grenades: a block on the left, over where what you look at is named
    const cx = Math.round(W / 2), bx = 4, by = H - 72;
    const A = ARMS[me.arm], mag = `${A.short} ${me.mag[me.arm]}/${me.ammo[me.arm]}${f.t < me.reloadUntil ? ' RELOAD' : ''}`;
    const nade = `${THROWN[me.throwSel].short} ${me.thrown[me.throwSel] || 0}  MED ${me.medkits}`;
    const bw2 = Math.max(76, textWidth(mag) + 2, textWidth(nade) + 2);
    rect(ui, [0, 0, 0], bx - 2, by - 2, bw2 + 4, 31, 0.55);
    const bar = (y, v, max, c, label) => { text(ui, label, bx, y - 2, c); rect(ui, [40, 40, 44], bx + 12, y, 64, 3); if (max > 0) rect(ui, c, bx + 12, y, Math.round(64 * Math.max(0, v) / max), 3); };
    if (me.shieldMax) bar(by + 2, me.shield, me.shieldMax, [110, 200, 255], 'SH');
    bar(by + 9, me.hp, HP, me.hp < 30 ? [255, 90, 70] : [130, 230, 150], 'HP');
    text(ui, mag, bx, by + 14, [230, 225, 200]); text(ui, nade, bx, by + 21, [190, 190, 170]);
    // who's wary of you: a mark round the crosshair, toward each, yellow to red; over their heads, ? or !
    const R = view.raster;
    for (const w of wariness(f)) {
      const a = Math.atan2(w.at[1] - me.y, w.at[0] - me.x) - wk.yaw, r = 16, c = w.state === 'alert' ? [255, 70, 50] : mix([240, 220, 90], [255, 120, 40], w.aware);
      const x = cx + Math.sin(a) * r * 1.0, y = H / 2 - Math.cos(a) * r;
      rect(ui, c, Math.round(x) - 1, Math.round(y) - 1, 3, 3, 0.4 + 0.6 * w.aware);
      const gd = f.guards.find((q) => q.id === w.id), head = [gd.x, gd.y, (gd.person ? gd.person.height : 1.8) + 0.3], p = R.project(head);
      if (p && clearLine(f.world, me.eye, head)) { const s = w.state === 'alert' ? '!' : '?'; text(ui, s, Math.round((p.x / R.scale) * k) - 1, Math.round((p.y / R.scale) * k) - 6, c); }
    }
    // holding E at something: how far along
    if (holding) {
      const u = Math.min(1, holding.t / holding.need), y = Math.round(H / 2 + 10);
      rect(ui, [0, 0, 0], cx - 31, y - 1, 62, 5, 0.6); rect(ui, [240, 214, 150], cx - 30, y, Math.round(60 * u), 3);
    }
  }

  /** The weapon in your hand, drawn in the picture's pixels at its bottom right: bobbing as you walk, kicking when it fires. */
  function gun(ctx, me, wk, t) {
    const kick = Math.max(0, 1 - (t - run.fireAt) / 0.09), bob = wk.moving ? Math.sin(wk.bob) : 0;
    const x0 = 214 + Math.round(bob * 2), y0 = 140 + Math.round(Math.abs(bob) * 2 + kick * 4 + (run.f.t < me.reloadUntil ? 14 : 0));
    const R = (c, x, y, w, h) => { ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`; ctx.fillRect(x0 + x, y0 + y, w, h); };
    const glove = [44, 42, 40], dark = [36, 38, 44], mid = [70, 74, 82], hi = [120, 126, 136];
    let tip;
    if (me.arm === 'arc') {
      R(dark, 10, 6, 70, 14); R(mid, 14, 8, 62, 4); R(hi, 16, 8, 58, 1); R([60, 200, 240], 30, 13, 34, 3); R(dark, 70, 2, 30, 8); R(mid, 72, 3, 26, 2); R(glove, 18, 18, 18, 22); R(glove, 52, 18, 14, 12);
      tip = [100, 5];
    } else if (me.arm === 'maul') {
      R([96, 70, 46], 0, 16, 34, 12); R(dark, 26, 8, 60, 12); R(mid, 30, 10, 54, 3); R(dark, 80, 6, 26, 7); R(dark, 80, 13, 26, 5); R(glove, 30, 18, 18, 22); R(glove, 62, 18, 16, 12);
      tip = [106, 9];
    } else if (me.arm === 'hush') {
      R(dark, 36, 12, 50, 13); R(mid, 40, 14, 42, 3); R([170, 110, 240], 84, 14, 8, 8); R([230, 200, 255], 90, 16, 3, 4); R(glove, 44, 22, 18, 20);
      tip = [93, 18];
    } else {
      R(dark, 44, 14, 44, 10); R(mid, 46, 15, 40, 3); R(hi, 48, 15, 36, 1); R(dark, 84, 16, 12, 5); R(glove, 50, 22, 16, 20); R(dark, 54, 22, 8, 12);
      tip = [96, 18];
    }
    if (kick > 0.4) { const c = ARM_COLOR[ARMS[me.arm].kind]; R(c, tip[0], tip[1] - 2, 6, 5); R([255, 255, 230], tip[0] + 1, tip[1] - 1, 3, 3); }
  }

  return { get on() { return !!run; }, get run() { return run; }, start, finish, tick, actions, combat, overlay, here };
}
