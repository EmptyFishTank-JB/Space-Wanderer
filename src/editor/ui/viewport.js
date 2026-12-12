// The editor's views: one, or four at once (perspective, top, front, side). Each draws the design with the game's own
// rasterizer and finishes (render.js) at a resolution that fits the window, or at the game's own 320×180 pixels;
// behind it a grid and the world's axes, over it the selection, the faces and edges chosen, snap points, rotation
// axes, the sweep's path, and the gizmos (move arrows, rotate rings, scale handles, colored by axis, following the
// chosen space). The rooms a design keeps from a proposal are drawn behind the parts, as the game builds them; a cut
// takes away everything past a plane (a deck seen from above, a hull opened along any axis), its outline drawn, so what
// is inside can be seen, picked and worked on. The mouse turns, slides and zooms the view, picks objects, faces and
// edges, and drags the gizmos (one undo step a drag, snapped when snapping is on, Esc puts it back).
import * as C from './camera.js';
import { finishCache, buildPolys, drawPolys, pickPoly, depthRuns, roomPolys, cutPolys } from './render.js';
import { handles, hitHandle, axisParam, planeHit, ringDrag, ringAngle, stretchFactor, cleanAxes, segDist, AXIS_COLORS, AXIS_NAMES } from './gizmo.js';
import { m4Point, m4Dir, norm, sub, add, scale, dot, cross } from '../vec.js';
import { meshEdges, faceNormal, faceCenter } from '../mesh.js';
import { h, clear, num } from './dom.js';
import * as RI from './refimage.js';

const COL = {
  sel: '#f0c878', selHidden: 'rgba(240,200,120,0.22)', hover: '#8cf0ff', face: 'rgba(240,200,120,0.30)', edge: '#ff8c28', cut: '#ff7a5c', cutHidden: 'rgba(255,122,92,0.25)',
  wire: 'rgba(207,232,220,0.85)', wireDim: 'rgba(207,232,220,0.25)', snap: '#ff86d0', snapUp: '#ffc6ea', axis: '#62e0d0', text: '#cfe8dc', dim: '#6f8f80', active: '#ffe066',
};
const LABELS = {
  persp: ['Perspective', ''],
  top: ['Top', 'looking down · X fore → · Y starboard ↓'],
  front: ['Front', 'looking aft · Y starboard ← · Z up ↑'],
  side: ['Side', 'from starboard · X fore → · Z up ↑'],
};

const edgeCache = new WeakMap();
/** A mesh's edges, each knowing its faces and whether it is convex (a chamfer can cut it). */
function edgesOf(mesh) {
  let es = edgeCache.get(mesh);
  if (es) return es;
  const vs = mesh.vertices, ns = mesh.faces.map((f) => faceNormal(vs, f.loop)), cs = mesh.faces.map((f) => faceCenter(vs, f.loop));
  let size = 0;
  for (const v of vs) size = Math.max(size, Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2]));
  es = meshEdges(mesh).map((e) => {
    let convex = false;
    if (e.faces.length === 2) { const s = dot(ns[e.faces[0]], sub(cs[e.faces[1]], vs[e.a])); convex = s < -1e-7 * Math.max(1, size); }
    return { a: e.a, b: e.b, faces: e.faces, convex };
  });
  edgeCache.set(mesh, es);
  return es;
}

