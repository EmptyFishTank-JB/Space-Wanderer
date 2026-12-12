// The right side of the editor, in tabs. Object: what's chosen (its name, parent, position typed in and rounded to
// the tolerance picked, its turn typed in to the angle step, its scale), moving it by an offset, turning it by an angle
// about X, Y or Z of the chosen space about the chosen pivot, the snap nudge (exactly the snap increment), solid and
// mass, the shape it was made as. Build: the primitives, the sweep (a profile picked or drawn, along a path of points,
// scaled and twisted, capped or open), the chamfer, and arranging (duplicate, delete, group, mirror). Snaps & axes:
// snap points, joining two objects by them, rotation axes and their turn shown. Textures: texpanel.js. Reference: the
// pictures under the flat views (refpanel.js).
import { h, clear, num, parseNum } from './dom.js';
import { mountTextures } from './texpanel.js';
import { mountReferences } from './refpanel.js';

const TOL_NAMES = { 1: '1 m', 0.5: '0.5 m', 0.1: '0.1 m', 0.05: '5 cm', 0.01: '1 cm', 0.005: '5 mm', 0.001: '1 mm' };
const SPACE_HINT = { world: "the world's axes (X east, Y north, Z up)", object: "each object's own axes", camera: "the view's axes (X right, Y up, Z the way it looks)" };
const KIND_NAMES = { box: 'Box', wedge: 'Wedge', cylinder: 'Cylinder', cone: 'Cone', sphere: 'Sphere', plate: 'Plate', prism: 'Prism' };
const WHOLE = new Set(['sides', 'segments', 'rings']);

