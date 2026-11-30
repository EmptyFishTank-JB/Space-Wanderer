// DEVELOPER GALLERY: the peoples (src/aliens/: humans and the others), each and a few of its
// people, in every view the walk draws them in and through a stride, with who
// they are and what they say. For looking them over; it saves nothing.
import { alienOf, modelOf, describe, PEOPLE, DIALECTS } from '../aliens/alien.js';
import { renderSprite, VIEWS } from '../aliens/sprite.js';

const params = new URLSearchParams(location.search);
const N = +(params.get('n') || 4), SEED = +(params.get('seed') || 1), K = +(params.get('scale') || 3);
const root = document.getElementById('gallery');

/** A picture onto a canvas of its own, scaled up. */
function canvasOf(spr, scale = K) {
  const c = document.createElement('canvas');
  c.width = spr.w; c.height = spr.h;
  c.style.width = `${spr.w * scale}px`; c.style.height = `${spr.h * scale}px`;
  const g = c.getContext('2d'), img = g.createImageData(spr.w, spr.h);
  new Uint32Array(img.data.buffer).set(spr.data);
  g.putImageData(img, 0, 0);
  return c;
}
const el = (tag, html = '', cls = '') => { const e = document.createElement(tag); if (html) e.innerHTML = html; if (cls) e.className = cls; return e; };

const ONLY = params.get('only'); // one people (?only=ossuar)
for (const id of Object.keys(PEOPLE).filter((k) => !ONLY || k === ONLY)) {
  const S = PEOPLE[id];
  root.append(el('h2', `${S.name.toUpperCase()} — ${S.height[0]}–${S.height[1]} m`), el('p', `${S.text}<br><span class="legend">Factions: ${S.factions.map((f) => f.name).join(', ')}. Dialects: ${S.mute ? 'none (it does not speak)' : S.dialects.map((d) => DIALECTS[d].name).join(', ')}. Wear: ${S.clothing.join(', ')}. Gear: ${S.gear.join(', ')}.</span>`, 'lore'));
  for (let i = 0; i < N; i++) {
    const a = alienOf(SEED * 7919 + i * 104729 + id.length * 31, { species: id }), m = modelOf(a), d = describe(a);
    const row = el('div', '', 'who');
    const views = el('div', '', 'strip');
    for (let v = 0; v < VIEWS; v++) views.append(canvasOf(renderSprite(m, v, 0)));
    const walk = el('div', '', 'strip');
    for (let f = 1; f <= 4; f++) walk.append(canvasOf(renderSprite(m, 2, f)));
    for (let f = 1; f <= 4; f++) walk.append(canvasOf(renderSprite(m, 0, f)));
    const card = el('div', `<b>${d.name}</b><br>${d.sub}<br>${d.info}<br>wears: ${a.clothing}; carries: ${a.gear.join(', ')}${a.pattern !== 'none' ? `; ${a.pattern}` : ''}${a.lines.slice(0, 2).map((l) => `<i>"${l}"</i>`).join('')}`, 'card');
    row.append(views, walk, card);
    root.append(row);
  }
}
document.body.dataset.ready = '1';
