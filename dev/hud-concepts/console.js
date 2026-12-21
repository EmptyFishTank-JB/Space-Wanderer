// Concept A, CONSOLE: the instruments live on the cockpit's console under the canopy (diegetic, as the dashboard is now, refined): a steel band with bays,
// each instrument on its own screen or gauge, a row of annunciator lamps on its lip, and a slim canopy rail across the top. The sky above stays clear but for the
// world markers. Contextual flyouts (comms, mission, cargo) stand on the console's lip and go when they have nothing to say. At 1080p the console grows two
// outer bays (modules; mission, cargo and environment).
import * as K from './kit.js';
import { stateFor } from './state.js';
const { C, rect, text, tw, line, px, clamp01 } = K;

const STEEL = [74, 70, 64], EDGE = C.orange, GLASS = [10, 8, 6];
const lowCol = (v, lo, c) => (v < lo ? C.red : c);

export function draw(ctx, o) {
  const S = stateFor(o.scene), W = o.UW, H = o.UH, big = H >= 240, cm = Math.round(W / 2), ch = big ? 56 : 44, y0 = H - ch, t = K.NOW;
  const hw = Math.min(W / 2 - 4, big ? 226 : 156), L0 = cm - 156;
  const dim = o.hold ? 0.4 : 1; // (a hold menu up: the canopy's markers dim, the console stays)
  // ── the canopy rail: mode, place, route ──
  const [mw, mc] = K.modeWord(S);
  const grad = ctx.createLinearGradient(0, 0, 0, 14); grad.addColorStop(0, 'rgba(6,6,8,0.72)'); grad.addColorStop(1, 'rgba(6,6,8,0)');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, 14);
  rect(ctx, STEEL, 0, 0, W, 1, 0.5);
  text(ctx, mw, 6, 3, mc); text(ctx, `· ${S.where}`, 6 + tw(mw) + 4, 3, C.dim);
  const mid = S.id === 'cruise' ? `ETA ${K.fmtEta(S.target.eta)}` : S.clock;
  K.ctext(ctx, mid, cm, 3, C.dim);
  if (S.route) K.rtext(ctx, `ROUTE: ${S.route.left} JUMPS TO ${S.route.name}`, W - 6, 3, C.blue, 0.9);
  // ── what reads off the nose, and the markers ──
  ctx.save(); ctx.globalAlpha = dim;
  if (S.mode === 'gravity') K.cruiseTicks(ctx, W, y0, [255, 140, 40], 1, cm, Math.round(y0 / 2 + 6));
  K.markers(ctx, S, o, { col: C.amber, hostCol: C.red, bracket: 'corner', tag: 'side', hostiles: true, friends: true });
  K.nose(ctx, S, o);
  ctx.restore();
  // a threat on your tail: a wedge on the canopy rim, pulsing, with who and what
  for (const th of S.threats) {
    const a = K.threatAngle(th.v), rx = W / 2 - 10, ry = Math.min(H / 2 - 12, y0 - H / 2 - 6), al = K.pulse(t, 2.2);
    const r = K.threatRim(ctx, W, H, a, rx, ry, C.red, al, 5);
    const lab = `${th.name} ${th.kind}`; K.btext(ctx, lab, Math.round(Math.min(W - tw(lab) - 4, Math.max(4, r.x - tw(lab) / 2))), Math.round(r.y - 12), C.red, al);
  }
  if (S.hits.length) for (let i = 0; i < 5; i++) rect(ctx, [255, 70, 50], i * 2, 14, 2, y0 - 14, 0.07 * (1 - i / 5)); // (a hit on the port side: the canopy's edge)
  // ── the console ──
  ctx.fillStyle = (() => { const g = ctx.createLinearGradient(0, y0, 0, H); g.addColorStop(0, 'rgba(34,30,26,0.94)'); g.addColorStop(1, 'rgba(12,10,8,0.97)'); return g; })();
  ctx.beginPath(); ctx.moveTo(cm - hw, H); ctx.lineTo(cm - hw + 10, y0 + 8); ctx.lineTo(cm - hw + 18, y0); ctx.lineTo(cm + hw - 18, y0); ctx.lineTo(cm + hw - 10, y0 + 8); ctx.lineTo(cm + hw, H); ctx.closePath(); ctx.fill();
  rect(ctx, EDGE, cm - hw + 18, y0, 2 * hw - 36, 1, 0.7); rect(ctx, C.ink, cm - hw + 18, y0 + 1, 2 * hw - 36, 1, 0.5);
  line(ctx, EDGE, cm - hw + 10, y0 + 8, cm - hw + 18, y0, 0.6); line(ctx, EDGE, cm + hw - 10, y0 + 8, cm + hw - 18, y0, 0.6);
  for (const sx of [cm - hw + 3, cm + hw - 3]) for (const sy of [y0 + 14, H - 5]) px(ctx, STEEL, sx, sy, 0.9); // (rivets)
  const seam = (x) => { rect(ctx, STEEL, x, y0 + 3, 1, ch - 6, 0.4); rect(ctx, C.ink, x + 1, y0 + 3, 1, ch - 6, 0.5); };
  // ── left wing: your ship, its vitals, the power distributor ──
  const wl = L0 + 6, wy = y0 + 4;
  rect(ctx, GLASS, wl, wy, 40, ch - 8, 0.85); rect(ctx, EDGE, wl, wy, 40, 1, 0.35);
  K.ownHolo(ctx, S.shipCls, wl + 2, wy + 3, 36, 22, [120, 200, 255]);
  // (the shield as a ring about the hologram filling clockwise from the top; the hull as a band under it)
  K.arcGauge(ctx, wl + 20, wy + 14, 19, 12, -Math.PI / 2, Math.PI * 1.5, S.shield, C.blue, 1, 0.12);
  const hc = S.hull < 0.3 ? C.red : S.hull < 0.6 ? C.amber : C.green;
  K.hbar(ctx, wl + 3, wy + 29, 34, 2, S.hull, hc);
  text(ctx, `S${Math.min(99, Math.round(S.shield * 100))}`, wl + 3, wy + 34, lowCol(S.shield, 0.25, C.blue), 0.95);
  K.rtext(ctx, `H${Math.min(99, Math.round(S.hull * 100))}`, wl + 37, wy + 34, hc, 0.95);
  seam(L0 + 49);
  // heat, fuel, guns: three LED columns
  [['HT', S.heat, S.heat > 0.75 ? C.red : [255, 190, 110], 0], ['FL', S.fuel, S.fuel < 0.2 ? C.red : [255, 170, 80], 1], ['GN', S.cap, C.amber, 2]].forEach(([lab, v, col, i]) => {
    const x = L0 + 53 + i * 11;
    { const n = String(Math.min(99, Math.round(v * 100))); text(ctx, n, x + (n.length > 1 ? 0 : 2), y0 + 5, C.dim, 0.9); }
    K.ledBar(ctx, x, y0 + 12, 8, 6, 3, v, col); text(ctx, lab, x - 1, H - 8, C.dim);
  });
  seam(L0 + 87);
  S.pips.forEach((p, i) => { const x = L0 + 91 + i * 10; K.pipCol(ctx, x, H - 13, 8, p, [C.blue, C.amber, C.red][i], 4, 1); text(ctx, ['SY', 'EN', 'WP'][i], x, H - 8, C.dim); });
  // ── the throttle lever: a slot, the speed in it, the handle where it's set, the safe band beside it ──
  const tx = L0 + 122, ty = y0 + 8, th = ch - 18;
  rect(ctx, GLASS, tx - 2, ty - 2, 9, th + 4, 0.9); rect(ctx, STEEL, tx + 2, ty, 1, th, 0.8);
  const yAt = (v) => Math.round(ty + th - th * clamp01(v / 1.1));
  rect(ctx, S.mode === 'gravity' ? C.blue : [255, 190, 110], tx + 2, yAt(S.fwd), 1, ty + th - yAt(S.fwd), 1);
  rect(ctx, C.blue, tx - 1, yAt(S.zone[1]), 1, Math.max(1, yAt(S.zone[0]) - yAt(S.zone[1])), 0.9);
  rect(ctx, C.ink, tx - 1, yAt(S.throttle) - 1, 7, 3, 0.9); rect(ctx, [255, 255, 255], tx - 1, yAt(S.throttle), 7, 1, 0.95);
  // ── the middle: the radar scope on its own glass, the speed on a plate over it ──
  rect(ctx, GLASS, cm - 38, y0 + 4, 76, ch - 6, 0.5);
  K.radar(ctx, S, cm, H - 20, 33, 12, { ring: EDGE, back: [30, 14, 0], ba: 0.55 });
  const sp = K.fmtSpeed(S.speedKms), sw = tw(sp) + 8, sc = S.mode === 'gravity' ? C.blue : [255, 190, 110];
  rect(ctx, GLASS, cm - sw / 2, y0 - 8, sw, 9, 0.9); rect(ctx, EDGE, cm - sw / 2, y0 - 8, sw, 1, 0.6);
  K.ctext(ctx, sp, cm, y0 - 6, sc);
  if (S.boostCool > 0) rect(ctx, C.amber, cm - 10, y0 - 1, Math.round(20 * (1 - S.boostCool)), 1, 0.8);
  // ── right wing: the target on its glass ──
  const rx0 = L0 + 198, rw = 114;
  rect(ctx, GLASS, rx0, wy, rw, ch - 8, 0.85); rect(ctx, S.target && S.target.hostile ? C.red : EDGE, rx0, wy, rw, 1, 0.5);
  seam(L0 + 193);
  const T = S.target;
  if (T) {
    const tc = T.hostile ? C.red : C.amber;
    if (T.kind === 'ship') K.shipHolo(ctx, T.cls, T.axes, S.me, T.p, rx0 + 3, wy + 3, 40, 24, [255, 150, 120]);
    else K.targetHolo(ctx, S, rx0 + 3, wy + 3, 40, 24, tc);
    const lx = rx0 + 46;
    text(ctx, T.name.toUpperCase().slice(0, 17), lx, wy + 3, tc);
    text(ctx, (T.kindLabel || '').slice(0, 17), lx, wy + 10, C.dim);
    text(ctx, K.fmtDist(T.d), lx, wy + 17, C.ice); if (T.closing > 0) text(ctx, K.fmtEta(T.d / T.closing), lx + tw(K.fmtDist(T.d)) + 4, wy + 17, C.blue);
    if (T.hull !== undefined) { text(ctx, 'SH', lx, wy + 25, C.dim); K.hbar(ctx, lx + 10, wy + 26, 24, 2, T.shield, C.blue); text(ctx, 'HL', lx + 38, wy + 25, C.dim); K.hbar(ctx, lx + 48, wy + 26, 16, 2, T.hull, T.hull < 0.3 ? C.red : C.green); }
    // (the target's pointer: where it lies off the nose, a dot in a ring)
    const dd = v3n(T.p, S.cam), cx = rx0 + 8, cy = wy + 33, dx = dd.x, dy = -dd.y;
    pxRing(ctx, cx, cy, 5); const l2 = Math.hypot(dx, dy) || 1, kk = dd.z > 0 ? 1 : 1 / l2; rect(ctx, tc, Math.round(cx + dx * kk * 4) - 1, Math.round(cy + dy * kk * 4) - 1, 3, 3, dd.z > 0 ? 1 : 0.6);
    text(ctx, T.hostile ? 'HOSTILE' : T.kind === 'station' ? 'PORT' : T.kind === 'planet' ? 'WORLD' : '', lx, wy + 33, T.hostile ? C.red : C.dim);
  } else text(ctx, 'NO TARGET', rx0 + 8, wy + 16, C.dim);
  // ── the lamps on the console's lip ──
  const lamp = (x, w, lab, on, col) => { rect(ctx, GLASS, x, y0 - 8, w, 7, 0.88); rect(ctx, on ? col : STEEL, x, y0 - 8, w, 1, on ? 0.9 : 0.5); if (on) rect(ctx, col, x + 1, y0 - 7, w - 2, 5, 0.22); text(ctx, lab, x + Math.round((w - tw(lab)) / 2), y0 - 6, on ? col : C.dim, on ? 1 : 0.55); };
  const lx0 = L0 + 8;
  [['MASS', S.mass, C.cyan], ['GEAR', S.gear, C.amber], ['SCOOP', S.scoop, C.amber], ['LAMP', S.lights, C.amber], ['FA', !S.faOff, C.green]].reduce((x, [l, on, c]) => { const w = tw(l) + 6; lamp(x, w, l, on, c); return x + w + 1; }, lx0);
  [['HARD', !!S.hardpoints, C.amber], ['WANT', S.id === 'combat', C.red], ['DOCK PC', S.id === 'flight', C.blue]].reduceRight((x, [l, on, c]) => { const w = tw(l) + 6; lamp(x - w, w, l, on, c); return x - w - 1; }, L0 + 310);
  if (S.heat > 0.6 && S.heat <= 0.75) { /* the HT column above already shows it: amber until 75%, then red and pulsing in the real thing */ }
  // ── the outer bays at 1080p ──
  if (big) {
    const lx = cm - hw + 10;
    text(ctx, 'MODULES', lx, y0 + 5, C.dim);
    S.modules.forEach((m, i) => { const x = lx + (i % 2) * 30, y = y0 + 13 + Math.floor(i / 2) * 11, col = m.k < 0.5 ? C.red : m.k < 0.8 ? C.amber : C.green; text(ctx, m.n.split(' ')[0].slice(0, 5), x, y, C.dim, 0.8); K.hbar(ctx, x, y + 6, 26, 2, m.k, col); });
    const rx = L0 + 318;
    text(ctx, 'MISSION', rx, y0 + 5, C.dim);
    text(ctx, (S.mission.short || S.mission.title).slice(0, 14), rx, y0 + 13, C[S.mission.col] || C.amber); text(ctx, S.mission.where.split(' ')[0].slice(0, 14), rx, y0 + 20, C.ice, 0.85); text(ctx, S.mission.left.slice(0, 14), rx, y0 + 27, C.dim);
    text(ctx, `HOLD ${S.cargo.used}/${S.cargo.cap}`, rx, y0 + 36, C.dim, 0.9); text(ctx, `LIMPETS ${S.cargo.limpets}`, rx, y0 + 43, C.dim, 0.9);
    if (S.env && S.env.rad) text(ctx, 'RAD 0.55 SV/H', rx, y0 + 50, C.red, 0.9);
  }
  // ── contextual flyouts: comms above the lip, mission on the rail's left, the prompts, the toast ──
  const pw = Math.max(0, ...S.prompts.map(tw)) + 12, cn = Math.floor((W - 16 - pw) / 4);
  const rows = [];
  S.comms.slice(0, 2).forEach((m, i) => wrap(`${m.who.toUpperCase()}: ${m.text.toUpperCase()}`, cn).slice(0, 2).forEach((l, k) => rows.push([k ? `  ${l}` : l, 1 - i * 0.35])));
  if (!o.hold) rows.slice(-3).forEach(([s, a], i, all) => K.btext(ctx, s, L0 + 8, y0 - 18 - (all.length - 1 - i) * 8, C.ice, a, 0.55));
  if (!big && S.mission) { const l1 = `${S.mission.title}`, l2 = `${S.mission.where} · ${S.mission.left}`; K.btext(ctx, l1, 6, 14, C[S.mission.col] || C.amber, 0.95); K.btext(ctx, l2, 6, 21, C.dim, 0.95); }
  if (!o.hold) S.prompts.slice(0, 2).forEach((s, i, a) => { const x = W - tw(s) - 8, y = y0 - 18 - (a.length - 1 - i) * 8; K.btext(ctx, s, x, y, C.amber, 1, 0.6); });
  if (S.toast) K.btext(ctx, S.toast, cm - Math.floor(tw(S.toast) / 2), 14, C.ice, 1, 0.6);
  if (o.hold) holdMenu(ctx, W, H, y0, cm);
}
function wrap(s, n) { const out = []; let cur = ''; for (const w of s.split(/\s+/)) { if (cur && cur.length + 1 + w.length > n) { out.push(cur); cur = ''; } cur = cur ? `${cur} ${w}` : w; } if (cur) out.push(cur); return out; }
function v3n(p, cam) { const d = K.v3.norm(K.v3.sub(p, cam.p)); return { x: K.v3.dot(d, cam.r), y: K.v3.dot(d, cam.u), z: K.v3.dot(d, cam.f) }; }
function pxRing(ctx, cx, cy, r) { for (let a = 0; a < 6.28; a += 0.35) px(ctx, C.dim, cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0.8); }
/** The hold menu: a screen that rises from the console's lip (X held: what the face buttons, the D-pad and the bumpers do), the canopy dimmed behind it. */
function holdMenu(ctx, W, H, y0, cm) {
  const h = K.HOLD, bw = 214, bh = 52, x = cm - bw / 2, y = y0 - bh - 12;
  rect(ctx, C.ink, 0, 0, W, y0, 0.35);
  rect(ctx, GLASS, x, y, bw, bh, 0.94); rect(ctx, EDGE, x, y, bw, 1, 0.8); rect(ctx, EDGE, x, y + bh - 1, bw, 1, 0.5);
  text(ctx, `LB ${h.lb}`, x + 5, y + 5, C.amber); K.rtext(ctx, `RB ${h.rb}`, x + bw - 5, y + 5, C.amber); K.ctext(ctx, `${h.held} HELD`, cm, y + 5, C.white);
  K.ctext(ctx, h.up, cm, y + 15, C.green);
  const cx = cm, cy = y + 28;
  rect(ctx, STEEL, cx - 3, cy - 8, 7, 17, 0.9); rect(ctx, STEEL, cx - 8, cy - 3, 17, 7, 0.9);
  for (const [dx, dy] of [[0, -7], [0, 7], [-7, 0], [7, 0]]) rect(ctx, C.green, cx + dx - 1, cy + dy - 1, 3, 3, 0.95);
  K.rtext(ctx, h.left, cx - 13, cy - 2, C.green); text(ctx, h.right, cx + 14, cy - 2, C.green);
  K.ctext(ctx, h.down, cm, y + bh - 10, C.green);
  K.ctext(ctx, 'THE CONSOLE KEEPS ITS PLACE', cm, y + bh - 3 - 0, C.dim, 0.0);
}
