// What the HUD styles share of the classic HUD's world layer: the markers that sit on the view itself (the target's brackets and tag, the slot, the pad,
// the jump star, the interdiction's escape, the pitch ladder and compass tape near a world, the altitude gauge, the glide panel, the reticle, the hardpoint
// arcs, the course ring, the lead ring, the guns' dots, the mouse stick, the hit flash and the constellations' names). The same drawing as hud.js's drawHud,
// to the same rules, with the style choosing the target marker's shape and color and where the tape and gauge stand (cfg).
import { rect, text, textWidth, line, px, clamp01, pixelEllipse } from '../render/gfx.js';
import { UW as W, UH as H, UK } from '../render/ui.js';
import { FOCAL } from '../render/celestial.js';
import { v3 } from './world3d.js';
import { coordsLine, tagDist, fmtDist, fmtEta, screenOf, brackets, rimArrow, distanceTicks, airTicks, compass, ladder, gauge, glidePanel, box, reticle, GREEN, AMBER, BLUE, RED, DIM, FAR } from './hud.js';

const diamond = (ctx, x, y, r, c, a = 1) => { for (let k = 0; k < 4; k++) { const a0 = (k * Math.PI) / 2, a1 = a0 + Math.PI / 2; line(ctx, c, x + Math.cos(a0) * r, y + Math.sin(a0) * r, x + Math.cos(a1) * r, y + Math.sin(a1) * r, a); } };
/** The target's marker, in the shape the style asks for (corner brackets, a box, a ring with ticks, a diamond), r out from its middle. */
function marker(ctx, shape, x, y, r, col, a = 1) {
  if (shape === 'corner') brackets(ctx, x, y, r, col, a);
  else if (shape === 'box') { const X = Math.round(x - r), Y = Math.round(y - r); rect(ctx, col, X, Y, r * 2 + 1, 1, 0.8 * a); rect(ctx, col, X, Y + r * 2, r * 2 + 1, 1, 0.8 * a); rect(ctx, col, X, Y, 1, r * 2 + 1, 0.8 * a); rect(ctx, col, X + r * 2, Y, 1, r * 2 + 1, 0.8 * a); }
  else if (shape === 'ring') { pixelEllipse(ctx, col, x, y, r, r, 0.9 * a); for (const q of [0, 1.5708, 3.1416, 4.7124]) line(ctx, col, x + Math.cos(q) * r, y + Math.sin(q) * r, x + Math.cos(q) * (r + 3), y + Math.sin(q) * (r + 3), 0.9 * a); }
  else diamond(ctx, x, y, r + 2, col, 0.95 * a);
}
/**
 * Draw the world layer. S: hudState's; cfg: { bracket ('corner'), tag ('full' | 'dist' | 'none'), tagTop, tagBottom (the tag's room, units from the top and the bottom),
 * maxSize (the marker's largest), col (its color), hostCol, reticleCol, compassY, glideY, gaugeAt ([x, y0] or null: where the gauge stands), gaugeFoot, figBottom, dropFlash (false: the style has its own safe-drop readout) }.
 */