export function mountViewport(app, root) {
  const S = app.S, E = app.E;
  const cache = finishCache();
  const cells = new Map();
  let polys = [], polysKey = null, wires = null, raf = 0, full = true, drag = null, lastT = 0, banner = null;
  let partPolys = [], partKey = null, rooms = [], roomFacesList = [], roomKey = null, section = [];
  const axisDirs = new Map();

  /** The cut, when it's on: { axis, at, flip } (S.cut). */
  const cutOn = () => (S.cut && S.cut.on ? S.cut : null);
  function ensureScene() {
    const c = cutOn(), key = `${S.version}|${S.scope}|${S.poseTick || 0}|${S.showRooms}|${c ? `${c.axis}${c.at}${c.flip}` : '-'}`;
    if (key === polysKey) return;
    const pk = `${S.version}|${S.scope}|${S.poseTick || 0}`;
    if (pk !== partKey) { partPolys = buildPolys(S.design, S.design.finishes, cache, { scope: S.scope, posed: true }); partKey = pk; wires = null; }
    // the rooms kept from a proposal: shown with the design (not inside a prefab)
    const rk = `${S.version}|${S.scope}|${S.showRooms}`;
    if (rk !== roomKey) {
      roomFacesList = S.showRooms && !S.scope ? E.proposal.roomFaces(S.design) : [];
      rooms = roomPolys(roomFacesList, S.design.finishes, cache);
      roomKey = rk;
    }
    const all = rooms.length ? [...partPolys, ...rooms] : partPolys;
    if (c) { const r = cutPolys(all, c); polys = r.polys; section = r.section; } else { polys = all; section = []; }
    polysKey = key;
  }
  /** Every part's corners in the scope's frame and its edges: [{ object, path, id, vs, edges, normals, mirrored, mesh }]. */
  function getWires() {
    ensureScene();
    if (wires) return wires;
    wires = E.scene.parts(S.design, { scope: S.scope, posed: true }).map((p) => {
      const vs = p.mesh.vertices.map((v) => m4Point(p.matrix, v));
      const normals = p.mesh.faces.map((f) => faceNormal(vs, p.mirrored ? [...f.loop].reverse() : f.loop));
      return { object: p.object, path: p.path, id: p.id, vs, edges: edgesOf(p.mesh), normals, mirrored: p.mirrored, mesh: p.mesh };
    });
    return wires;
  }

  // ───── layout ─────
  function relayout() {
    clear(root);
    cells.clear();
    root.className = 'views ' + S.layout;
    const kinds = S.layout === 'quad' ? ['persp', 'top', 'front', 'side'] : [S.main];
    if (!kinds.includes(S.active)) S.active = kinds[0];
    for (const kind of kinds) {
      const el = h('div', { class: 'cell' + (kind === S.active ? ' active' : ''), dataset: { kind } });
      const bg = h('canvas', { class: 'bg' }), picEl = h('canvas', { class: 'pic' }), ov = h('canvas', { class: 'ov', 'aria-label': `${LABELS[kind][0]} view` });
      const label = h('div', { class: 'cell-label' }, h('strong', {}, LABELS[kind][0]), LABELS[kind][1] ? h('span', {}, LABELS[kind][1]) : null);
      if (S.layout === 'quad') label.append(h('button', { class: 'tiny', title: 'Show this view alone', onclick: () => { S.layout = 'single'; S.main = kind; S.active = kind; app.savePrefs(); relayout(); app.refresh(); } }, '⤢'));
      el.append(bg, picEl, ov, label);
      root.append(el);
      const cell = { kind, el, bg, picEl, ov, label, w: 0, h: 0, dpr: 0, B: null, picture: null, k: 1, handles: [], gizmo: null, hoverHandle: null };
      cells.set(kind, cell);
      wire(cell);
    }
    banner = h('div', { class: 'scope-banner', hidden: true });
    root.append(banner);
    refreshBanner();
    invalidate();
  }
  function refreshBanner() {
    if (!banner) return;
    if (!S.scope) { banner.hidden = true; return; }
    const p = S.design.prefabs.find((q) => q.id === S.scope);
    clear(banner, h('span', {}, '◆ Editing the prefab ', h('strong', {}, p ? p.name : S.scope), ` · every copy (${E.prefabs.instancesOf(S.design, S.scope).length}) follows`), h('button', { class: 'primary', onclick: app.donePrefab }, 'Done'));
    banner.hidden = false;
  }
  app.onRefresh(refreshBanner);
  const ro = new ResizeObserver(() => invalidate());
  ro.observe(root);

  // ───── drawing ─────
  function invalidate(overlayOnly = false) {
    if (!overlayOnly) full = true;
    if (!raf) raf = requestAnimationFrame(frame);
  }
  /** How long the last full redraw took (ms): making the polygons (and cutting them), and drawing every view; and the last overlay alone. */
  const timing = { build: 0, draw: 0, full: 0, overlay: 0, frames: 0, polys: 0 };
  function frame(t) {
    raf = 0;
    if (S.playing) { stepAxes(lastT ? Math.min(0.1, (t - lastT) / 1000) : 0); lastT = t; full = true; } else lastT = 0;
    const redo = full;
    full = false;
    const t0 = performance.now();
    if (redo) ensureScene();
    const t1 = performance.now();
    for (const cell of cells.values()) drawCell(cell, redo);
    const t2 = performance.now();
    if (redo) Object.assign(timing, { build: t1 - t0, draw: t2 - t1, full: t2 - t0, frames: timing.frames + 1, polys: polys.length });
    else timing.overlay = t2 - t0;
    if (S.playing) raf = requestAnimationFrame(frame);
  }
  function drawCell(cell, redo) {
    const w = cell.el.clientWidth, hh = cell.el.clientHeight;
    if (w < 8 || hh < 8) return;
    const dpr = window.devicePixelRatio || 1;
    if (cell.w !== w || cell.h !== hh || cell.dpr !== dpr) {
      for (const c of [cell.bg, cell.ov]) { c.width = Math.round(w * dpr); c.height = Math.round(hh * dpr); }
      cell.w = w; cell.h = hh; cell.dpr = dpr; redo = true;
    }
    const cam = S.cams[cell.kind], B = C.basis(cam, hh);
    cell.B = B;
    if (redo || !cell.picture) {
      let rw, rh;
      if (S.pixel) { rh = C.GAME_H; rw = Math.max(16, Math.round((C.GAME_H * w) / hh)); }
      else { const k = Math.min(dpr, Math.sqrt(1.5e6 / (w * hh))); rw = Math.max(16, Math.round(w * k)); rh = Math.max(16, Math.round(hh * k)); }
      cell.picture = drawPolys(polys, C.basis(cam, rh), rw, rh, { key: cell.kind });
      cell.k = rh / hh;
      if (cell.picEl.width !== rw || cell.picEl.height !== rh) { cell.picEl.width = rw; cell.picEl.height = rh; }
      cell.picEl.getContext('2d').putImageData(new ImageData(cell.picture.bytes, rw, rh), 0, 0);
      cell.picEl.classList.toggle('pixel', S.pixel);
      drawBackground(cell, B, w, hh, dpr);
      cell.refTick = S.refTick;
    } else if (cell.refTick !== S.refTick) { drawBackground(cell, B, w, hh, dpr); cell.refTick = S.refTick; }
    drawOverlay(cell, B, w, hh, dpr);
  }

  // ───── reference images (src/editor/references.js; the pictures: refimage.js) ─────
  /** A flat view's map between the plane's meters (u, v) and the cell's pixels: px per meter, and what the view looks at. */
  function planeXf(cell) {
    const cam = S.cams[cell.kind], P = C.FLAT[cell.kind], s = cell.h / cam.span, tu = dot(cam.target, P.r), tv = dot(cam.target, P.u), w = cell.w, hh = cell.h;
    return { s, toScreen: (u, v) => [w / 2 + s * (u - tu), hh / 2 - s * (v - tv)], toPlane: (x, y) => [tu + (x - w / 2) / s, tv - (y - hh / 2) / s] };
  }
  const refOf = (kind) => (E.references.REF_VIEWS.includes(kind) && S.design.references && S.design.references[kind]) || null;
  const refReady = () => { S.refTick++; invalidate(true); if (S.tab === 'refs') app.refresh(); };
  /** The view's picture, behind the model (on the background canvas) or in front of it, faint (on the overlay). */
  function drawReference(ctx, cell, front) {
    const r = refOf(cell.kind);
    if (!r || !r.visible || !!r.front !== front) return;
    const im = RI.imageFor(r, refReady, refReady);
    if (!im) return;
    const X = planeXf(cell), [cx, cy] = X.toScreen(r.x, r.y), W = r.width * X.s, H = W * r.aspect;
    ctx.save();
    ctx.globalAlpha = E.references.shownOpacity(r);
    ctx.translate(cx, cy); ctx.rotate((-r.rotation * Math.PI) / 180);
    if (r.flip) ctx.scale(-1, 1);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(im, -W / 2, -H / 2, W, H);
    ctx.restore();
  }
  /** The Reference tab's aids: the picture's outline (green when it can be dragged), and the set-scale points. */
  function drawRefTools(ctx, cell) {
    const r = refOf(cell.kind), pick = S.refPick && S.refPick.view === cell.kind ? S.refPick : null;
    if (!r || !r.visible || (S.tab !== 'refs' && !pick)) return;
    const X = planeXf(cell), pts = E.references.corners(r).map(([u, v]) => X.toScreen(u, v));
    ctx.save();
    ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath();
    ctx.strokeStyle = r.locked ? 'rgba(207,232,220,0.35)' : COL.edge; ctx.lineWidth = 1; ctx.setLineDash([5, 4]); ctx.stroke(); ctx.setLineDash([]);
    if (pick) {
      const sp = pick.pts.map(([nx, ny]) => { const [u, v] = E.references.pictureToView(r, nx, ny); return X.toScreen(u, v); });
      ctx.strokeStyle = COL.active; ctx.fillStyle = COL.active; ctx.lineWidth = 1.5; ctx.font = '12px ui-monospace, Menlo, Consolas, monospace';
      if (sp.length === 2) { ctx.beginPath(); ctx.moveTo(sp[0][0], sp[0][1]); ctx.lineTo(sp[1][0], sp[1][1]); ctx.stroke(); }
      sp.forEach((p, i) => { ctx.beginPath(); ctx.arc(p[0], p[1], 5, 0, Math.PI * 2); ctx.stroke(); ctx.fillText(String(i + 1), p[0] + 8, p[1] - 6); });
      ctx.textAlign = 'center';
      ctx.fillText(`Set scale: click point ${pick.pts.length + 1} of 2 on the picture (Esc cancels)`, cell.w / 2, 20);
    }
    ctx.restore();
  }
  /** Whether a click at (x, y) in a view lands on its picture, and the picture can be dragged (shown, unlocked). */
  function refGrab(cell, x, y) {
    const r = refOf(cell.kind);
    if (!r || !r.visible || r.locked) return null;
    const [u, v] = planeXf(cell).toPlane(x, y);
    return E.references.covers(r, u, v) ? r : null;
  }
  /** A view shown (alone, or made the active one of four): for a picture's tools. */
  function showView(kind) {
    if (!cells.has(kind)) { if (S.layout === 'quad') return; S.main = kind; S.active = kind; app.savePrefs(); relayout(); return; }
    setActive(cells.get(kind));
  }
  /** The set-scale helper's click: a point of the picture. */
  function pickRefPoint(cell, x, y) {
    const r = refOf(cell.kind), [u, v] = planeXf(cell).toPlane(x, y), p = S.refPick;
    p.pts.push(E.references.viewToPicture(r, u, v));
    invalidate(true);
    if (p.pts.length === 2) app.refs.scalePicked(cell.kind, p.pts);
    else { app.status('Set scale: now click the second point.', 'info'); app.refresh(); }
  }

  function line3(ctx, B, a, b, w, hh) {
    let A = toView(B, a), Q = toView(B, b);
    const near = 0.06;
    if (A[2] < near && Q[2] < near) return;
    if (A[2] < near) A = lerp(A, Q, (near - A[2]) / (Q[2] - A[2]));
    if (Q[2] < near) Q = lerp(Q, A, (near - Q[2]) / (A[2] - Q[2]));
    ctx.moveTo(w / 2 + (B.focal * A[0]) / A[2], hh / 2 - (B.focal * A[1]) / A[2]);
    ctx.lineTo(w / 2 + (B.focal * Q[0]) / Q[2], hh / 2 - (B.focal * Q[1]) / Q[2]);
  }
  function drawBackground(cell, B, w, hh, dpr) {
    const ctx = cell.bg.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = ctx.createLinearGradient(0, 0, 0, hh);
    g.addColorStop(0, '#16222b'); g.addColorStop(1, '#0a1015');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, hh);
    drawReference(ctx, cell, false);
    if (!S.showGrid) return;
    // the grid's plane: the deck (z = 0) in perspective and from the top; x = 0 from the front, y = 0 from the side
    const [ia, ib] = { persp: [0, 1], top: [0, 1], front: [1, 2], side: [0, 2] }[cell.kind];
    const cam = S.cams[cell.kind], ref = cell.kind === 'persp' ? [cam.target[0], cam.target[1], 0] : cam.target;
    const mpp = C.metersPerPixel(B, cell.kind === 'persp' ? cam.target : ref);
    const steps = [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 25, 50, 100, 250, 500, 1000, 2500];
    const step = steps.find((s) => s / mpp >= 14) || 2500;
    const major = step * (String(step).startsWith('2.5') || String(step).startsWith('25') ? 4 : 10);
    const reach = cell.kind === 'persp' ? Math.min(step * 160, Math.max(cam.dist * 5, step * 20)) : Math.max(w, hh) * mpp * 0.75;
    const ca = Math.round(ref[ia] / step) * step, cb = Math.round(ref[ib] / step) * step;
    const n = Math.min(200, Math.ceil(reach / step));
    const at = (u, v) => { const p = [0, 0, 0]; p[ia] = u; p[ib] = v; return p; };
    const lines = (pred, style, width) => {
      ctx.beginPath();
      for (let i = -n; i <= n; i++) {
        const u = ca + i * step, v = cb + i * step;
        if (pred(u)) line3(ctx, B, at(u, cb - n * step), at(u, cb + n * step), w, hh);
        if (pred(v)) line3(ctx, B, at(ca - n * step, v), at(ca + n * step, v), w, hh);
      }
      ctx.strokeStyle = style; ctx.lineWidth = width; ctx.stroke();
    };
    const isMajor = (v) => Math.abs(v / major - Math.round(v / major)) < 1e-6;
    lines((v) => !isMajor(v), 'rgba(110,150,130,0.13)', 1);
    lines((v) => isMajor(v) && Math.abs(v) > 1e-9, 'rgba(110,150,130,0.32)', 1);
    // the world's axes through the origin, in the grid's plane
    const L = n * step + Math.abs(ca) + Math.abs(cb);
    for (const k of [ia, ib]) {
      const a = [0, 0, 0], b = [0, 0, 0];
      a[k] = -L; b[k] = L;
      ctx.beginPath(); line3(ctx, B, a, b, w, hh);
      ctx.strokeStyle = AXIS_COLORS[AXIS_NAMES[k]] + '88'; ctx.lineWidth = 1.2; ctx.stroke();
    }
    ctx.fillStyle = 'rgba(110,150,130,0.55)';
    ctx.font = '10px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText(`grid ${num(step)} m`, 64, hh - 10);
  }

  /** Lines tested against the picture's depth: visible runs solid, hidden ones faint. */
  function depthLines(ctx, cell, segs, style, hiddenStyle, width = 1.5, { clip = true } = {}) {
    const vis = new Path2D(), hid = new Path2D(), c = clip ? cutOn() : null;
    for (const seg of segs) {
      const [a, b] = c ? clipSeg(seg, c) || [] : seg;
      if (!a) continue;
      for (const r of depthRuns(cell.B, cell.picture, cell.k, a, b, cell.w, cell.h)) {
        const p = r[4] ? vis : hid;
        p.moveTo(r[0], r[1]); p.lineTo(r[2], r[3]);
      }
    }
    if (hiddenStyle) { ctx.strokeStyle = hiddenStyle; ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.stroke(hid); ctx.setLineDash([]); }
    ctx.strokeStyle = style; ctx.lineWidth = width; ctx.stroke(vis);
  }
  let selKey = null, selSet = null;
  function selectedSet() {
    const key = `${S.version}|${S.scope}|${S.sel.join(',')}`;
    if (key === selKey) return selSet;
    const set = new Set(), kids = E.design.kidsOf(E.design.objectsOf(S.design, S.scope)), stack = [...S.sel];
    while (stack.length) { const id = stack.pop(); if (set.has(id)) continue; set.add(id); for (const k of kids.get(id) || []) stack.push(k.id); }
    selKey = key; selSet = set;
    return set;
  }
  function proj(cell, p) { return C.project(cell.B, p, cell.w, cell.h); }

  function drawOverlay(cell, B, w, hh, dpr) {
    const ctx = cell.ov.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hh);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    drawReference(ctx, cell, true);
    const W = getWires();
    // the selection's wire
    if (S.sel.length && S.mode !== 'edge') {
      const set = selectedSet(), segs = [];
      for (const wr of W) if (set.has(wr.object)) for (const e of wr.edges) segs.push([wr.vs[e.a], wr.vs[e.b]]);
      depthLines(ctx, cell, segs, COL.sel, COL.selHidden, 1.4);
    }
    // faces chosen, and the one under the mouse
    if (S.mode === 'face') {
      for (const f of S.faces) { const wr = W.find((x) => x.path === f.object); if (wr) facePoly(ctx, cell, wr, f.face, COL.face, COL.sel); }
      if (S.hover && S.hover.face !== undefined) { const wr = W.find((x) => x.path === S.hover.path); if (wr) facePoly(ctx, cell, wr, S.hover.face, null, COL.hover); }
    }
    // a part's edges, to chamfer: the ones a chamfer can cut brighter
    if (S.mode === 'edge') {
      const wr = W.find((x) => x.path === S.edgeObj) || (S.hover && S.hover.edgeObj && W.find((x) => x.path === S.hover.edgeObj));
      if (wr) {
        depthLines(ctx, cell, wr.edges.filter((e) => e.convex).map((e) => [wr.vs[e.a], wr.vs[e.b]]), COL.wire, COL.wireDim, 1.2);
        depthLines(ctx, cell, wr.edges.filter((e) => !e.convex).map((e) => [wr.vs[e.a], wr.vs[e.b]]), 'rgba(110,150,130,0.6)', null, 1);
        if (wr.path === S.edgeObj) depthLines(ctx, cell, S.edges.map(([a, b]) => [wr.vs[a], wr.vs[b]]), COL.edge, 'rgba(255,140,40,0.45)', 3.2);
      }
      if (S.hover && S.hover.edge) { const hw = W.find((x) => x.path === S.hover.edgeObj); if (hw) depthLines(ctx, cell, [[hw.vs[S.hover.edge[0]], hw.vs[S.hover.edge[1]]]], COL.hover, 'rgba(140,240,255,0.4)', 2.6); }
    }
    if (cutOn()) drawCut(ctx, cell);
    if (S.showAxes) drawAxes(ctx, cell);
    if (S.showSnaps) drawSnaps(ctx, cell);
    if (S.sweepPreview) drawSweepPath(ctx, cell);
    drawGizmo(ctx, cell);
    drawRefTools(ctx, cell);
    drawTriad(ctx, cell);
    if (!partPolys.length && !rooms.length && cell.kind === S.active) {
      ctx.fillStyle = COL.dim; ctx.font = '13px ui-monospace, Menlo, Consolas, monospace'; ctx.textAlign = 'center';
      ctx.fillText(S.scope ? 'This prefab is empty: add parts from Build.' : 'Nothing here yet: add a part from Build → Add a part (right).', w / 2, hh / 2);
      ctx.textAlign = 'start';
    }
  }
  function facePoly(ctx, cell, wr, face, fill, stroke) {
    const f = wr.mesh.faces[face];
    if (!f) return;
    const pts = f.loop.map((k) => proj(cell, wr.vs[k]));
    if (pts.some((p) => !p)) return;
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke();
  }
  function arrowHead(ctx, a, b, size) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
    ctx.beginPath();
    ctx.moveTo(b[0] + ux * size, b[1] + uy * size);
    ctx.lineTo(b[0] - uy * size * 0.55, b[1] + ux * size * 0.55);
    ctx.lineTo(b[0] + uy * size * 0.55, b[1] - ux * size * 0.55);
    ctx.closePath(); ctx.fill();
  }
  /** Every root's snap points, worked out once for each change of the design (none to look for in most). */
  let snapKey = null, snapList = [];
  function allSnaps() {
    const key = `${S.version}|${S.scope}`;
    if (key === snapKey) return snapList;
    snapKey = key; snapList = [];
    const any = [...S.design.objects, ...S.design.prefabs.flatMap((p) => p.objects)].some((o) => o.snaps && o.snaps.length);
    if (any) for (const rid of E.design.rootsOf(S.design, { scope: S.scope })) { try { snapList.push([rid, E.snaps.snapsOf(S.design, rid, { scope: S.scope })]); } catch { /* a broken one shows nothing */ } }
    return snapList;
  }
  function drawSnaps(ctx, cell) {
    const list0 = allSnaps();
    if (!list0.length) return;
    const set = selectedSet();
    ctx.font = '10px ui-monospace, Menlo, Consolas, monospace';
    for (const [rid, list] of list0) {
      for (const s of list) {
        const p = proj(cell, s.position);
        if (!p) continue;
        const mpp = C.metersPerPixel(cell.B, s.position), q = proj(cell, add(s.position, scale(s.direction, 22 * mpp))), u = proj(cell, add(s.position, scale(s.up, 10 * mpp)));
        const mine = set.has(rid) || S.sel.some((id) => s.key === id || s.key.startsWith(id));
        ctx.strokeStyle = COL.snap; ctx.fillStyle = COL.snap; ctx.lineWidth = mine ? 2 : 1.2;
        if (q) { ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke(); arrowHead(ctx, [p.x, p.y], [q.x, q.y], 5); }
        if (u) { ctx.strokeStyle = COL.snapUp; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(u.x, u.y); ctx.stroke(); }
        const r = mine ? 5 : 3.5;
        ctx.beginPath(); ctx.moveTo(p.x, p.y - r); ctx.lineTo(p.x + r, p.y); ctx.lineTo(p.x, p.y + r); ctx.lineTo(p.x - r, p.y); ctx.closePath();
        ctx.fillStyle = mine ? COL.snap : 'rgba(255,134,208,0.7)'; ctx.fill();
        if (mine) { ctx.fillStyle = COL.snapUp; ctx.fillText(s.name, p.x + 7, p.y - 6); }
      }
    }
  }
  let axesKey = null, axesList = [];
  function drawAxes(ctx, cell) {
    const key = `${S.version}|${S.scope}|${S.poseTick || 0}`;
    if (key !== axesKey) {
      axesKey = key;
      const any = [...S.design.objects, ...S.design.prefabs.flatMap((p) => p.objects)].some((o) => o.axes && o.axes.length);
      try { axesList = any ? E.scene.everyObject(S.design, { scope: S.scope }).filter((e) => e.object.axes && e.object.axes.length) : []; } catch { axesList = []; }
    }
    const all = axesList;
    if (!all.length) return;
    ctx.font = '10px ui-monospace, Menlo, Consolas, monospace';
    for (const e of all) for (const a of e.object.axes || []) {
      const o = m4Point(e.matrix, a.origin), d = norm(m4Dir(e.matrix, a.direction)), mpp = C.metersPerPixel(cell.B, o);
      const L = 84 * mpp, R = 34 * mpp;
      const p0 = proj(cell, add(o, scale(d, -L))), p1 = proj(cell, add(o, scale(d, L)));
      ctx.strokeStyle = COL.axis; ctx.fillStyle = COL.axis; ctx.lineWidth = 1.6;
      if (p0 && p1) { ctx.setLineDash([6, 4]); ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke(); ctx.setLineDash([]); arrowHead(ctx, [p0.x, p0.y], [p1.x, p1.y], 8); }
      // a ring round the axis, its limits drawn thicker and where it's turned to marked
      const b1 = norm(Math.abs(d[0]) < 0.9 ? cross(d, [1, 0, 0]) : cross(d, [0, 1, 0])), b2 = cross(d, b1);
      const at = (deg) => { const t = (deg * Math.PI) / 180; return proj(cell, add(o, add(scale(b1, R * Math.cos(t)), scale(b2, R * Math.sin(t))))); };
      ctx.beginPath();
      for (let i = 0; i <= 48; i++) { const p = at((i * 360) / 48); if (!p) continue; if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); }
      ctx.lineWidth = 1.2; ctx.stroke();
      if (a.min !== null && a.max !== null && a.min !== undefined && a.max !== undefined) {
        ctx.beginPath();
        const n = Math.max(2, Math.ceil((a.max - a.min) / 6));
        for (let i = 0; i <= n; i++) { const p = at(a.min + ((a.max - a.min) * i) / n); if (!p) continue; if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); }
        ctx.lineWidth = 3.5; ctx.stroke();
      }
      const op = proj(cell, o), pm = at(a.preview || 0);
      if (op && pm) { ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(op.x, op.y); ctx.lineTo(pm.x, pm.y); ctx.stroke(); }
      if (p1) ctx.fillText(`${a.name} ${num(a.preview || 0, 1)}°`, p1.x + 6, p1.y);
    }
  }
  /**
   * The cut: its outline where the plane meets the faces, and in a view that sees the plane edge on, the plane itself
   * as a dashed line with its place.
   */
  function drawCut(ctx, cell) {
    const c = cutOn();
    depthLines(ctx, cell, section, COL.cut, COL.cutHidden, 1.4, { clip: false });
    const k = { x: 0, y: 1, z: 2 }[c.axis], B = cell.B;
    if (!B.flat || Math.abs(B.f[k]) > 0.5) return;
    // the plane's trace across the view: along the view's other axis, through the cut's place
    const along = Math.abs(B.r[k]) > 0.5 ? B.u : B.r, mid = [...S.cams[cell.kind].target];
    mid[k] = c.at;
    const span = S.cams[cell.kind].span * 2, a = add(mid, scale(along, -span)), b = add(mid, scale(along, span));
    const pa = proj(cell, a), pb = proj(cell, b);
    if (!pa || !pb) return;
    ctx.save();
    ctx.strokeStyle = COL.cut; ctx.lineWidth = 1.2; ctx.setLineDash([8, 5]);
    ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
    ctx.setLineDash([]); ctx.fillStyle = COL.cut; ctx.font = '11px ui-monospace, Menlo, Consolas, monospace';
    const m = proj(cell, mid);
    if (m) ctx.fillText(`cut ${c.axis.toUpperCase()} ${num(c.at, 3)} m · ${c.flip ? 'below' : 'above'} hidden`, Math.min(cell.w - 230, Math.max(8, m.x + 8)), m.y - 6);
    ctx.restore();
  }
  function drawSweepPath(ctx, cell) {
    const at = app.placement(), pts = S.sweepPreview.points.map((p) => proj(cell, [p[0] + at[0], p[1] + at[1], p[2] + at[2]]));
    ctx.strokeStyle = '#96f0be'; ctx.fillStyle = '#96f0be'; ctx.lineWidth = 1.6; ctx.setLineDash([5, 4]);
    ctx.beginPath();
    let started = false;
    for (const p of [...pts, ...(S.sweepPreview.closed ? [pts[0]] : [])]) { if (!p) { started = false; continue; } if (started) ctx.lineTo(p.x, p.y); else { ctx.moveTo(p.x, p.y); started = true; } }
    ctx.stroke(); ctx.setLineDash([]);
    pts.forEach((p, i) => { if (p) { ctx.beginPath(); ctx.arc(p.x, p.y, i ? 3 : 4.5, 0, Math.PI * 2); ctx.fill(); } });
  }

  // ───── the gizmo ─────
  function gizmoFrame(cell) {
    if (S.mode !== 'object' || S.tool === 'select' || !S.sel.length) return null;
    const o = app.o, top = E.design.topLevel(S.design, S.sel, o);
    if (!top.length) return null;
    const first = top[0];
    let origin;
    if (S.pivot === 'center') origin = E.scene.selectionCenter(S.design, top, o);
    else if (S.pivot === 'world' && S.tool !== 'move') origin = [0, 0, 0];
    else origin = E.design.worldPosition(S.design, first, o);
    let axes;
    if (S.tool === 'scale' || S.space === 'object') axes = E.transform.objectBasis(S.design, first, o);
    else if (S.space === 'camera') axes = [cell.B.r, cell.B.u, cell.B.f];
    else axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    return { origin, axes: cleanAxes(axes), ids: top };
  }
  function drawGizmo(ctx, cell) {
    const g = gizmoFrame(cell);
    cell.gizmo = g;
    cell.handles = g ? handles(cell.B, cell.w, cell.h, g.origin, g.axes, S.tool) : [];
    const live = drag && drag.kind === 'gizmo' && drag.cell === cell ? drag.hd.id : null;
    for (const hd of cell.handles) {
      const hot = hd.id === live || hd.id === cell.hoverHandle;
      const col = hd.axis >= 0 ? AXIS_COLORS[AXIS_NAMES[hd.axis]] : '#dfe9e4';
      ctx.strokeStyle = hot ? COL.active : col; ctx.fillStyle = hot ? COL.active : col;
      if (hd.kind === 'ring') {
        const o = cell.gizmo.origin;
        for (let i = 0; i + 1 < hd.pts.length; i++) {
          const back = dot(sub(hd.world[i], o), cell.B.f) > 1e-9;
          ctx.globalAlpha = back ? 0.3 : 1;
          ctx.lineWidth = hot ? 3.2 : 2.2;
          ctx.beginPath(); ctx.moveTo(hd.pts[i][0], hd.pts[i][1]); ctx.lineTo(hd.pts[i + 1][0], hd.pts[i + 1][1]); ctx.stroke();
        }
        ctx.globalAlpha = 1;
      } else if (hd.kind === 'arrow' || hd.kind === 'stretch') {
        ctx.lineWidth = hot ? 3.4 : 2.4;
        ctx.beginPath(); ctx.moveTo(hd.pts[0][0], hd.pts[0][1]); ctx.lineTo(hd.pts[1][0], hd.pts[1][1]); ctx.stroke();
        if (hd.kind === 'arrow') arrowHead(ctx, hd.pts[0], hd.pts[1], 11);
        else ctx.fillRect(hd.pts[1][0] - 5, hd.pts[1][1] - 5, 10, 10);
        ctx.font = 'bold 11px ui-monospace, Menlo, Consolas, monospace';
        const dx = hd.pts[1][0] - hd.pts[0][0], dy = hd.pts[1][1] - hd.pts[0][1], l = Math.hypot(dx, dy) || 1;
        ctx.fillText(hd.id.toUpperCase(), hd.pts[1][0] + (dx / l) * 18 - 4, hd.pts[1][1] + (dy / l) * 18 + 4);
      } else {
        ctx.lineWidth = hot ? 2.6 : 1.6;
        if (hd.kind === 'uniform') ctx.fillRect(hd.at[0] - 6, hd.at[1] - 6, 12, 12);
        else ctx.strokeRect(hd.at[0] - 7, hd.at[1] - 7, 14, 14);
      }
    }
  }
  function drawTriad(ctx, cell) {
    const ox = 30, oy = cell.h - 34, B = cell.B;
    const list = [0, 1, 2].map((k) => { const e = [0, 0, 0]; e[k] = 1; return { k, x: dot(e, B.r), y: -dot(e, B.u), z: dot(e, B.f) }; }).sort((a, b) => b.z - a.z);
    ctx.font = 'bold 10px ui-monospace, Menlo, Consolas, monospace';
    for (const a of list) {
      const col = AXIS_COLORS[AXIS_NAMES[a.k]];
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + a.x * 20, oy + a.y * 20); ctx.stroke();
      if (Math.hypot(a.x, a.y) > 0.2) ctx.fillText(AXIS_NAMES[a.k].toUpperCase(), ox + a.x * 27 - 3, oy + a.y * 27 + 4);
      else { ctx.beginPath(); ctx.arc(ox, oy, 3, 0, Math.PI * 2); a.z > 0 ? ctx.stroke() : ctx.fill(); ctx.fillText(AXIS_NAMES[a.k].toUpperCase(), ox + 6, oy - 5); }
    }
  }

  // ───── the mouse ─────
  function wire(cell) {
    const ov = cell.ov;
    ov.addEventListener('contextmenu', (e) => e.preventDefault());
    ov.addEventListener('pointerdown', (e) => onDown(cell, e));
    ov.addEventListener('pointermove', (e) => onMove(cell, e));
    ov.addEventListener('pointerup', (e) => onUp(cell, e));
    ov.addEventListener('pointercancel', () => { if (drag && (drag.kind === 'gizmo' || drag.kind === 'ref')) cancelDrag(); drag = null; });
    ov.addEventListener('wheel', (e) => onWheel(cell, e), { passive: false });
    ov.addEventListener('dblclick', (e) => { const p = pos(cell, e); click(cell, p.x, p.y, { alt: true, shift: e.shiftKey }); });
    ov.addEventListener('pointerleave', () => { if (!drag) { cell.hoverHandle = null; S.hover = null; readout(''); invalidate(true); } });
  }
  const pos = (cell, e) => { const r = cell.ov.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  function setActive(cell) {
    if (S.active === cell.kind) return;
    S.active = cell.kind;
    for (const c of cells.values()) c.el.classList.toggle('active', c === cell);
    if (S.tab === 'refs') app.refresh();
  }
  function onDown(cell, e) {
    setActive(cell);
    const { x, y } = pos(cell, e);
    cell.ov.setPointerCapture(e.pointerId);
    if (e.button === 0 && cell.handles.length && !e.altKey) {
      const hit = hitHandle(cell.handles, x, y);
      if (hit) { startGizmo(cell, hit, x, y); return; }
    }
    if (e.button === 1) e.preventDefault();
    if (e.button === 0 && !e.altKey && !e.shiftKey && cell.kind !== 'persp') {
      if (S.refPick) { if (S.refPick.view === cell.kind && refOf(cell.kind)) pickRefPoint(cell, x, y); else app.status(`Set scale: click on the ${C.VIEW_NAMES[S.refPick.view]} view's picture (Esc cancels).`, 'info'); return; }
      const r = refGrab(cell, x, y);
      if (r) {
        app.undo.begin('design', 'Move reference');
        drag = { kind: 'ref', cell, view: cell.kind, x0: x, y0: y, x, y, rx: r.x, ry: r.y };
        return;
      }
    }
    drag = { kind: 'press', cell, button: e.button, x0: x, y0: y, x, y, shift: e.shiftKey, alt: e.altKey };
  }
  function onMove(cell, e) {
    const { x, y } = pos(cell, e);
    if (!drag) { hover(cell, x, y); return; }
    if (drag.cell !== cell) return;
    const dx = x - drag.x, dy = y - drag.y;
    if (drag.kind === 'press') {
      if (Math.hypot(x - drag.x0, y - drag.y0) < 4) return;
      drag.kind = drag.button === 1 || e.shiftKey || cell.kind !== 'persp' ? 'pan' : 'orbit';
    }
    const cam = S.cams[cell.kind];
    if (drag.kind === 'orbit') { C.orbit(cam, dx, dy); invalidate(); }
    else if (drag.kind === 'pan') { C.pan(cam, dx, dy, cell.h); invalidate(); }
    else if (drag.kind === 'gizmo') updateGizmo(x, y);
    else if (drag.kind === 'ref') {
      const r = refOf(drag.view), s = planeXf(cell).s;
      if (r) { r.x = drag.rx + (x - drag.x0) / s; r.y = drag.ry - (y - drag.y0) / s; S.refTick++; invalidate(true); readout(`reference at ${num(r.x, 3)}, ${num(r.y, 3)} m`); }
    }
    drag.x = x; drag.y = y;
  }
  function onUp(cell, e) {
    if (!drag) return;
    const { x, y } = pos(cell, e), d = drag;
    drag = null;
    if (d.kind === 'press' && d.button === 0) click(cell, x, y, { shift: d.shift || e.shiftKey, alt: d.alt || e.altKey });
    else if (d.kind === 'gizmo') endGizmo(d);
    else if (d.kind === 'ref') { const made = app.undo.end(); if (made) { app.changed(); app.status('Reference moved (one undo step). Lock it to click through to the model.', 'ok'); } }
  }
  function onWheel(cell, e) {
    e.preventDefault();
    setActive(cell);
    const { x, y } = pos(cell, e);
    const f = Math.exp(Math.max(-0.5, Math.min(0.5, e.deltaY * (e.deltaMode === 1 ? 0.04 : 0.0013))));
    C.zoom(S.cams[cell.kind], f, x, y, cell.w, cell.h);
    invalidate();
  }

  function rayAt(cell, x, y) { return C.ray(cell.B, x, y, cell.w, cell.h); }
  /** What's under the mouse: the first face, its part. */
  function pickAt(cell, x, y) { ensureScene(); return pickPoly(polys, rayAt(cell, x, y)); }
  /** The outermost group of a picked object, or one level in from what's chosen. */
  function drill(id) {
    const chain = [...E.design.ancestorsOf(S.design, id, app.o).reverse(), id];
    for (let i = chain.length - 2; i >= 0; i--) if (S.sel.includes(chain[i])) return chain[i + 1];
    return chain[0];
  }
  function click(cell, x, y, { shift = false, alt = false } = {}) {
    let hit = pickAt(cell, x, y);
    // a room is there to see by: it says what it is, and isn't picked
    if (hit && hit.poly.room !== undefined && hit.poly.object === null) {
      app.status(`${hit.poly.name}: a room kept from the proposal as it was (the editor can't change rooms yet; the export writes it back). Its fittings are parts: pick them.`, 'info');
      hit = null;
      if (!shift && S.mode === 'object') app.clearSelection();
      return;
    }
    if (S.mode === 'object') {
      if (!hit) { if (!shift) app.clearSelection(); return; }
      const id = alt ? hit.poly.object : drill(hit.poly.object);
      app.select([id], { toggle: shift });
      const o = E.design.getObject(S.design, id, app.o);
      app.status(`${o.name}: ${o.prefab ? 'a copy of the prefab ' + E.prefabs.getPrefab(S.design, o.prefab).name : o.mesh ? 'a part' : 'a group'}${E.design.ancestorsOf(S.design, id, app.o).length ? ', inside ' + app.objectName(E.design.ancestorsOf(S.design, id, app.o)[0]) : ''}. ${o.mesh || o.prefab ? '' : 'Click again to go inside it; Alt+click picks a part itself.'}`, 'info');
      return;
    }
    if (S.mode === 'face') {
      if (!hit) { if (!shift) { S.faces = []; app.select([]); } return; }
      if (hit.poly.path !== hit.poly.object) { app.status('That face is inside a prefab copy: edit the prefab (left) to change it.', 'error'); return; }
      const f = { object: hit.poly.object, face: hit.poly.face }, i = S.faces.findIndex((q) => q.object === f.object && q.face === f.face);
      if (shift) { if (i >= 0) S.faces.splice(i, 1); else S.faces.push(f); } else S.faces = [f];
      S.sel = [...new Set(S.faces.map((q) => q.object))];
      app.status(`${S.faces.length} face(s) chosen. Apply a finish to them in Textures.`, 'info');
      app.refresh(); invalidate(true);
      return;
    }
    // edges
    const pk = pickEdgeAt(cell, x, y, hit);
    if (!pk) { if (!shift) { S.edges = []; app.refresh(); invalidate(true); } return; }
    if (S.edgeObj !== pk.object) { S.edgeObj = pk.object; S.edgeMesh = E.design.getObject(S.design, pk.object, app.o).mesh; S.edges = []; S.sel = [pk.object]; }
    const k = S.edges.findIndex(([a, b]) => (a === pk.edge[0] && b === pk.edge[1]) || (a === pk.edge[1] && b === pk.edge[0]));
    if (shift) { if (k >= 0) S.edges.splice(k, 1); else S.edges.push(pk.edge); } else S.edges = [pk.edge];
    app.status(`${S.edges.length} edge(s) of ${app.objectName(S.edgeObj)} chosen${pk.convex ? '' : ' (that one turns inward: a chamfer will refuse it)'}. Chamfer them in Build.`, 'info');
    app.refresh(); invalidate(true);
  }
  /** The edge nearest the mouse on screen, of the part under it (or the part whose edges are shown). */
  function pickEdgeAt(cell, x, y, hit) {
    const W = getWires();
    const id = hit && hit.poly.object !== null && hit.poly.path === hit.poly.object ? hit.poly.object : S.edgeObj;
    const wr = id && W.find((q) => q.path === id);
    if (!wr) return null;
    const P = wr.vs.map((v) => proj(cell, v)), eye = cell.B.eye;
    let best = null;
    for (const e of wr.edges) {
      const a = P[e.a], b = P[e.b];
      if (!a || !b) continue;
      const d = segDist(x, y, [a.x, a.y], [b.x, b.y]);
      const front = e.faces.some((fi) => dot(wr.normals[fi], sub(eye, wr.vs[e.a])) > 0);
      const score = d + (front ? 0 : 8);
      if (d <= 12 && (!best || score < best.score)) best = { score, edge: [e.a, e.b], convex: e.convex, object: wr.path };
    }
    return best;
  }
  let hoverRaf = 0, hoverArgs = null;
  function hover(cell, x, y) {
    hoverArgs = [cell, x, y];
    if (hoverRaf) return;
    hoverRaf = requestAnimationFrame(() => {
      hoverRaf = 0;
      const [c, hx, hy] = hoverArgs;
      let changed = false;
      const hh = c.handles.length ? hitHandle(c.handles, hx, hy) : null, hid = hh ? hh.id : null;
      if (hid !== c.hoverHandle) { c.hoverHandle = hid; changed = true; }
      c.ov.style.cursor = hid ? 'pointer' : S.refPick && S.refPick.view === c.kind ? 'crosshair' : c.kind !== 'persp' && refGrab(c, hx, hy) ? 'move' : '';
      const hit0 = pickAt(c, hx, hy), room = hit0 && hit0.poly.object === null ? hit0.poly : null, hit = room ? null : hit0;
      let hv = null;
      if (S.mode === 'face' && hit && hit.poly.path === hit.poly.object) hv = { path: hit.poly.path, face: hit.poly.face };
      if (S.mode === 'edge') { const pk = pickEdgeAt(c, hx, hy, hit); if (pk) hv = { edgeObj: pk.object, edge: pk.edge }; }
      if (JSON.stringify(hv) !== JSON.stringify(S.hover || null)) { S.hover = hv; changed = true; }
      // where the mouse is: on the face under it, else on the grid's plane
      let p = hit0 ? hit0.point : null;
      if (!p) { const n = c.kind === 'front' ? [1, 0, 0] : c.kind === 'side' ? [0, 1, 0] : [0, 0, 1]; p = planeHit([0, 0, 0], n, rayAt(c, hx, hy)); }
      const what = room ? `room: ${room.name} · ` : hit ? (hit.poly.path === hit.poly.object ? app.objectName(hit.poly.object) : app.objectName(hit.poly.object) + ' (prefab copy)') + ' · ' : '';
      readout(p ? `${what}x ${num(p[0], 3)}  y ${num(p[1], 3)}  z ${num(p[2], 3)}` : '');
      if (changed) invalidate(true);
    });
  }
  function readout(text) { const el = document.getElementById('readout'); if (el) el.textContent = text; }

  // ───── dragging a gizmo ─────
  function startGizmo(cell, hd, x, y) {
    const g = cell.gizmo;
    if (!g) return;
    const label = { arrow: 'Move', free: 'Move', ring: 'Rotate', stretch: 'Scale', uniform: 'Scale' }[hd.kind];
    app.undo.begin('design', label);
    const before = app.undo.histories.design.open.before, r0 = rayAt(cell, x, y), camera = C.cameraSpace(cell.B), o = app.o;
    drag = { kind: 'gizmo', cell, hd, x0: x, y0: y, x, y, before, ids: g.ids, origin: g.origin, camera, label };
    if (hd.kind === 'arrow' || hd.kind === 'free') {
      drag.mv = E.coords.beginDrag(S.design, g.ids, { ...o, space: S.space, camera });
      if (hd.kind === 'arrow') drag.t0 = axisParam(g.origin, hd.dir, r0);
      else drag.p0 = planeHit(g.origin, cell.B.f, r0);
    } else if (hd.kind === 'ring') drag.ring = ringDrag(cell.B, cell.w, cell.h, hd, hd.ringAt, g.origin);
    invalidate(true);
  }
  function updateGizmo(x, y) {
    const d = drag, cell = d.cell, hd = d.hd, o = app.o, r = rayAt(cell, x, y);
    let say = '';
    if (hd.kind === 'arrow' || hd.kind === 'free') {
      let delta = null;
      if (hd.kind === 'arrow') { const t = axisParam(d.origin, hd.dir, r); if (t !== null && d.t0 !== null) delta = scale(hd.dir, t - d.t0); }
      else { const p = planeHit(d.origin, cell.B.f, r); if (p && d.p0) delta = sub(p, d.p0); }
      if (!delta) return;
      const used = E.coords.dragTo(S.design, d.mv, delta, { step: S.snapOn ? S.snapStep : 0, mode: 'increment' });
      say = `Move ${used.map((v) => num(v, 4)).join(', ')} m${S.snapOn ? ` (snapped to ${num(S.snapStep)} m)` : ''}`;
    } else if (hd.kind === 'ring') {
      let a = ringAngle(d.ring, x - d.x0, y - d.y0);
      if (S.snapOn) a = E.coords.roundTo(a, S.angleSnap);
      E.history.restore(S.design, d.before);
      E.transform.rotateObjects(S.design, d.ids, { ...o, axis: AXIS_NAMES[hd.axis], angle: a, space: S.space, pivot: S.pivot, camera: d.camera });
      say = `Rotate ${num(a, 2)}° about ${S.space} ${AXIS_NAMES[hd.axis].toUpperCase()}${S.snapOn ? ` (steps of ${num(S.angleSnap)}°)` : ''}`;
    } else {
      let f = stretchFactor(hd, x - d.x0, y - d.y0);
      if (S.snapOn) f = Math.max(0.1, E.coords.roundTo(f, 0.1));
      E.history.restore(S.design, d.before);
      const factor = hd.kind === 'uniform' ? f : [0, 1, 2].map((k) => (k === hd.axis ? f : 1));
      E.transform.scaleObjects(S.design, d.ids, factor, { ...o, pivot: S.pivot });
      say = `Scale ×${num(f, 3)}${hd.kind === 'uniform' ? '' : ' along its own ' + AXIS_NAMES[hd.axis].toUpperCase()}`;
    }
    S.version++;
    app.status(say, 'info');
    invalidate();
    app.refresh();
  }
  function endGizmo(d) {
    const made = app.undo.end();
    app.changed();
    if (made) app.status(`${d.label}: done (one undo step).`, 'ok');
  }
  /** Esc during a drag: everything put back. Whether there was a drag. */
  function cancelDrag() {
    if (!drag && app.refs && app.refs.cancelPick()) return true;
    if (!drag) return false;
    if (drag.kind === 'ref') { app.undo.cancel(); app.changed(); app.status('Reference move canceled.', 'info'); drag = null; invalidate(true); return true; }
    if (drag.kind === 'gizmo') { app.undo.cancel(); app.changed(); app.status(`${drag.label} canceled.`, 'info'); }
    drag = null;
    invalidate();
    return true;
  }

  // ───── framing ─────
  function frameBounds(b) {
    const ok = b && b.min.every(Number.isFinite) && b.max.every(Number.isFinite) && b.max.some((v, k) => v - b.min[k] > 1e-6);
    const bb = ok ? b : { min: [-3, -3, -1.5], max: [3, 3, 1.5] };
    const rw = root.clientWidth || 800, rh = root.clientHeight || 600;
    for (const k of C.VIEW_KINDS) {
      const c = cells.get(k), w = c && c.w ? c.w : S.layout === 'quad' ? rw / 2 : rw, hh = c && c.h ? c.h : S.layout === 'quad' ? rh / 2 : rh;
      C.frame(S.cams[k], bb, w, hh);
    }
    invalidate();
  }
  /** Everything framed: the parts, and the rooms kept with them. */
  function frameAll() {
    ensureScene();
    const pb = E.design.objectsOf(S.design, S.scope).length ? E.scene.sceneBounds(S.design, app.o) : null;
    const lo = pb ? [...pb.min] : [Infinity, Infinity, Infinity], hi = pb ? [...pb.max] : [-Infinity, -Infinity, -Infinity];
    for (const f of roomFacesList) for (const p of f.points) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
    frameBounds(lo[0] <= hi[0] ? { min: lo, max: hi } : E.scene.sceneBounds(S.design, app.o));
  }
  /** The bounds of what the views show (parts and rooms): { min, max }. */
  function shownBounds() {
    ensureScene();
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const q of partPolys) for (const p of q.pts) for (let k = 0; k < 3; k++) { if (p[k] < lo[k]) lo[k] = p[k]; if (p[k] > hi[k]) hi[k] = p[k]; }
    for (const f of roomFacesList) for (const p of f.points) for (let k = 0; k < 3; k++) { if (p[k] < lo[k]) lo[k] = p[k]; if (p[k] > hi[k]) hi[k] = p[k]; }
    return lo[0] <= hi[0] ? { min: lo, max: hi } : { min: [-1, -1, 0], max: [1, 1, 2] };
  }
  function frameSelection() { if (!S.sel.length) return frameAll(); frameBounds(E.scene.selectionBounds(S.design, S.sel, app.o)); }

  // ───── axes turning ─────
  function stepAxes(dt) {
    const run = (objs) => {
      for (const ob of objs) for (const a of ob.axes || []) {
        if (!a.speed) continue;
        const r = E.axes.stepAxis(a, a.preview || 0, dt, axisDirs.get(a.id) || 1);
        a.preview = r.angle;
        axisDirs.set(a.id, r.dirSign);
      }
    };
    run(S.design.objects);
    for (const p of S.design.prefabs) run(p.objects);
    S.poseTick = (S.poseTick || 0) + 1;
  }

  relayout();
  return { invalidate, relayout, showView, frameAll, frameSelection, frameBounds, shownBounds, cancelDrag, get polys() { ensureScene(); return polys; }, get section() { ensureScene(); return section; }, cells, timing };
}

const toView = (B, p) => { const d = sub(p, B.eye); return [dot(d, B.r), dot(d, B.u), dot(d, B.f)]; };
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** A segment cut back to the side of the cut that shows, or null if none of it does. */
function clipSeg([a, b], c) {
  const k = { x: 0, y: 1, z: 2 }[c.axis], sg = c.flip ? -1 : 1, sa = (a[k] - c.at) * sg, sb = (b[k] - c.at) * sg;
  if (sa > 0 && sb > 0) return null;
  if (sa <= 0 && sb <= 0) return [a, b];
  const p = lerp(a, b, sa / (sa - sb));
  return sa <= 0 ? [a, p] : [p, b];
}
