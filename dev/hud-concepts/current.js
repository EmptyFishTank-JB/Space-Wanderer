// The game's own HUD (src/flight/hud.js drawHud) over the same frames, fed the same state: the reference the concepts are measured against.
import { drawHud } from '../../src/flight/hud.js';
import { makeCraft } from '../../src/flight/craft.js';
import { stateFor } from './state.js';
import { polysOf, v3 } from './kit.js';

export function draw(ctx, o) {
  const sc = o.scene, S = stateFor(sc), cam = sc.cam;
  const c = makeCraft('ship', cam.p, cam.f, cam.u, { kind: 'star' });
  Object.assign(c, { mode: S.mode, throttle: S.throttle, pips: S.pips.slice(), shield: S.shield, hull: S.hull, fuel: S.fuel, heat: S.heat, cap: S.cap, boostT: 0, boostCD: 0, type: 'kestrel' });
  if (S.mode === 'gravity') { c.sc = S.speedKms; c.scLim = S.speedKms / S.fwd; c.v = [0, 0, 0]; } else c.v = v3.mul(cam.f, S.speedKms);
  const T = S.target;
  const target = T && { p: T.p, name: T.name, kind: T.kind, kindLabel: T.kindLabel, hostile: T.hostile, R: T.R, hull: T.hull, shield: T.shield };
  if (target && T.kind === 'ship') target.view = { holo: { id: `npc:${T.cls}`, polys: polysOf(T.cls) }, b: T.axes, v: { f: v3.norm(v3.sub(T.p, cam.p)), r: cam.r, u: cam.u } };
  const blips = S.contacts.filter((b) => b.kind === 'ship' || b.kind === 'object' || (b.kind === 'station' && S.mode !== 'gravity')).map((b) => ({ p: b.p, kind: b.kind, hostile: b.hostile }));
  const bodies = S.mode === 'gravity' ? S.contacts.filter((b) => ['star', 'planet', 'moon'].includes(b.kind)).map((b) => ({ p: b.p, kind: b.kind, R: 1 })) : [];
  const op = {
    scene: sc.scene, craft: c, cam, nose: { f: cam.f, r: cam.r, u: cam.u }, t: S.t, craftWorld: cam.p, target, blips: S.mode === 'gravity' ? [] : blips, bodies, scBlips: [], marks: [], rocks: [],
    comms: S.comms.map((m) => ({ ...m, age: m.age })), prompts: S.prompts.map((p) => p.replace(/^\[(.)\]/, '$1')), holo: { id: 'own:kestrel', polys: polysOf('kestrel') },
    radarK: S.mode === 'gravity' ? 1 : 8 / S.radarKm, lockKm: S.radarKm, boresight: { x: o.UW / 2 / o.UK, y: o.UH / 2 / o.UK }, hardpoints: S.hardpoints, fireGroup: S.hardpoints ? 'A' : null, kit: S.kit,
    hpGroups: S.hardpoints ? S.groups.map((g) => g.map((w) => ({ k: w.k, txt: w.txt, c: w.c || undefined }))) : null, route: S.route, toast: S.toast, wanted: S.id === 'combat', nightVision: false,
    jump: S.jump && S.mode === 'gravity' ? { dir: S.jump.dir, aligned: false, name: S.jump.name } : null,
  };
  c.jumpTo = S.jump ? { name: S.jump.name } : null;
  drawHud(ctx, op);
}
