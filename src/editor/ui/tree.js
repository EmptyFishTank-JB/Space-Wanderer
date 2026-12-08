// The left side of the editor: the objects of the design (or of the prefab being edited) as a tree, groups opening
// to their parts, prefab copies marked with their prefab; a click picks, Shift or Ctrl adds, a double-click renames,
// dragging one onto another puts it inside (onto the list's foot: back to the top). Below it the prefab library:
// make a prefab from the selection, place a copy, edit it (every copy follows), rename, copy, delete, carry prefabs
// to and from files.
import { h, clear, prompt } from './dom.js';

export function mountTree(app, el) {
  const { S, E } = app;
  const list = h('div', { class: 'tree', role: 'tree', 'aria-label': 'Objects', 'data-scroll': 'tree' });
  const head = h('div', { class: 'panel-head' });
  const pre = h('div', { class: 'prefab-list', 'data-scroll': 'prefabs' });
  const preHead = h('div', { class: 'panel-head' });
  el.append(h('section', { class: 'objects' }, head, list), h('section', { class: 'prefabs' }, preHead, pre));

  let dragIds = null;
  list.addEventListener('dragover', (e) => { if (dragIds) { e.preventDefault(); } });
  list.addEventListener('drop', (e) => {
    if (!dragIds || e.target.closest('.row')) return;
    e.preventDefault();
    const ids = dragIds;
    dragIds = null;
    reparent(ids, null);
  });
  function reparent(ids, parent) {
    const top = E.design.topLevel(S.design, ids, app.o);
    const r = app.edit(parent ? `Put inside ${app.objectName(parent)}` : 'Take out of its group', (d) => {
      for (const id of top) { const x = E.design.setParent(d, id, parent, { ...app.o, keepWorld: true }); if (!x.ok) return x; }
      return { ok: true };
    });
    if (r && r.ok) app.status(parent ? `Put inside ${app.objectName(parent)} (where it was, kept).` : 'Taken out to the top (where it was, kept).', 'ok');
  }

  function row(o, depth) {
    const kids = E.design.childrenOf(S.design, o.id, app.o), open = !S.collapsed.has(o.id), selected = S.sel.includes(o.id);
    const icon = o.prefab ? '◆' : o.mesh ? '▪' : '▤';
    const kind = o.prefab ? `copy of ${E.prefabs.getPrefab(S.design, o.prefab).name}` : o.mesh ? (o.source ? o.source.kind : 'part') : 'group';
    const r = h('div', {
      class: 'row' + (selected ? ' selected' : '') + (o.prefab ? ' instance' : ''), role: 'treeitem', 'aria-selected': String(selected), draggable: 'true',
      style: { paddingLeft: `${6 + depth * 14}px` }, title: `${o.name} · ${kind}${o.solid ? '' : ' · not solid'}${o.mass ? ` · ${o.mass} kg` : ''}`,
      onclick: (e) => app.select([o.id], { toggle: e.shiftKey || e.ctrlKey || e.metaKey }),
      ondblclick: async () => { const n = await prompt('Rename', 'Name', o.name); if (n !== null && n.trim()) app.edit('Rename', (d) => E.design.renameObject(d, o.id, n.trim(), app.o)); },
      ondragstart: (e) => { dragIds = S.sel.includes(o.id) ? [...S.sel] : [o.id]; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', o.id); },
      ondragover: (e) => { if (dragIds && !dragIds.includes(o.id)) { e.preventDefault(); r.classList.add('drop'); } },
      ondragleave: () => r.classList.remove('drop'),
      ondrop: (e) => { e.preventDefault(); e.stopPropagation(); r.classList.remove('drop'); const ids = dragIds; dragIds = null; if (ids && !ids.includes(o.id)) reparent(ids, o.id); },
    },
    kids.length ? h('button', { class: 'twist', 'aria-label': open ? 'Close' : 'Open', onclick: (e) => { e.stopPropagation(); if (open) S.collapsed.add(o.id); else S.collapsed.delete(o.id); app.refresh(); } }, open ? '▾' : '▸') : h('span', { class: 'twist' }),
    h('span', { class: 'icon' }, icon), h('span', { class: 'name' }, o.name), h('span', { class: 'kind' }, kind), o.solid ? null : h('span', { class: 'badge', title: 'Not solid: nothing collides with it' }, '○'));
    const out = [r];
    if (open) for (const k of kids) out.push(...row(E.design.getObject(S.design, k, app.o), depth + 1));
    return out;
  }

  function refresh() {
    const p = S.scope && S.design.prefabs.find((q) => q.id === S.scope);
    clear(head, 
      h('h2', {}, p ? `Prefab: ${p.name}` : 'Objects'),
      p ? h('button', { class: 'primary small', onclick: app.donePrefab, title: 'Back to the design' }, 'Done') : null);
    const roots = E.design.rootsOf(S.design, app.o).map((id) => E.design.getObject(S.design, id, app.o));
    clear(list);
    if (!roots.length) list.append(h('p', { class: 'muted pad' }, p ? 'This prefab is empty: add parts from Build.' : 'No objects yet. Add a part from Build (right).'));
    for (const o of roots) list.append(...row(o, 0));
    list.append(h('div', { class: 'tree-foot muted' }, `${E.scene.parts(S.design, app.o).length} part(s) · ${fmtMass(p ? E.design.prefabMass(S.design, p.id) : E.design.totalMass(S.design))}${roots.length ? ' · drag a row here to take it out of its group' : ''}`));

    // the prefab library
    clear(preHead, h('h2', {}, 'Prefabs'),
      h('div', { class: 'row-btns' },
        h('button', { class: 'small', disabled: !S.sel.length, title: 'The selection becomes a prefab, a copy of it standing where it was', onclick: app.makePrefab }, '+ From selection'),
        h('button', { class: 'small', title: 'Prefabs from a file (with their finishes)', onclick: app.importPrefabs }, 'Import…')));
    clear(pre);
    const lib = E.prefabs.listPrefabs(S.design);
    if (!lib.length) pre.append(h('p', { class: 'muted pad' }, 'No prefabs yet. Choose objects and press "+ From selection": the selection becomes a prefab and every copy you place follows it.'));
    for (const q of lib) {
      const editing = S.scope === q.id;
      pre.append(h('div', { class: 'prefab' + (editing ? ' editing' : '') },
        h('div', { class: 'prefab-name' }, h('strong', {}, q.name), h('small', {}, `${q.objects} object(s) · ${q.instances} cop${q.instances === 1 ? 'y' : 'ies'}${editing ? ' · editing' : ''}`)),
        h('div', { class: 'row-btns' },
          h('button', { class: 'small', title: S.scope === q.id ? "A prefab can't hold itself" : 'Place a copy at the view\'s center', disabled: S.scope === q.id, onclick: () => app.placePrefab(q.id) }, 'Place'),
          editing ? h('button', { class: 'small primary', onclick: app.donePrefab }, 'Done') : h('button', { class: 'small', title: 'Edit the prefab: every copy follows', onclick: () => app.editPrefab(q.id) }, 'Edit'),
          h('button', { class: 'small', title: 'Rename', onclick: async () => { const n = await prompt('Rename prefab', 'Name', q.name); if (n !== null && n.trim()) app.edit('Rename prefab', (d) => E.prefabs.renamePrefab(d, q.id, n.trim())); } }, '✎'),
          h('button', { class: 'small', title: 'Duplicate the prefab (a new prefab, its copies not following)', onclick: () => { app.edit('Duplicate prefab', (d) => E.prefabs.duplicatePrefab(d, q.id)); } }, '⧉'),
          h('button', { class: 'small', title: 'Export this prefab to a file', onclick: () => app.exportPrefabs([q.id]) }, '⇩'),
          h('button', { class: 'small danger', title: 'Delete the prefab', disabled: editing, onclick: () => app.removePrefab(q.id) }, '×'))));
    }
  }
  const fmtMass = (kg) => (kg >= 1000 ? `${(kg / 1000).toFixed(kg >= 10000 ? 0 : 1)} t` : `${Math.round(kg)} kg`);
  return { refresh };
}
