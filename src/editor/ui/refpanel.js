// The Reference tab: a picture laid under (or, faint, over) the Top, Front or Side view to model over, like a CAD
// underlay. Per view: load a picture from disk or pick one of the repo's concept art (with thumbnails), then its
// position, width in meters (with the set-scale helper: click two points on the picture, type the real distance), turn,
// opacity, flip, show, lock (clicks go through to the model) and behind or in front. The data and its math are the
// core's (src/editor/references.js); the views draw it (viewport.js); the pictures are refimage.js's.
import { h, clear, num, parseNum, modal, prompt } from './dom.js';
import * as C from './camera.js';
import * as RI from './refimage.js';
import { dot } from '../vec.js';

export function mountReferences(app) {
  const { S, E } = app;
  const R = E.references;


  S.refView = S.refView || 'side';
  S.refScaleText = S.refScaleText || '10';

  /** The view the tab is about: the active one if it's flat, else the last one. */
  const viewNow = () => { if (R.REF_VIEWS.includes(S.active)) S.refView = S.active; return S.refView; };
  const refOf = (view) => (S.design.references && S.design.references[view]) || null;
  const touch = () => { S.refTick++; if (app.viewport) app.viewport.invalidate(true); };
  /** A change as one undo step. */
  const set = (view, label, patch) => app.edit(label, (d) => { if (d.references && d.references[view]) R.updateReference(d.references[view], patch); });

  /** A picture put under a view: centered on what the view looks at, a little under the view's span across. */
  function place(view, src, aspect) {
    const cam = S.cams[view], P = C.FLAT[view], width = Math.min((cam.span * 0.9) / aspect, cam.span * 1.2);
    app.edit('Add reference image', (d) => {
      d.references = d.references || {};
      d.references[view] = R.makeReference(src, aspect, { width: +width.toPrecision(3), x: +dot(cam.target, P.r).toFixed(3), y: +dot(cam.target, P.u).toFixed(3) });
    });
    touch();
    app.status(`${C.VIEW_NAMES[view]} view: ${src.name} laid under the model. Set its scale (two points and a real distance) to make it true size.`, 'ok');
  }
  async function fromDisk(view) {
    const f = await RI.pickPicture();
    if (!f) return;
    try { const p = await RI.readPictureFile(f); place(view, { kind: 'data', url: p.url, name: p.name }, p.aspect); }
    catch (e) { app.status(`Could not use ${f.name}: ${e.message}`, 'error'); }
  }
  async function fromConcepts(view) {
    let list;
    try { list = await RI.conceptList(); } catch (e) { app.status(`Could not read the concept catalog: ${e.message}`, 'error'); return; }
    const filter = h('input', { type: 'text', class: 'full', placeholder: `Filter ${list.length} concepts (freighter, imperial, large, …)`, 'data-k': 'concept-filter' });
    const grid = h('div', { class: 'concept-grid' });
    let dlg = null;
    const show = () => {
      const q = filter.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const some = list.filter((c) => q.every((w) => `${c.id} ${c.description} ${c.size}`.toLowerCase().includes(w)));
      clear(grid, some.length ? some.map((c) => h('button', { class: 'concept', title: c.description, onclick: async () => {
        try { const img = await RI.loadImage(`../${c.path}`); dlg.close(); place(view, { kind: 'path', path: c.path, name: c.id }, img.naturalHeight / img.naturalWidth); }
        catch (e) { app.status(`Could not load ${c.id}: ${e.message}`, 'error'); }
      } }, h('img', { src: `../${c.path}`, loading: 'lazy', alt: c.id, width: 150, height: 100 }), h('span', {}, c.id))) : h('p', { class: 'muted' }, 'No concept matches.'));
    };
    filter.addEventListener('input', show);
    dlg = modal(`A concept for the ${C.VIEW_NAMES[view]} view`, [h('p', { class: 'muted' }, "The repo's concept art (assets/concepts/ships/). It is kept in the design by its path, so the file stays where it is."), filter, grid], [{ label: 'Cancel' }], { wide: true });
    show();
  }

  function startScale(view) {
    S.refPick = { view, pts: [] };
    if (app.viewport) app.viewport.showView(view);
    app.status(`Set scale: click the first point on the picture (in the ${C.VIEW_NAMES[view]} view). Esc cancels.`, 'info');
    touch(); app.refresh();
  }
  /** The helper's two points picked (called by the view): asks for the real distance, then scales. */
  async function scalePicked(view, pts) {
    const r = refOf(view);
    S.refPick = null; touch(); app.refresh();
    if (!r) return;
    const text = await prompt('Set scale', 'The real distance between the two points you clicked (meters)', S.refScaleText);
    if (text === null) { app.status('Set scale canceled.', 'info'); return; }
    const m = parseNum(text);
    if (m === null || m <= 0) { app.status('Set scale: the distance must be a number of meters above zero.', 'error'); return; }
    S.refScaleText = String(m);
    let f = 1;
    const res = app.edit('Set reference scale', (d) => { try { f = R.setScaleFromPoints(d.references[view], pts[0], pts[1], m); } catch (e) { return { ok: false, reason: e.message }; } });
    touch();
    if (!res || res.ok !== false) app.status(`Scale set: the picture is now ${num(refOf(view).width, 3)} m across (×${num(f, 3)}).`, 'ok');
  }
  app.refs = { scalePicked, cancelPick() { if (!S.refPick) return false; S.refPick = null; touch(); app.refresh(); app.status('Set scale canceled.', 'info'); return true; } };

  const field = (label, input, hint) => h('label', { class: 'field' }, h('span', {}, label), input, hint ? h('small', { class: 'muted' }, hint) : null);
  const txt = (k, value, onchange) => h('input', { type: 'text', inputmode: 'decimal', 'data-k': k, value, onchange: (e) => onchange(e.target.value, e) });
  const check = (label, on, change, title) => h('label', { class: 'check', title }, h('input', { type: 'checkbox', checked: on, onchange: (e) => change(e.target.checked) }), h('span', {}, label));

  function build() {
    const view = viewNow(), r = refOf(view), ax = R.REF_AXES[view];
    const kids = [];
    kids.push(h('section', { class: 'sec' },
      h('h3', {}, 'Reference image'),
      h('p', { class: 'muted' }, 'A picture laid in a view to model over, like a CAD underlay. One per view; it stays put in meters as you pan and zoom, is kept with the design, and is never part of Export for the game.'),
      h('div', { class: 'seg wide', role: 'group', 'aria-label': 'View' }, R.REF_VIEWS.map((k) => h('button', { 'aria-pressed': String(view === k), title: `The ${C.VIEW_NAMES[k]} view's picture`, onclick: () => { S.refView = k; if (app.viewport) app.viewport.showView(k); app.refresh(); } }, C.VIEW_NAMES[k] + (refOf(k) ? ' ●' : '')))),
      h('div', { class: 'row-btns' },
        h('button', { class: r ? '' : 'primary', onclick: () => fromConcepts(view), title: "Pick one of the repo's concept art (assets/concepts/ships/)" }, '▦ Concept art…'),
        h('button', { onclick: () => fromDisk(view), title: 'Any picture from your disk (kept inside the design)' }, '⇪ From disk…'),
        r ? h('button', { class: 'danger', onclick: () => { app.edit('Remove reference image', (d) => { delete d.references[view]; if (!Object.keys(d.references).length) delete d.references; }); touch(); } }, 'Remove') : null)));
    if (!r) { kids.push(h('p', { class: 'muted pad' }, `No picture under the ${C.VIEW_NAMES[view]} view yet.`)); return kids; }
    const st = RI.state(r);
    kids.push(h('section', { class: 'sec' },
      h('p', {}, h('strong', {}, r.src.name), ' ', h('span', { class: 'muted' }, r.src.kind === 'path' ? `(the repo's ${r.src.path})` : '(kept inside the design)'), st === 'failed' ? h('span', { class: 'status-error' }, ' · could not be loaded') : st === 'loading' ? h('span', { class: 'muted' }, ' · loading…') : null),
      h('div', { class: 'checks' },
        check('Show', r.visible, (v) => set(view, 'Show or hide reference', { visible: v }), 'Show or hide the picture'),
        check('Lock', r.locked, (v) => set(view, 'Lock or unlock reference', { locked: v }), 'Locked: clicks and drags go through the picture to the model'),
        check('Flip', r.flip, (v) => set(view, 'Flip reference', { flip: v }), 'Mirror it left to right')),
      h('div', { class: 'seg wide', role: 'group', 'aria-label': 'Drawn' },
        [[false, 'Behind the model'], [true, 'In front, faint']].map(([v, l]) => h('button', { 'aria-pressed': String(r.front === v), title: v ? `Over the model, at most ${Math.round(R.FRONT_OPACITY * 100)}% opaque` : 'Under the model, over the grid', onclick: () => set(view, 'Reference behind or in front', { front: v }) }, l))),
      field(`Opacity ${Math.round(r.opacity * 100)}%`, h('input', { type: 'range', min: 0, max: 100, step: 1, value: Math.round(r.opacity * 100), 'data-k': 'ref-opacity',
        oninput: (e) => { if (!app.undo.open) app.undo.begin('design', 'Reference opacity'); R.updateReference(refOf(view), { opacity: e.target.value / 100 }); e.target.parentNode.firstChild.textContent = `Opacity ${e.target.value}%`; touch(); },
        onchange: () => { if (app.undo.open) { app.undo.end(); app.changed(); } } }),
      r.front ? `In front it is shown at most ${Math.round(R.FRONT_OPACITY * 100)}%.` : null)));
    kids.push(h('section', { class: 'sec' },
      h('h3', {}, 'Place and scale'),
      h('div', { class: 'row' },
        field(`Center ${ax[0]} (m)`, txt('ref-x', num(r.x, 4), (v) => { const n = parseNum(v); if (n !== null) set(view, 'Move reference', { x: n }); else app.refresh(); })),
        field(`Center ${ax[1]} (m)`, txt('ref-y', num(r.y, 4), (v) => { const n = parseNum(v); if (n !== null) set(view, 'Move reference', { y: n }); else app.refresh(); }))),
      h('div', { class: 'row' },
        field('Width (m)', txt('ref-w', num(r.width, 4), (v) => { const n = parseNum(v); if (n !== null && n > 0) set(view, 'Scale reference', { width: n }); else app.refresh(); }), `${num(r.width * r.aspect, 3)} m tall`),
        field('Turn (°)', txt('ref-rot', num(r.rotation, 3), (v) => { const n = parseNum(v); if (n !== null) set(view, 'Turn reference', { rotation: n }); else app.refresh(); }), 'counterclockwise')),
      h('div', { class: 'row-btns' },
        h('button', { class: S.refPick ? 'primary' : '', 'aria-pressed': String(!!S.refPick), onclick: () => (S.refPick ? app.refs.cancelPick() : startScale(view)), title: 'Click two points on the picture, then type the real distance between them' }, S.refPick ? `Click point ${S.refPick.pts.length + 1} of 2… (Esc)` : '⟷ Set scale from two points…'),
        h('button', { onclick: () => { const cam = S.cams[view], P = C.FLAT[view]; set(view, 'Center reference', { x: +dot(cam.target, P.r).toFixed(3), y: +dot(cam.target, P.u).toFixed(3) }); }, title: 'Move the picture to the middle of the view' }, 'Center in view'),
        h('button', { onclick: () => set(view, 'Turn reference', { rotation: 0 }) }, 'Reset turn')),
      h('p', { class: 'muted pad' }, 'Unlocked, drag the picture in its view to move it (Shift or middle-drag still slides the view); lock it to click through to the model. Set scale: click two points whose real distance you know (the hull\'s length, a hatch), type it in meters.')));
    return kids;
  }
  return { build };
}