export function drawWorld(ctx, o, S, cfg = {}) {
  const { craft: c, cam, t } = o, W0 = o.craftWorld, tg = S.target, scene = o.scene;
  const bottom = cfg.tagBottom ?? 52, top = cfg.tagTop ?? 24, tcol0 = cfg.col || AMBER, hostCol = cfg.hostCol || RED, shape = cfg.bracket || 'corner';
  const aim0 = o.boresight ? { x: o.boresight.x * UK, y: o.boresight.y * UK } : null;
  const aim = aim0 && aim0.x > 30 && aim0.x < W - 30 && aim0.y > 20 && aim0.y < H - 60 ? aim0 : { x: W / 2, y: H / 2 };
  for (const fg of o.figures || []) {
    const l = fg.name.toUpperCase(), x = Math.round(fg.x * UK - textWidth(l) / 2), y = Math.round(fg.y * UK);
    if (x > 2 && y > 22 && x + textWidth(l) < W - 2 && y < H - (cfg.figBottom ?? 52)) text(ctx, l, x, y, [130, 160, 205], 0.38 * (fg.a ?? 1));
  }
  const airDrew = airTicks(ctx, scene, c, t, cam, o.nose || cam, o.chase && W0 ? W0 : cam.p, aim.y, !(o.redline && !o.redline.idle)); // (in a giant's air: its posts in meters and kilometers, and the height ladder)
  if (c.mode === 'gravity' && !airDrew) distanceTicks(ctx, c, t, cam, o.nose || cam, o.chase && W0 ? W0 : cam.p);
  // the target: its marker and tag, or an arrow on the rim
  if (tg) {
    const s = screenOf(cam, tg.p), tc = tg.behind ? FAR : tg.hostile ? hostCol : tcol0, d = tg.d;
    if (s.on) {
      const rr = Math.min(cfg.maxSize ?? 60, tg.R ? Math.max(5, Math.min(60, (FOCAL * UK * tg.R) / Math.max(1e-6, s.z))) + 2 : 6);
      marker(ctx, shape, s.x, s.y, rr, tc, tg.behind ? 0.75 : 1);
      const tl = cfg.tag === 'none' ? [] : cfg.tag === 'dist' ? [tagDist(tg, d)] : [tg.name.toUpperCase().slice(0, 24), tagDist(tg, d)];
      if (cfg.tag === 'full' || !cfg.tag) { if (tg.closing !== null) tl.push(fmtEta(tg.closing > 1e-9 ? d / tg.closing : -1)); }
      if (tl.length) {
        const tw2 = Math.max(...tl.map(textWidth)), right = s.x + rr + 6 + tw2 < W - 14;
        const lx0 = Math.round(right ? s.x + rr + 6 : s.x - rr - 6 - tw2), lx = Math.max(2, Math.min(W - 14 - tw2, lx0)), ly = Math.round(Math.max(top, Math.min(H - bottom, s.y - rr - 1)));
        if (lx === lx0) rect(ctx, tc, Math.round(right ? s.x + rr + 2 : lx - 2), ly + 7, Math.round(right ? tw2 + 6 : s.x - rr - 2 - lx + 2), 1, 0.6);
        const named = cfg.tag !== 'dist';
        tl.forEach((l, i) => { box(ctx, lx - 1, ly - 1 + i * 8 + (i ? 1 : 0), textWidth(l) + 2, 8); text(ctx, l, lx, ly + i * 8 + (i ? 1 : 0), named && i ? (i === 2 ? BLUE : tc) : tg.hostile && !i ? hostCol : tc); });
      }
      if (tg.behind) { const lab = `BEHIND ${tg.behind.toUpperCase()}`; text(ctx, lab, Math.max(2, Math.min(W - textWidth(lab) - 2, s.x - textWidth(lab) / 2)), s.y + rr + 3, FAR, 0.85); for (let a = 0; a < 8; a++) px(ctx, FAR, s.x + Math.cos(a * 0.785) * 2, s.y + Math.sin(a * 0.785) * 2, 0.8); }
    } else rimArrow(ctx, s.a, tc, tg.behind ? 'FAR SIDE' : null);
    // (a safe drop at the port: its prompt, SAFE DROP: J, heads the message panel's prompts: src/flight/msgpanel.js)
  }
  if (o.slot) {
    const s = screenOf(cam, o.slot), si = o.slotInfo, lab = si ? `SLOT ${fmtDist(si.d / 1)}` : 'SLOT';
    if (s.on) {
      const br = Math.max(4, Math.min(50, (FOCAL * UK * 0.1) / s.z));
      brackets(ctx, s.x, s.y, br, GREEN, 0.9);
      text(ctx, lab, s.x - textWidth(lab) / 2, s.y - br - 8, GREEN);
      if (si) { const cl = `${si.closing >= 0 ? 'CLOSING' : 'OPENING'} ${Math.abs(Math.round(si.closing))} M/S`; text(ctx, cl, s.x - textWidth(cl) / 2, s.y + br + 3, si.closing > Math.max(40, si.d * 1000 * 0.08) ? AMBER : GREEN, 0.85); }
    } else rimArrow(ctx, s.a, GREEN, lab);
    if (si && si.hull < 3000) { const hs = `HULL ${Math.round(si.hull)} M`; box(ctx, W / 2 - textWidth(hs) / 2 - 3, cfg.hullY ?? 13, textWidth(hs) + 6, 9); text(ctx, hs, W / 2 - textWidth(hs) / 2, (cfg.hullY ?? 13) + 2, si.hull < 300 ? AMBER : GREEN); }
  }
  if (o.pad) { const s = screenOf(cam, o.pad.p), lab = `PAD ${o.pad.n}`, pc = [120, 230, 255]; if (s.on) { brackets(ctx, s.x, s.y, Math.max(4, Math.min(40, (FOCAL * UK * 0.085) / s.z)), pc); text(ctx, lab, s.x - textWidth(lab) / 2, s.y + 8, pc); } else rimArrow(ctx, s.a, pc, lab); }
  for (const mk of o.marks || []) {
    const s = screenOf(cam, mk.p);
    if (!s.on || (o.hidden && o.hidden(mk.p))) continue;
    const x = Math.round(s.x), y = Math.round(s.y);
    for (const [dx, dy] of [[0, -3], [-3, 0], [3, 0], [0, 3], [-1, -2], [1, -2], [-2, -1], [2, -1], [-2, 1], [2, 1], [-1, 2], [1, 2]]) px(ctx, [240, 170, 110], x + dx, y + dy, 0.9);
    text(ctx, mk.label.toUpperCase().slice(0, 20), x + 6, y - 2, [240, 170, 110], 0.8);
  }
  if (o.jump) {
    const s = screenOf(cam, v3.add(cam.p, v3.mul(o.jump.dir, 1e7))), col = o.jump.block ? RED : o.jump.aligned ? GREEN : AMBER;
    if (s.on) {
      for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2; line(ctx, col, s.x + Math.cos(a) * 5, s.y + Math.sin(a) * 5, s.x + Math.cos(a + Math.PI / 2) * 5, s.y + Math.sin(a + Math.PI / 2) * 5, 0.9); }
      const lab = o.jump.block ? `${o.jump.block.toUpperCase()} IN THE WAY` : `JUMP ${o.jump.name.toUpperCase()}`;
      text(ctx, lab, Math.max(2, Math.min(W - textWidth(lab) - 2, s.x - textWidth(lab) / 2)), s.y + 8, col, 0.85);
    } else rimArrow(ctx, s.a, col, 'JUMP');
  }
  if (o.stick && (Math.abs(o.stick[0]) > 0.02 || Math.abs(o.stick[1]) > 0.02)) {
    const mx = aim.x + o.stick[0] * 24, my = aim.y - o.stick[1] * 24;
    for (let a = 0; a < Math.PI * 2; a += 0.5) px(ctx, DIM, aim.x + Math.cos(a) * 24, aim.y + Math.sin(a) * 24, 0.35);
    line(ctx, GREEN, aim.x, aim.y, mx, my, 0.35);
    rect(ctx, GREEN, mx - 1, my - 1, 3, 3, 0.8);
  }
  if (o.hit) { for (let i = 0; i < 6; i++) { const a = (o.hit === 'shield' ? 0.05 : 0.08) * (1 - i / 6); const col = o.hit === 'shield' ? [110, 170, 255] : [255, 70, 50]; rect(ctx, col, 0, i * 2, W, 2, a); rect(ctx, col, 0, H - i * 2 - 2, W, 2, a); rect(ctx, col, i * 2, 0, 2, H, a); rect(ctx, col, W - i * 2 - 2, 0, 2, H, a); } }
  if (o.interdict) {
    const it = o.interdict, s5 = `INTERDICTION: ${it.name.toUpperCase()}`, bw = 80, Y = cfg.interdictY ?? 104;
    const bx2 = Math.max(W / 2 - 46, W / 2 - textWidth(s5) / 2 - 3);
    box(ctx, Math.min(W / 2 - 46, bx2), Y, Math.max(92, textWidth(s5) + 6), 26);
    if (Math.sin(t * 8) > -0.4) text(ctx, s5, W / 2 - textWidth(s5) / 2, Y + 2, RED);
    text(ctx, 'YOU', W / 2 - 44, Y + 11, BLUE); rect(ctx, DIM, W / 2 - 28, Y + 12, bw * 0.8, 3, 0.35); rect(ctx, BLUE, W / 2 - 28, Y + 12, Math.round(bw * 0.8 * Math.min(1, it.me)), 3);
    text(ctx, 'THEM', W / 2 - 44, Y + 18, RED); rect(ctx, DIM, W / 2 - 28, Y + 19, bw * 0.8, 3, 0.35); rect(ctx, RED, W / 2 - 28, Y + 19, Math.round(bw * 0.8 * Math.min(1, it.them)), 3);
    const s6 = screenOf(cam, v3.add(cam.p, v3.mul(it.esc, 1e5)));
    if (s6.on) { for (let a = 0; a < Math.PI * 2; a += 0.4) px(ctx, BLUE, s6.x + Math.cos(a) * 6, s6.y + Math.sin(a) * 6); text(ctx, 'ESCAPE', s6.x - 11, s6.y + 9, BLUE); }
    else rimArrow(ctx, s6.a, BLUE, 'ESCAPE');
  }
  if (o.horizon) ladder(ctx, cam, o.horizon, o.nose || cam, aim);
  if (o.horizon && o.horizon.body && o.horizon.body.axis) compass(ctx, o.horizon, o.nose || cam, cfg.compassY ?? 4, o.wp ? o.wp.bearing : null);
  if (o.coords) coordsLine(ctx, o.coords, cfg.compassY ?? 4);
  if (o.gauge && cfg.gaugeAt !== null) gauge(ctx, o.gauge, cfg.gaugeFoot ?? null, ...(cfg.gaugeAt || []));
  if (o.glide) glidePanel(ctx, o.glide, t, (cfg.glideY ?? 26) + (o.coords ? 10 : 0));
  // the reticle on the boresight, the hardpoint arcs, the course ring, the lead ring, the guns' dots
  const bsk = o.boresight ? { x: o.boresight.x * UK, y: o.boresight.y * UK } : null;
  const bs = bsk && bsk.x > 4 && bsk.x < W - 4 && bsk.y > 4 && bsk.y < H - 4 ? bsk : bsk ? null : { x: W / 2, y: H / 2 };
  const rc = cfg.reticleCol || GREEN;
  if (bs && reticle() !== 'off') {
    const bx = Math.round(bs.x), by = Math.round(bs.y);
    if (reticle() === 'dot') { rect(ctx, [0, 0, 0], bx - 1, by - 1, 3, 3, 0.4); rect(ctx, rc, bx, by, 1, 1, 0.95); }
    else { rect(ctx, rc, bx - 5, by, 3, 1, 0.7); rect(ctx, rc, bx + 3, by, 3, 1, 0.7); rect(ctx, rc, bx, by - 5, 1, 3, 0.7); rect(ctx, rc, bx, by + 3, 1, 3, 0.7); }
  }
  if (bs && o.hpGroups && o.hardpoints && cfg.arcs !== false) {
    const bx = Math.round(bs.x), by = Math.round(bs.y), R = cfg.arcR ?? 24, al = o.hardpoints === 'DEPLOYED' ? 1 : 0.45;
    o.hpGroups.forEach((g, side) => {
      const sgn = side ? 1 : -1, n = Math.max(1, g.length), span = 0.95, gap = 0.06, seg = (span - gap * (n - 1)) / n;
      g.forEach((w, i) => {
        const a0 = -span / 2 + i * (seg + gap), a1 = a0 + seg, steps = Math.max(4, Math.round(seg * R));
        for (let k = 0; k <= steps; k++) {
          const a = a0 + ((a1 - a0) * k) / steps, x = Math.round(bx + sgn * Math.cos(a) * R), y = Math.round(by + Math.sin(a) * R), lit = k / steps <= clamp01(w.k);
          rect(ctx, [0, 0, 0], x - 1, y, 3, 1, 0.25 * al); rect(ctx, lit ? (w.c || AMBER) : DIM, x, y, 1, 1, (lit ? 0.9 : 0.35) * al);
        }
        if (w.txt) { const x = Math.round(bx + sgn * (Math.cos(a1) * R + 3)), y = Math.round(by + Math.sin(a1) * R - 2); text(ctx, w.txt, sgn > 0 ? x : x - textWidth(w.txt), y, w.c || AMBER, 0.75 * al); }
      });
      for (const a of [-span / 2 - 0.04, span / 2 + 0.04]) rect(ctx, DIM, Math.round(bx + sgn * Math.cos(a) * (R - 1)), Math.round(by + Math.sin(a) * (R - 1)), 1, 1, 0.6 * al);
    });
  }
  if (o.path) {
    const px0 = Math.round(o.path.x * UK), py0 = Math.round(o.path.y * UK), off = Math.hypot(px0 - aim.x, py0 - aim.y);
    if (off > 3 && px0 > 8 && py0 > 8 && px0 < W - 8 && py0 < H - 8) { pixelEllipse(ctx, GREEN, px0, py0, 3, 3, 0.85); rect(ctx, GREEN, px0 - 7, py0, 4, 1, 0.85); rect(ctx, GREEN, px0 + 4, py0, 4, 1, 0.85); rect(ctx, GREEN, px0, py0 - 6, 1, 3, 0.85); }
  }
  if (o.lead) { const lx = Math.round(o.lead.x * UK), ly = Math.round(o.lead.y * UK); if (lx > 3 && ly > 3 && lx < W - 3 && ly < H - 3) { pixelEllipse(ctx, [0, 0, 0], lx, ly, 4, 4, 0.4); pixelEllipse(ctx, [255, 120, 90], lx, ly, 3, 3, 0.95); } }
  for (const d of o.gunDots || []) {
    const x = Math.round(d.x * UK), y = Math.round(d.y * UK);
    if (x < 1 || y < 1 || x >= W - 2 || y >= H - 2) continue;
    const col = d.kind === 'laser' ? [255, 140, 40] : d.kind === 'lock' ? [255, 90, 70] : d.kind === 'mining' ? [255, 190, 110] : DIM;
    if (d.kind === 'blocked') { for (const k of [-1, 0, 1]) { rect(ctx, DIM, x + k, y + k, 1, 1, 0.8); rect(ctx, DIM, x + k, y - k, 1, 1, 0.8); } continue; }
    const a = d.kind === 'dim' ? 0.5 : 1;
    rect(ctx, [0, 0, 0], x - 2, y - 2, 5, 5, d.kind === 'dim' ? 0.2 : 0.45);
    for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) rect(ctx, col, x + dx, y + dy, 1, 1, a * (dx && dy ? 0.6 : 1));
  }
}