export function mountPanels(app, el) {
  const { S, E } = app;
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const body = h('div', { class: 'tab-body', 'data-scroll': 'right' });
  el.append(tabs, body);
  const textures = mountTextures(app);
  const references = mountReferences(app);
  // what the forms hold between rebuilds
  S.moveBy = S.moveBy || ['0', '0', '0'];
  S.addKind = S.addKind || 'box';
  S.addParams = S.addParams || {};
  S.addFinish = S.addFinish || 'steel';
  S.sw = S.sw || { profile: 'rect', w: 1, h: 0.6, n: 8, r: 0.5, turn: 22.5, drawn: [[-0.5, -0.3], [0.5, -0.3], [0.3, 0.3], [-0.3, 0.3]], extent: 1, path: [[0, 0, 0], [4, 0, 0], [6, 2, 0]], closed: false, from: 1, to: 1, twist: 0, caps: true };
  S.chamferDist = S.chamferDist || 0.1;
  S.join = S.join || { a: null, as: null, b: null, bs: null, roll: 0 };
  S.open = S.open || { add: true, sweep: false, chamfer: true, arrange: true };

  const sec = (title, ...kids) => h('section', { class: 'sec' }, title ? h('h3', {}, title) : null, ...kids);
  /** A section that opens and shuts (remembered); the sweep's path shows in the views while its section is open. */
  const fold = (key, title, ...kids) => {
    const shown = (open) => {
      S.open[key] = open;
      if (key === 'sweep') { S.sweepPreview = open && S.tab === 'build' ? sweepPreview() : null; if (app.viewport) app.viewport.invalidate(true); }
    };
    // (noted as it's clicked, so a rebuild before the toggle lands keeps it as asked)
    const d = h('details', { class: 'sec fold', open: !!S.open[key], ontoggle: (e) => { if (e.target.isConnected && S.open[key] !== e.target.open) shown(e.target.open); } },
      h('summary', { onclick: () => shown(!d.open) }, h('h3', {}, title)), ...kids);
    return d;
  };
  const field = (label, input, hint) => h('label', { class: 'field' }, h('span', {}, label), input, hint ? h('small', { class: 'muted' }, hint) : null);
  const txt = (k, value, onchange, attrs = {}) => h('input', { type: 'text', inputmode: 'decimal', 'data-k': k, value, onchange: (e) => onchange(e.target.value, e), ...attrs });
  const sel = (k, options, value, onchange, attrs = {}) => h('select', { 'data-k': k, onchange: (e) => onchange(e.target.value), ...attrs }, options.map(([v, l]) => h('option', { value: v, selected: String(v) === String(value) }, l)));
  const btn = (label, onclick, attrs = {}) => h('button', { onclick, ...attrs }, label);
  const xyz = (k, vals, onchange) => h('div', { class: 'xyz' }, ['x', 'y', 'z'].map((a, i) => h('label', { class: 'ax ax-' + a }, h('span', {}, a.toUpperCase()), txt(`${k}-${a}`, vals[i], (v) => onchange(i, v)))));
  /**
   * A direction typed in: applied once the three boxes make one (all zero waits for the next box), or set by a button
   * (+X … −Z); it's made a unit vector.
   */
  const DIRS = [['+X', [1, 0, 0]], ['−X', [-1, 0, 0]], ['+Y', [0, 1, 0]], ['−Y', [0, -1, 0]], ['+Z', [0, 0, 1]], ['−Z', [0, 0, -1]]];
  const dirXyz = (k, vec, apply) => {
    const read = () => ['x', 'y', 'z'].map((a) => parseNum((document.querySelector(`[data-k="${k}-${a}"]`) || {}).value ?? ''));
    return h('div', {},
      xyz(k, vec.map((v) => num(v, 4)), () => { const v = read(); if (v.some((x) => x === null) || Math.hypot(...v) < 1e-9) return; apply(v); }),
      h('div', { class: 'presets' }, DIRS.map(([l, v]) => btn(l, () => apply(v), { class: 'small', title: `Along ${l}` }))));
  };
  const getO = (id) => E.design.getObject(S.design, id, app.o);

  let shownTab = null;
  const tabScroll = {};
  function refresh() {
    clear(tabs, ...[['object', 'Object'], ['build', 'Build'], ['snaps', 'Snaps & axes'], ['textures', 'Textures'], ['refs', 'Reference']].map(([k, l]) => h('button', { role: 'tab', 'aria-selected': String(S.tab === k), class: S.tab === k ? 'on' : '', onclick: () => app.setTab(k) }, l)));
    const kids = S.tab === 'object' ? objectTab() : S.tab === 'build' ? buildTab() : S.tab === 'snaps' ? snapsTab() : S.tab === 'refs' ? references.build() : textures.build();
    // each tab keeps its own scroll (a rebuild of the same tab keeps it through app.js; another tab opens where it was)
    const switched = shownTab !== S.tab;
    if (switched && shownTab) tabScroll[shownTab] = body.scrollTop;
    body.dataset.scroll = 'right-' + S.tab;
    clear(body, ...kids);
    if (switched) { body.scrollTop = tabScroll[S.tab] || 0; shownTab = S.tab; }
    // the sweep's path drawn in the views while its form is open
    const prev = S.sweepPreview;
    S.sweepPreview = S.tab === 'build' && S.open.sweep ? sweepPreview() : null;
    if (JSON.stringify(prev) !== JSON.stringify(S.sweepPreview) && app.viewport) app.viewport.invalidate(true);
  }

  // ───── Object ─────
  function objectTab() {
    if (!S.sel.length) {
      const parts = E.scene.parts(S.design, app.o).length, all = E.design.objectsOf(S.design, S.scope);
      return [sec(S.scope ? 'Prefab' : 'Design',
        h('p', {}, `${parts} part(s), ${all.filter((o) => !o.mesh && !o.prefab).length} group(s), ${all.filter((o) => o.prefab).length} prefab copy(ies); ${S.design.prefabs.length} prefab(s) in the library; ${Object.keys(S.design.finishes).length} finish(es).`),
        h('p', {}, `Mass: ${num(S.scope ? E.design.prefabMass(S.design, S.scope) : E.design.totalMass(S.design), 1)} kg.`),
        h('p', { class: 'muted' }, 'Pick an object in a view or in the list on the left to see and change it here. Build adds parts.')),
      nudgeSec()];
    }
    const one = S.sel.length === 1 ? getO(S.sel[0]) : null, out = [];
    if (one) {
      // (what it could go inside: not itself, nor anything inside it; in a design of hundreds, the groups only)
      const inside = new Set(E.design.descendantsOf(S.design, one.id, app.o));
      let parents = E.design.objectsOf(S.design, S.scope).filter((o) => o.id !== one.id && !o.prefab && !inside.has(o.id));
      if (parents.length > 300) parents = parents.filter((o) => !o.mesh || o.id === one.parent);
      const kind = one.prefab ? `a copy of the prefab ${E.prefabs.getPrefab(S.design, one.prefab).name}` : one.mesh ? `a part${one.source ? ` (${one.source.kind})` : ''}` : `a group of ${E.design.childrenOf(S.design, one.id, app.o).length}`;
      out.push(sec(null,
        field('Name', h('input', { type: 'text', 'data-k': 'obj-name', value: one.name, onchange: (e) => { const v = e.target.value.trim(); if (v) app.edit('Rename', (d) => E.design.renameObject(d, one.id, v, app.o)); } })),
        h('p', { class: 'muted' }, `${one.id} · ${kind}`),
        field('Inside', sel('obj-parent', [['', '(top level)'], ...parents.map((p) => [p.id, `${p.name}${p.mesh ? ' (a part)' : ''}`])], one.parent || '', (v) => {
          app.edit('Change parent', (d) => E.design.setParent(d, one.id, v || null, { ...app.o, keepWorld: true }));
        }), 'It stays where it is; it moves with the group from now on.')));
      if (one.proposal) out.push(proposalSec(one));
      out.push(positionSec(one), rotationSec(one), scaleSec(one));
    } else out.push(sec(`${S.sel.length} objects chosen`, h('p', { class: 'muted' }, S.sel.map((id) => app.objectName(id)).join(', '))));
    out.push(moveBySec(), rotateSec(), nudgeSec(), physicalSec(one));
    if (one && one.mesh) out.push(shapeSec(one));
    if (one && one.prefab) out.push(sec('Prefab copy',
      h('p', {}, `It shows the prefab ${E.prefabs.getPrefab(S.design, one.prefab).name}: edit the prefab and every copy follows.`),
      h('div', { class: 'row-btns' }, btn('Edit the prefab', () => app.editPrefab(one.prefab)), btn('Unlink this copy', () => app.unlink(one.id), { title: 'It becomes a group of its own, no longer following the prefab' }))));
    if (one && !one.mesh && !one.prefab) out.push(sec('Group', h('div', { class: 'row-btns' }, btn('Ungroup', app.ungroup), btn('Make a prefab of it…', app.makePrefab))));
    return out;
  }
  /** Where a part (or a room's group) came from in a proposal, and what the export does with it. */
  function proposalSec(o) {
    const P = o.proposal;
    if ('room' in P && !o.mesh) return sec('From the proposal', h('p', { class: 'muted' }, `The fittings of the room ${P.room ?? '(none named)'}. A part put in this group is exported as a fitting of that room.`));
    const what = P.kind === 'faces' ? `${o.mesh.faces.length} of its ${P.list} polygons` : `a ${P.kind === 'box' ? 'beveled box' : 'panel with a depth'} of its ${P.list} (${P.record.id})`;
    const room = P.list === 'interior' ? (P.fields && P.fields.room) ?? (P.record && P.record.room) : null;
    return sec('From the proposal', h('p', { class: 'muted' }, `${what}${room ? `, in the room ${room}` : ''}. ${P.kind === 'faces' ? 'Each face is written back as its own record, with its corners as they are now.' : 'While it is only moved, or painted (one finish for its faces, one for its bevels), it is written back as that record; changed otherwise, as the polygons it is.'}`));
  }
  function positionSec(o) {
    const p = E.coords.getPosition(S.design, o.id, { ...app.o, space: S.posSpace });
    const set = (vals) => {
      const r = app.edit('Set position', (d) => E.coords.setPosition(d, o.id, vals, { ...app.o, tolerance: S.tol, space: S.posSpace }));
      if (Array.isArray(r)) app.status(`Position ${r.map((v) => num(v)).join(', ')} m (${S.posSpace === 'world' ? 'world' : "the parent's frame"}), rounded to ${TOL_NAMES[S.tol]}.`, 'ok');
    };
    return sec('Position (m)',
      xyz('pos', p.map((v) => num(v)), (i, v) => { const vals = [null, null, null]; if (parseNum(v) === null) { app.status('A coordinate must be a number.', 'error'); app.refresh(); return; } vals[i] = parseNum(v); set(vals); }),
      h('div', { class: 'row' },
        field('Tolerance', sel('pos-tol', E.coords.TOLERANCES.map((t) => [t, TOL_NAMES[t]]), S.tol, (v) => { S.tol = Number(v); app.savePrefs(); app.refresh(); })),
        field('In', sel('pos-space', [['world', 'world'], ['local', "parent's frame"]], S.posSpace, (v) => { S.posSpace = v; app.savePrefs(); app.refresh(); })),
        btn('Round all', () => set(p), { title: 'Each coordinate rounded to the tolerance', class: 'align-end' })),
      h('small', { class: 'muted' }, 'A coordinate typed in is rounded to the tolerance.'));
  }
  function rotationSec(o) {
    const a = E.coords.getAngles(S.design, o.id, app.o);
    return sec('Rotation (degrees, about X then Y then Z)',
      xyz('rot', a.map((v) => num(v, 4)), (i, v) => {
        const n = parseNum(v);
        if (n === null) { app.status('An angle must be a number.', 'error'); app.refresh(); return; }
        const vals = [null, null, null]; vals[i] = n;
        const r = app.edit('Set rotation', (d) => E.coords.setAngles(d, o.id, vals, { ...app.o, step: S.angleTol }));
        if (Array.isArray(r)) app.status(`Rotation ${r.map((x) => num(x, 4)).join(', ')}°, rounded to ${S.angleTol}°.`, 'ok');
      }),
      field('Angle step', sel('rot-step', E.coords.ANGLE_STEPS.map((s) => [s, `${s}°`]), S.angleTol, (v) => { S.angleTol = Number(v); app.savePrefs(); app.refresh(); })));
  }
  function scaleSec(o) {
    return sec('Scale',
      xyz('scl', o.transform.scale.map((v) => num(v)), (i, v) => {
        const n = parseNum(v);
        if (n === null || n === 0) { app.status('A scale must be a number other than zero.', 'error'); app.refresh(); return; }
        app.edit('Set scale', (d) => { const ob = E.design.getObject(d, o.id, app.o); ob.transform.scale = ob.transform.scale.map((s, k) => (k === i ? n : s)); });
      }),
      h('div', { class: 'row-btns' },
        btn('Apply scale', () => app.edit('Apply scale', (d) => E.design.applyScale(d, o.id, app.o)), { title: 'Fold the scale into the shape: the scale becomes 1, 1, 1 and nothing moves', disabled: o.transform.scale.every((v) => v === 1) }),
        btn('Reset', () => app.edit('Reset scale', (d) => { E.design.getObject(d, o.id, app.o).transform.scale = [1, 1, 1]; }))));
  }
  function moveBySec() {
    return sec('Move by (m)',
      xyz('mb', S.moveBy, (i, v) => { S.moveBy[i] = v; }),
      h('div', { class: 'row' },
        btn('Move', () => {
          const off = S.moveBy.map((v) => parseNum(v) || 0);
          const r = app.edit('Move by', (d) => E.coords.moveBy(d, S.sel, off, { ...app.o, tolerance: S.tol, space: S.space, camera: app.camera() }));
          if (Array.isArray(r)) app.status(`Moved ${r.map((v) => num(v)).join(', ')} m along ${SPACE_HINT[S.space]} (rounded to ${TOL_NAMES[S.tol]}).`, 'ok');
        }, { class: 'primary' }),
        h('small', { class: 'muted' }, `Along ${SPACE_HINT[S.space]}; rounded to ${TOL_NAMES[S.tol]}.`)));
  }
  function spacePivot() {
    return h('div', { class: 'row' },
      field('Space', sel('sp-space', E.transform.SPACES.map((s) => [s, s]), S.space, (v) => { S.space = v; app.savePrefs(); app.refresh(); app.viewport.invalidate(true); })),
      field('Pivot', sel('sp-pivot', [['origin', 'own origins'], ['center', 'selection center'], ['world', 'world origin']], S.pivot, (v) => { S.pivot = v; app.savePrefs(); app.refresh(); app.viewport.invalidate(true); })));
  }
  function rotateSec() {
    const turn = (axis, sign) => {
      const a = (parseNum(S.rotateBy) || 0) * sign;
      if (!a) { app.status('Type an angle to turn by.', 'error'); return; }
      const r = app.edit(`Rotate ${a > 0 ? '+' : ''}${a}° about ${axis.toUpperCase()}`, (d) => { E.transform.rotateObjects(d, S.sel, { ...app.o, axis, angle: a, space: S.space, pivot: S.pivot, camera: app.camera() }); });
      if (!(r && r.ok === false)) app.status(`Turned ${num(a)}° about the ${S.space} ${axis.toUpperCase()} axis${S.space === 'camera' ? ` (the ${S.active} view's)` : ''}, about ${{ origin: "each one's own origin", center: "the selection's center", world: 'the world origin' }[S.pivot]}.`, 'ok');
    };
    return sec('Rotate by',
      h('div', { class: 'row' }, field('Angle (°)', txt('rb-angle', String(S.rotateBy), (v) => { S.rotateBy = parseNum(v) ?? S.rotateBy; app.savePrefs(); }, { class: 'w5' })),
        h('div', { class: 'turns' }, ['x', 'y', 'z'].map((a) => h('div', { class: 'pair ax-' + a }, btn(`${a.toUpperCase()}−`, () => turn(a, -1), { title: `Turn −angle about ${a.toUpperCase()}` }), btn(`${a.toUpperCase()}+`, () => turn(a, 1), { title: `Turn +angle about ${a.toUpperCase()}` }))))),
      spacePivot(),
      h('small', { class: 'muted' }, `About ${SPACE_HINT[S.space]}. A positive turn goes by the right-hand rule in the ship's numbers (about Z: X toward Y).`));
  }
  function nudgeSec() {
    const has = S.sel.length > 0;
    return sec('Snap increment and nudge',
      h('div', { class: 'row' },
        field('Increment (m)', txt('ng-step', num(S.snapStep), (v) => { const n = parseNum(v); if (n > 0) { S.snapStep = n; app.savePrefs(); app.status(`Snap increment ${num(n)} m.`, 'info'); } else app.status('The snap increment must be more than zero.', 'error'); app.refresh(); }, { class: 'w5' })),
        h('div', { class: 'turns' }, ['x', 'y', 'z'].map((a) => h('div', { class: 'pair ax-' + a }, btn(`−${a.toUpperCase()}`, () => app.nudge(a, -1), { disabled: !has, title: `Nudge −${a.toUpperCase()} by exactly the increment` }), btn(`+${a.toUpperCase()}`, () => app.nudge(a, 1), { disabled: !has, title: `Nudge +${a.toUpperCase()} by exactly the increment` }))))),
      h('small', { class: 'muted' }, `Moves exactly ${num(S.snapStep)} m along ${SPACE_HINT[S.space]}, whatever the coordinates were (nothing rounded). Keys: arrows for X and Y, PgUp/PgDn for Z. Drags snap to it when Snap is on.`));
  }
  function physicalSec(one) {
    const objs = S.sel.map(getO), solid = objs.every((o) => o.solid), mixed = !solid && objs.some((o) => o.solid);
    const box = h('input', { type: 'checkbox', checked: solid, onchange: (e) => app.edit(e.target.checked ? 'Make solid' : 'Make not solid', (d) => E.design.setSolid(d, S.sel, e.target.checked, app.o)) });
    box.indeterminate = mixed;
    return sec('Physical',
      h('label', { class: 'check' }, box, 'Solid (things collide with it)'),
      one ? h('div', { class: 'row' },
        field('Own mass (kg)', txt('mass', num(one.mass), (v) => { const n = parseNum(v); if (n === null || n < 0) { app.status('A mass is a number, zero or more.', 'error'); app.refresh(); return; } app.edit('Set mass', (d) => E.design.setMass(d, one.id, n, app.o)); }, { class: 'w7' })),
        h('p', { class: 'muted align-end' }, `With all inside it: ${num(E.design.massOf(S.design, one.id, app.o), 2)} kg`)) : h('p', { class: 'muted' }, `Together: ${num(S.sel.reduce((s, id) => s + E.design.massOf(S.design, id, app.o), 0), 2)} kg`));
  }
  function shapeSec(o) {
    const info = E.ops.meshInfo(S.design, o.id, app.o), out = [];
    if (o.source && o.source.kind !== 'sweep') {
      const form = paramForm(`sh-${o.id}`, o.source.kind, { ...o.source.params });
      out.push(h('p', { class: 'muted' }, `Made as a ${o.source.kind}: change its measurements and rebuild it (its painted faces kept where the faces stay the same).`), form.el,
        btn('Rebuild', () => { const r = app.edit(`Rebuild ${o.source.kind}`, (d) => E.ops.rebuild(d, o.id, form.read(), app.o)); if (r && r.ok) app.status(`${o.name} rebuilt.`, 'ok'); }, { class: 'primary' }));
    } else if (o.source && o.source.kind === 'sweep') {
      out.push(h('p', { class: 'muted' }, 'A sweep: load it into Build → Sweep to change it.'), btn('Edit the sweep', () => { loadSweep(o); app.setTab('build'); }));
    } else out.push(h('p', { class: 'muted' }, 'Its shape has been changed since it was made (a chamfer, a scale applied): it is a mesh now.'));
    const counts = {};
    for (const f of o.mesh.faces) counts[f.finish] = (counts[f.finish] || 0) + 1;
    out.push(h('p', {}, `${info.vertices} corners, ${info.faces} faces, ${info.closed ? `closed, ${num(info.volume, 4)} m³` : 'open (not closed)'}, ${num(info.area, 3)} m² of surface.`),
      h('p', { class: 'muted' }, `Finishes: ${Object.entries(counts).map(([k, n]) => `${k} ×${n}`).join(', ')}`),
      info.problems.length ? h('ul', { class: 'warn' }, info.problems.slice(0, 4).map((p) => h('li', {}, p))) : null);
    return sec('Shape', ...out);
  }
  /** A form for a primitive's parameters: { el, read() }. */
  function paramForm(key, kind, params) {
    const rows = [], readers = [];
    for (const [k, v] of Object.entries({ ...E.primitives.PRIMITIVES[kind], ...params })) {
      if (k === 'finish') continue;
      if (Array.isArray(v) && Array.isArray(v[0])) {
        const ta = h('textarea', { 'data-k': `${key}-${k}`, rows: Math.min(8, v.length + 1), spellcheck: 'false' }, v.map((p) => p.join(' ')).join('\n'));
        rows.push(field(`${k} (x y per line, m)`, ta));
        readers.push(() => [k, ta.value.split('\n').map((l) => l.trim().split(/[\s,;]+/).map(Number)).filter((p) => p.length >= 2 && p.every(Number.isFinite)).map((p) => p.slice(0, 2))]);
      } else if (Array.isArray(v)) {
        const ins = v.map((x, i) => txt(`${key}-${k}-${i}`, num(x), () => {}, { class: 'w5' }));
        rows.push(field(`${k} (${'xyz'.slice(0, v.length).split('').join(', ')}, m)`, h('div', { class: 'xyz' }, ins)));
        readers.push(() => [k, ins.map((i) => parseNum(i.value))]);
      } else {
        const inp = txt(`${key}-${k}`, num(v), () => {}, { class: 'w5' });
        rows.push(field(`${k}${WHOLE.has(k) ? '' : ' (m)'}`, inp));
        readers.push(() => [k, WHOLE.has(k) ? Math.round(parseNum(inp.value)) : parseNum(inp.value)]);
      }
    }
    return { el: h('div', { class: 'params' }, rows), read: () => Object.fromEntries(readers.map((r) => r())) };
  }

  // ───── Build ─────
  function buildTab() {
    return [addSec(), sweepSec(), chamferSec(), arrangeSec()];
  }
  function finishSelect(k) {
    return sel(k, Object.entries(S.design.finishes).map(([id, f]) => [id, `${id} · ${f.label}`]), S.addFinish, (v) => { S.addFinish = v; });
  }
  function addSec() {
    const kind = S.addKind, form = paramForm(`add-${kind}`, kind, S.addParams[kind] || {});
    if (!S.design.finishes[S.addFinish]) S.addFinish = Object.keys(S.design.finishes)[0];
    return fold('add', 'Add a part',
      h('div', { class: 'kinds' }, Object.keys(E.primitives.PRIMITIVES).map((k) => h('button', { 'aria-pressed': String(k === kind), onclick: () => { S.addKind = k; app.refresh(); } }, KIND_NAMES[k] || k))),
      form.el,
      field('Finish', finishSelect('add-finish')),
      btn(`Add a ${KIND_NAMES[kind].toLowerCase()}`, () => {
        const params = form.read();
        S.addParams[kind] = params;
        const at = app.placement();
        const id = app.edit(`Add ${kind}`, (d) => E.design.addPrimitive(d, kind, params, { ...app.o, finish: S.addFinish, transform: { position: at } }));
        if (typeof id === 'string') { app.select([id]); app.status(`Added ${app.objectName(id)} at ${at.map((v) => num(v)).join(', ')} (the view's center).`, 'ok'); }
      }, { class: 'primary', 'data-k': 'add-go' }),
      h('small', { class: 'muted' }, "It goes at the view's center (on the snap increment). Its measurements can be changed later in Object → Shape."));
  }

  // the sweep
  function sweepProfile() {
    const w = S.sw;
    if (w.profile === 'rect') return E.sweep.profiles.rect(Number(w.w) || 1, Number(w.h) || 1);
    if (w.profile === 'ngon') return E.sweep.profiles.ngon(Math.max(3, Math.round(Number(w.n) || 8)), Number(w.r) || 0.5, Number(w.turn) || 0);
    return w.drawn.map((p) => [...p]);
  }
  function sweepOpts() {
    const w = S.sw, from = Number(w.from), to = Number(w.to);
    return { profile: sweepProfile(), path: w.path.map((p) => p.map(Number)), closed: !!w.closed, scale: from === to ? from : { from, to }, twist: Number(w.twist) || 0, caps: !!w.caps, finish: S.addFinish };
  }
  /** The sweep's path for the views (from where it will be placed: the view's center, read as it's drawn). */
  function sweepPreview() {
    return { points: S.sw.path.map((p) => p.map(Number)), closed: !!S.sw.closed };
  }
  function loadSweep(o) {
    const p = o.source.params;
    S.sw = { ...S.sw, profile: 'drawn', drawn: p.profile.map((q) => [...q]), extent: Math.max(0.5, ...p.profile.flat().map(Math.abs)) * 1.25, path: p.path.map((q) => [...q]), closed: !!p.closed, caps: p.caps !== false, twist: p.twist || 0, from: typeof p.scale === 'number' ? p.scale : (p.scale && p.scale.from) ?? 1, to: typeof p.scale === 'number' ? p.scale : (p.scale && p.scale.to) ?? 1 };
    S.swEditing = o.id;
  }
  const PRESETS = {
    straight: { path: [[0, 0, 0], [4, 0, 0]], closed: false },
    bend: { path: [[0, 0, 0], [3, 0, 0], [3, 3, 0]], closed: false },
    s: { path: [[0, 0, 0], [2, 0, 0], [3, 1.5, 0], [5, 1.5, 0]], closed: false },
    arc: { path: Array.from({ length: 7 }, (_, i) => { const a = (i / 6) * Math.PI / 2; return [+(3 * Math.sin(a)).toFixed(4), +(3 - 3 * Math.cos(a)).toFixed(4), 0]; }), closed: false },
    rise: { path: [[0, 0, 0], [2, 0, 0], [4, 0, 1.5], [6, 0, 1.5]], closed: false },
    ring: { path: Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return [+(3 * Math.cos(a)).toFixed(4), +(3 * Math.sin(a)).toFixed(4), 0]; }), closed: true },
  };
  function sweepSec() {
    const w = S.sw, editing = S.swEditing && S.sel.length === 1 && S.sel[0] === S.swEditing && getO(S.swEditing).source?.kind === 'sweep';
    const prof = h('div', { class: 'params' });
    if (w.profile === 'rect') prof.append(h('div', { class: 'row' }, field('Width (m)', txt('sw-w', num(w.w), (v) => { w.w = parseNum(v) ?? w.w; app.refresh(); }, { class: 'w5' })), field('Height (m)', txt('sw-h', num(w.h), (v) => { w.h = parseNum(v) ?? w.h; app.refresh(); }, { class: 'w5' }))));
    if (w.profile === 'ngon') prof.append(h('div', { class: 'row' }, field('Sides', txt('sw-n', String(w.n), (v) => { w.n = Math.max(3, Math.round(parseNum(v) ?? w.n)); app.refresh(); }, { class: 'w4' })), field('Radius (m)', txt('sw-r', num(w.r), (v) => { w.r = parseNum(v) ?? w.r; app.refresh(); }, { class: 'w5' })), field('Turn (°)', txt('sw-turn', num(w.turn), (v) => { w.turn = parseNum(v) ?? w.turn; app.refresh(); }, { class: 'w4' }))));
    const canvas = h('canvas', { class: 'profile-pad', width: 200, height: 200, title: w.profile === 'drawn' ? 'Click to add a corner (on a grid of a tenth of the extent); right-click takes the last one off' : 'The profile' });
    drawProfile(canvas);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      if (w.profile !== 'drawn') { w.profile = 'drawn'; w.drawn = sweepProfile(); }
      const r = canvas.getBoundingClientRect(), ex = Number(w.extent) || 1, g = ex / 10;
      if (e.button === 2) { w.drawn.pop(); app.refresh(); return; }
      const x = ((e.clientX - r.left) / r.width * 2 - 1) * ex, y = -((e.clientY - r.top) / r.height * 2 - 1) * ex;
      w.drawn.push([E.coords.roundTo(x, g), E.coords.roundTo(y, g)]);
      app.refresh();
    });
    const rows = w.path.map((p, i) => h('div', { class: 'path-row' }, h('span', { class: 'muted idx' }, String(i + 1)),
      ...[0, 1, 2].map((k) => txt(`sw-p${i}-${k}`, num(p[k]), (v) => { const n = parseNum(v); if (n !== null) p[k] = n; app.refresh(); }, { class: 'w5', 'aria-label': `point ${i + 1} ${'xyz'[k]}` })),
      h('button', { class: 'small', title: 'Take this point out', disabled: w.path.length <= 2, onclick: () => { w.path.splice(i, 1); app.refresh(); } }, '×')));
    return fold('sweep', 'Sweep: a profile along a path',
      h('div', { class: 'row' }, field('Profile', sel('sw-prof', [['rect', 'Rectangle'], ['ngon', 'Polygon (n sides)'], ['drawn', 'Drawn (click the pad)']], w.profile, (v) => { if (v === 'drawn' && w.profile !== 'drawn') w.drawn = sweepProfile(); w.profile = v; app.refresh(); })),
        w.profile === 'drawn' ? field('Pad extent (m)', txt('sw-ext', num(w.extent), (v) => { w.extent = Math.max(0.05, parseNum(v) ?? w.extent); app.refresh(); }, { class: 'w4' })) : null),
      prof,
      h('div', { class: 'pad-row' }, canvas, w.profile === 'drawn' ? h('div', { class: 'stack' }, h('small', { class: 'muted' }, `${w.drawn.length} corner(s). Click to add, right-click to take the last off.`), btn('Clear', () => { w.drawn = []; app.refresh(); }), btn('Take last off', () => { w.drawn.pop(); app.refresh(); })) : h('small', { class: 'muted' }, 'Click the pad to start drawing your own profile from this one.')),
      h('h4', {}, 'Path (m, from where it is placed)'),
      h('div', { class: 'path' }, rows),
      h('div', { class: 'row-btns' },
        btn('+ Point', () => { const a = w.path[w.path.length - 1], b = w.path[w.path.length - 2] || [a[0] - 1, a[1], a[2]]; w.path.push(a.map((v, k) => +(v + (v - b[k])).toFixed(4))); app.refresh(); }),
        sel('sw-preset', [['', 'Presets…'], ['straight', 'Straight'], ['bend', 'L bend'], ['s', 'S bend'], ['arc', 'Arc (90°)'], ['rise', 'Rise'], ['ring', 'Ring (closed)']], '', (v) => { if (PRESETS[v]) { w.path = PRESETS[v].path.map((p) => [...p]); w.closed = PRESETS[v].closed; } app.refresh(); })),
      h('div', { class: 'row' },
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: w.closed, onchange: (e) => { w.closed = e.target.checked; app.refresh(); } }), 'Closed loop'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: w.caps, disabled: w.closed, onchange: (e) => { w.caps = e.target.checked; } }), 'Cap the ends')),
      h('div', { class: 'row' },
        field('Scale from', txt('sw-from', num(w.from), (v) => { w.from = parseNum(v) ?? w.from; }, { class: 'w4' })),
        field('to', txt('sw-to', num(w.to), (v) => { w.to = parseNum(v) ?? w.to; }, { class: 'w4' })),
        field('Twist (°)', txt('sw-twist', num(w.twist), (v) => { w.twist = parseNum(v) ?? w.twist; }, { class: 'w4' }))),
      field('Finish', finishSelect('sw-finish')),
      h('div', { class: 'row-btns' },
        btn('Add the sweep', () => {
          const at = app.placement();
          const id = app.edit('Add sweep', (d) => E.design.addSweep(d, sweepOpts(), { ...app.o, transform: { position: at } }));
          if (typeof id === 'string') { app.select([id]); S.swEditing = id; app.status(`Added ${app.objectName(id)}: ${w.path.length} points, ${sweepProfile().length}-corner profile.`, 'ok'); }
        }, { class: 'primary' }),
        editing ? btn(`Update ${getO(S.swEditing).name}`, () => { const r = app.edit('Update sweep', (d) => E.ops.rebuild(d, S.swEditing, sweepOpts(), app.o)); if (r && r.ok) app.status('Sweep updated.', 'ok'); }) : null,
        S.sel.length === 1 && getO(S.sel[0]).source?.kind === 'sweep' && !editing ? btn('Load the selected sweep', () => { loadSweep(getO(S.sel[0])); app.refresh(); }) : null),
      h('small', { class: 'muted' }, 'The path is drawn in the views (green) where it will go. Bends are mitered; a closed loop twists by whole turns only.'));
  }
  function drawProfile(canvas) {
    const ctx = canvas.getContext('2d'), W = canvas.width, Hh = canvas.height, ex = Number(S.sw.extent) || 1;
    const pts = S.sw.profile === 'drawn' ? S.sw.drawn : sweepProfile();
    const ext = S.sw.profile === 'drawn' ? ex : Math.max(0.1, ...pts.flat().map(Math.abs)) * 1.25;
    const sx = (x) => ((x / ext + 1) / 2) * W, sy = (y) => ((1 - y / ext) / 2) * Hh;
    ctx.fillStyle = '#071017'; ctx.fillRect(0, 0, W, Hh);
    ctx.strokeStyle = 'rgba(110,150,130,0.18)'; ctx.lineWidth = 1;
    for (let i = -10; i <= 10; i++) { const v = (i / 10) * ext; ctx.beginPath(); ctx.moveTo(sx(v), 0); ctx.lineTo(sx(v), Hh); ctx.moveTo(0, sy(v)); ctx.lineTo(W, sy(v)); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(255,111,94,0.6)'; ctx.beginPath(); ctx.moveTo(0, sy(0)); ctx.lineTo(W, sy(0)); ctx.stroke();
    ctx.strokeStyle = 'rgba(134,230,144,0.6)'; ctx.beginPath(); ctx.moveTo(sx(0), 0); ctx.lineTo(sx(0), Hh); ctx.stroke();
    if (pts.length) {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(sx(p[0]), sy(p[1])) : ctx.moveTo(sx(p[0]), sy(p[1]))));
      if (pts.length > 2) ctx.closePath();
      ctx.fillStyle = 'rgba(150,240,190,0.14)'; if (pts.length > 2) ctx.fill();
      ctx.strokeStyle = '#96f0be'; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.fillStyle = '#f0c878';
      pts.forEach((p) => { ctx.beginPath(); ctx.arc(sx(p[0]), sy(p[1]), 3, 0, Math.PI * 2); ctx.fill(); });
    }
    ctx.fillStyle = 'rgba(207,232,220,0.6)'; ctx.font = '10px ui-monospace, monospace';
    ctx.fillText(`±${num(ext, 2)} m · right →, up ↑`, 6, Hh - 6);
  }

  function chamferSec() {
    const one = S.sel.length === 1 ? getO(S.sel[0]) : null, part = one && one.mesh ? one : null;
    const nEdges = S.edgeObj && S.edges.length ? S.edges.length : 0;
    const run = (edges) => {
      const id = edges === 'all' ? part.id : S.edgeObj, dist = parseNum(S.chamferDist);
      if (!(dist > 0)) { app.status('The chamfer distance must be more than zero.', 'error'); return; }
      const r = app.edit(edges === 'all' ? 'Chamfer all edges' : 'Chamfer edges', (d) => E.ops.chamferObject(d, id, { ...app.o, edges, distance: dist }));
      if (r && r.ok) {
        S.lastChamfer = `Chamfered ${r.chamfered} edge(s) of ${app.objectName(id)} by ${num(dist)} m${r.skipped.length ? `; ${r.skipped.length} left as they were (${r.skipped[0].reason}${r.skipped.length > 1 ? ', …' : ''})` : ''}.`;
        S.edges = []; S.edgeObj = null;
        app.status(S.lastChamfer, 'ok');
        app.refresh();
      } else if (r) { S.lastChamfer = `Refused: ${r.reason}`; app.refresh(); }
    };
    return fold('chamfer', 'Chamfer',
      h('div', { class: 'row' },
        field('Distance (m)', txt('ch-dist', num(S.chamferDist), (v) => { S.chamferDist = parseNum(v) ?? S.chamferDist; }, { class: 'w5' })),
        btn(`Chamfer ${nEdges} chosen edge(s)`, () => run(S.edges.map((e) => [...e])), { disabled: !nEdges, class: 'primary align-end', title: 'Pick edges first: Pick → Edges (key 3), click edges, Shift adds' }),
        btn('Chamfer all edges', () => run('all'), { disabled: !part, class: 'align-end', title: part ? `Every edge of ${part.name} a chamfer can cut` : 'Choose one part' })),
      h('small', { class: 'muted' }, S.mode === 'edge' ? `Click edges of ${S.edgeObj ? app.objectName(S.edgeObj) : 'a part'} in the view (Shift adds). The bright edges can be cut; dim ones turn inward.` : 'To choose edges: Pick → Edges (key 3), then click them in the view.'),
      S.mode !== 'edge' ? btn('Pick edges', () => app.setMode('edge')) : null,
      S.lastChamfer ? h('p', { class: S.lastChamfer.startsWith('Refused') ? 'status-error' : 'muted' }, S.lastChamfer) : null);
  }
  function arrangeSec() {
    const has = S.sel.length > 0;
    return fold('arrange', 'Arrange',
      h('div', { class: 'row-btns' },
        btn('Duplicate', app.duplicate, { disabled: !has, title: 'Ctrl+D' }), btn('Delete', app.remove, { disabled: !has, class: 'danger', title: 'Del' }),
        btn('Group', app.group, { disabled: !has, title: 'Ctrl+G' }), btn('Ungroup', app.ungroup, { disabled: !has, title: 'Ctrl+Shift+G' }),
        btn('Make prefab…', app.makePrefab, { disabled: !has })),
      h('div', { class: 'row-btns' }, h('span', { class: 'muted' }, 'Mirror'), ['x', 'y', 'z'].map((a) => btn(a.toUpperCase(), () => app.mirror(a), { disabled: !has, class: 'ax-' + a, title: `Mirror across the ${S.space} ${a.toUpperCase()} axis, about ${S.pivot}` }))),
      h('div', { class: 'row-btns' }, h('span', { class: 'muted' }, 'Mirrored copy'), ['x', 'y', 'z'].map((a) => btn(a.toUpperCase(), () => app.mirror(a, { copy: true }), { disabled: !has, class: 'ax-' + a, title: `A mirrored copy across ${a.toUpperCase()} (Y: port to starboard)` }))),
      spacePivot(),
      h('small', { class: 'muted' }, 'A mirrored copy across Y with the world origin as the pivot gives the other side of the ship.'));
  }

  // ───── Snaps & axes ─────
  function snapsTab() {
    const one = S.sel.length === 1 ? getO(S.sel[0]) : null, out = [];
    if (!one) out.push(sec('Snap points', h('p', { class: 'muted' }, 'Choose one object to see, add and change its snap points and axes. Two chosen: join them below.')));
    else {
      const face = S.faces.find((f) => f.object === one.id && one.mesh);
      const rows = one.snaps.map((s) => h('div', { class: 'item' },
        h('div', { class: 'row' }, txt(`sn-${s.id}-name`, s.name, (v) => app.edit('Rename snap point', (d) => E.snaps.updateSnap(d, one.id, s.id, { name: v }, app.o)), { class: 'grow', inputmode: 'text' }),
          btn('×', () => app.edit('Remove snap point', (d) => E.snaps.removeSnap(d, one.id, s.id, app.o)), { class: 'small danger', title: 'Remove (and its joins)' })),
        h('small', { class: 'muted' }, 'Where (its own frame)'), xyz(`sn-${s.id}-p`, s.position.map((v) => num(v)), (i, v) => { const n = parseNum(v); if (n === null) return; app.edit('Move snap point', (d) => E.snaps.updateSnap(d, one.id, s.id, { position: s.position.map((q, k) => (k === i ? n : q)) }, app.o)); }),
        h('small', { class: 'muted' }, 'Facing'), dirXyz(`sn-${s.id}-d`, s.direction, (v) => app.edit('Turn snap point', (d) => E.snaps.updateSnap(d, one.id, s.id, { direction: v }, app.o)))));
      out.push(sec(`Snap points on ${one.name}`,
        rows.length ? rows : h('p', { class: 'muted' }, 'None yet.'),
        h('div', { class: 'row-btns' },
          btn(face ? '+ Snap point on the chosen face' : '+ Snap point', () => {
            let props = { name: `Snap ${one.snaps.length + 1}`, position: [0, 0, 0], direction: [1, 0, 0], up: [0, 0, 1] };
            if (face) {
              const m = one.mesh, loop = m.faces[face.face].loop;
              props = { ...props, position: E.mesh.faceCenter(m.vertices, loop).map((v) => +v.toFixed(6)), direction: E.mesh.faceNormal(m.vertices, loop) };
              if (Math.abs(props.direction[2]) > 0.9) props.up = [1, 0, 0];
            }
            app.edit('Add snap point', (d) => E.snaps.addSnap(d, one.id, props, app.o));
          }, { class: 'primary' }),
          face ? null : h('small', { class: 'muted' }, 'Tip: choose a face first (Pick → Faces) to put it there, facing out.'))));
      const inner = E.snaps.snapsOf(S.design, one.id, app.o).filter((s) => s.key.includes(':'));
      if (inner.length) out.push(h('p', { class: 'muted pad' }, `${inner.length} more inside it (its parts, its prefab).`));
    }
    out.push(joinSec());
    if (one) out.push(axesSec(one));
    return out;
  }
  function joinSec() {
    const J = S.join, objs = E.design.objectsOf(S.design, S.scope).filter((o) => { try { return E.snaps.snapsOf(S.design, o.id, app.o).length > 0; } catch { return false; } });
    if (S.sel.length === 2 && (J.pairFor !== S.sel.join())) { J.a = S.sel[0]; J.b = S.sel[1]; J.as = null; J.bs = null; J.pairFor = S.sel.join(); }
    if (!objs.some((o) => o.id === J.a)) J.a = objs[0] ? objs[0].id : null;
    if (!objs.some((o) => o.id === J.b) || J.b === J.a) J.b = (objs.find((o) => o.id !== J.a) || {}).id || null;
    const snapsFor = (id) => (id ? E.snaps.snapsOf(S.design, id, app.o) : []);
    const sa = snapsFor(J.a), sb = snapsFor(J.b);
    if (!sa.some((s) => s.key === J.as)) J.as = sa[0] ? sa[0].key : null;
    if (!sb.some((s) => s.key === J.bs)) J.bs = sb[0] ? sb[0].key : null;
    const objOpts = objs.map((o) => [o.id, o.name]);
    const joins = E.design.scopeOf(S.design, S.scope).joins || [], gaps = new Map(E.snaps.joinGaps(S.design, app.o).map((g) => [g.id, g]));
    const snapName = (id, key) => { const s = snapsFor(id).find((x) => x.key === key); return s ? s.name : key; };
    return sec('Join two objects by their snap points',
      objs.length < 2 ? h('p', { class: 'muted' }, 'Two objects with snap points are needed. Add a snap point to each (above), then join them here.') : [
        h('div', { class: 'row' }, field('Move', sel('jn-a', objOpts, J.a, (v) => { J.a = v; J.as = null; app.refresh(); })), field('its point', sel('jn-as', sa.map((s) => [s.key, s.name]), J.as, (v) => { J.as = v; }))),
        h('div', { class: 'row' }, field('onto', sel('jn-b', objOpts, J.b, (v) => { J.b = v; J.bs = null; app.refresh(); })), field('its point', sel('jn-bs', sb.map((s) => [s.key, s.name]), J.bs, (v) => { J.bs = v; }))),
        h('div', { class: 'row' }, field('Roll (°)', txt('jn-roll', num(J.roll), (v) => { J.roll = parseNum(v) ?? 0; }, { class: 'w4' })),
          btn('Join', () => {
            if (!J.a || !J.b || !J.as || !J.bs) { app.status('Choose both objects and a snap point on each.', 'error'); return; }
            const r = app.edit('Join', (d) => E.snaps.joinSnaps(d, { object: J.a, snap: J.as }, { object: J.b, snap: J.bs }, { ...app.o, roll: J.roll }));
            if (r && r.ok) { app.status(`${app.objectName(J.a)} moved onto ${app.objectName(J.b)}: the points meet face to face.`, 'ok'); app.select([J.a]); }
          }, { class: 'primary align-end' }))],
      joins.length ? h('div', { class: 'joins' }, h('h4', {}, 'Joins'), joins.map((j) => {
        const g = gaps.get(j.id);
        return h('div', { class: 'item row' }, h('span', { class: 'grow' }, `${app.objectName(j.a.object)} · ${snapName(j.a.object, j.a.snap)} → ${app.objectName(j.b.object)} · ${snapName(j.b.object, j.b.snap)}`),
          h('span', { class: g && g.gap !== null && g.gap > 1e-6 ? 'status-error' : 'muted' }, g && g.gap !== null ? (g.gap > 1e-6 ? `gap ${num(g.gap, 3)} m` : 'met') : 'point gone'),
          btn('Unjoin', () => app.edit('Unjoin', (d) => { E.snaps.unjoin(d, j.id, app.o); }), { class: 'small' }));
      })) : null,
      h('small', { class: 'muted' }, 'The first object moves; the second stays. A join is a record: moving either later opens a gap (shown here).'));
  }
  function axesSec(one) {
    const face = S.faces.find((f) => f.object === one.id && one.mesh);
    const rows = one.axes.map((a) => {
      const lo = a.min ?? -180, hi = a.max ?? 180;
      const slider = h('input', { type: 'range', min: lo, max: hi, step: 1, value: a.preview || 0, 'data-k': `ax-${a.id}-prev`,
        oninput: (e) => { a.preview = E.axes.clampAngle(a, Number(e.target.value)); S.poseTick = (S.poseTick || 0) + 1; app.viewport.invalidate(); out.textContent = `${num(a.preview, 1)}°`; },
        onchange: () => app.changed() });
      const out = h('span', { class: 'muted' }, `${num(a.preview || 0, 1)}°`);
      const lim = (k, label) => field(label, txt(`ax-${a.id}-${k}`, a[k] === null || a[k] === undefined ? '' : num(a[k]), (v) => { const n = v.trim() === '' ? null : parseNum(v); app.edit('Axis limit', (d) => E.axes.updateAxis(d, one.id, a.id, { [k]: n }, app.o)); }, { class: 'w4', placeholder: 'none' }));
      return h('div', { class: 'item' },
        h('div', { class: 'row' }, txt(`ax-${a.id}-name`, a.name, (v) => app.edit('Rename axis', (d) => E.axes.updateAxis(d, one.id, a.id, { name: v }, app.o)), { class: 'grow', inputmode: 'text' }),
          btn('×', () => app.edit('Remove axis', (d) => E.axes.removeAxis(d, one.id, a.id, app.o)), { class: 'small danger' })),
        h('small', { class: 'muted' }, 'Through (its own frame)'), xyz(`ax-${a.id}-o`, a.origin.map((v) => num(v)), (i, v) => { const n = parseNum(v); if (n === null) return; app.edit('Move axis', (d) => E.axes.updateAxis(d, one.id, a.id, { origin: a.origin.map((q, k) => (k === i ? n : q)) }, app.o)); }),
        h('small', { class: 'muted' }, 'Along'), dirXyz(`ax-${a.id}-d`, a.direction, (v) => app.edit('Turn axis', (d) => E.axes.updateAxis(d, one.id, a.id, { direction: v }, app.o))),
        h('div', { class: 'row' }, lim('min', 'Least (°)'), lim('max', 'Most (°)'),
          field('Speed (°/s)', txt(`ax-${a.id}-speed`, num(a.speed), (v) => { const n = parseNum(v); if (n === null || n < 0) { app.status('A speed is zero or more.', 'error'); return; } app.edit('Axis speed', (d) => E.axes.updateAxis(d, one.id, a.id, { speed: n }, app.o)); }, { class: 'w4' }))),
        h('div', { class: 'row' }, h('span', { class: 'muted' }, 'Shown turned to'), slider, out));
    });
    return sec(`Rotation axes on ${one.name}`,
      rows.length ? rows : h('p', { class: 'muted' }, 'None. An axis is a line the object turns about: a station\'s spin, a thruster\'s gimbal (with limits).'),
      h('div', { class: 'row-btns' },
        btn(face ? '+ Axis through the chosen face' : '+ Axis', () => {
          let props = { name: `Axis ${one.axes.length + 1}`, origin: [0, 0, 0], direction: [0, 0, 1], speed: 30 };
          if (face) { const m = one.mesh, loop = m.faces[face.face].loop; props = { ...props, origin: E.mesh.faceCenter(m.vertices, loop).map((v) => +v.toFixed(6)), direction: E.mesh.faceNormal(m.vertices, loop) }; }
          app.edit('Add axis', (d) => E.axes.addAxis(d, one.id, props, app.o));
        }, { class: 'primary' }),
        btn(S.playing ? '■ Stop' : '▶ Play the turns', togglePlay, { title: 'Turn every axis at its speed (to and fro between its limits); stopping puts them back' })),
      h('small', { class: 'muted' }, 'Axes go out with the export (geometry.axes); the game does not turn them yet.'));
  }
  let saved = null;
  function togglePlay() {
    const all = [...S.design.objects, ...S.design.prefabs.flatMap((p) => p.objects)].flatMap((o) => o.axes || []);
    if (!S.playing) { saved = new Map(all.map((a) => [a, a.preview])); S.playing = true; app.status('Turning every axis at its speed.', 'info'); }
    else { S.playing = false; if (saved) for (const [a, v] of saved) a.preview = v; saved = null; S.poseTick = (S.poseTick || 0) + 1; app.status('Stopped; the axes are back where they were.', 'info'); }
    app.viewport.invalidate();
    app.refresh();
  }

  return { refresh };
}
