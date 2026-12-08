// Small DOM helpers for the editor's page: elements made in one call, numbers shown tidily, files downloaded and
// picked, a modal dialog.

/** An element: h('button', { class: 'x', onclick }, 'text', child, [more]). Attributes starting with "on" are listeners. */
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    if (Array.isArray(k)) add(el, k);
    else el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}
/** An element emptied, then given `kids` (nulls and falses left out). */
export const clear = (el, ...kids) => { while (el.firstChild) el.removeChild(el.firstChild); add(el, kids); return el; };

/** A number as the page shows it: up to `d` decimals, no trailing zeros, no −0. */
export function num(v, d = 6) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '';
  const s = (+v.toFixed(d)).toString();
  return s === '-0' ? '0' : s;
}
/** A value typed into a number box: a number, or null when it's empty or not a number. */
export function parseNum(s) {
  const t = String(s).trim().replace(',', '.');
  if (t === '') return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

/** A text downloaded as a file. */
export function download(name, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: name, style: { display: 'none' } });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
}
/** A file chosen by the person: { name, text }, or null if they didn't. */
export function pickFile(accept = '.json,application/json') {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept, style: { display: 'none' } });
    input.addEventListener('change', async () => {
      const f = input.files && input.files[0];
      input.remove();
      if (!f) return resolve(null);
      try { resolve({ name: f.name, text: await f.text() }); } catch { resolve(null); }
    });
    document.body.append(input);
    input.click();
  });
}

/**
 * A modal dialog: modal(title, body (nodes), buttons [{ label, primary, danger, onclick (returns false to stay open) }]).
 * Escape or the close button shuts it. Returns { el, close }.
 */
export function modal(title, body, buttons = [{ label: 'Close' }], { wide = false } = {}) {
  const back = h('div', { class: 'modal-back' });
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); } };
  const box = h('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'modal-head' }, h('h2', {}, title), h('button', { class: 'icon', title: 'Close', 'aria-label': 'Close', onclick: close }, '×')),
    h('div', { class: 'modal-body' }, body),
    h('div', { class: 'modal-foot' }, buttons.map((b) => h('button', { class: (b.primary ? 'primary ' : '') + (b.danger ? 'danger' : ''), onclick: async () => { const r = b.onclick ? await b.onclick() : undefined; if (r !== false) close(); } }, b.label))));
  back.append(box);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  document.body.append(back);
  document.addEventListener('keydown', onKey, true);
  const first = box.querySelector('input, select, textarea, button.primary');
  if (first) setTimeout(() => first.focus(), 0);
  return { el: box, close };
}
/** A question with a text answer: resolves to the text, or null if canceled. */
export function prompt(title, label, value = '') {
  return new Promise((resolve) => {
    const input = h('input', { type: 'text', value, class: 'full' });
    let done = false;
    const m = modal(title, [h('label', { class: 'field' }, h('span', {}, label), input)], [
      { label: 'Cancel', onclick: () => { done = true; resolve(null); } },
      { label: 'OK', primary: true, onclick: () => { done = true; resolve(input.value); } },
    ]);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done = true; m.close(); resolve(input.value); } });
    const obs = new MutationObserver(() => { if (!m.el.isConnected) { obs.disconnect(); if (!done) resolve(null); } });
    obs.observe(document.body, { childList: true });
    setTimeout(() => { input.focus(); input.select(); }, 0);
  });
}
/** A yes-or-no question: resolves true or false. */
export function confirmBox(title, text, yes = 'OK', { danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const m = modal(title, [h('p', {}, text)], [
      { label: 'Cancel', onclick: () => { done = true; resolve(false); } },
      { label: yes, primary: !danger, danger, onclick: () => { done = true; resolve(true); } },
    ]);
    const obs = new MutationObserver(() => { if (!m.el.isConnected) { obs.disconnect(); if (!done) resolve(false); } });
    obs.observe(document.body, { childList: true });
  });
}
