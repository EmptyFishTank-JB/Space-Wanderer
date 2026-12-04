export * from '../../src/render/ui.js?game';

export const RENDER_SCALES = [1, 1.5, 2, 3, 4, 5, 6];
const picker = document.querySelector('#resolution');
const key = 'damian-helm.resolution';
let scale = 1;
export const renderScale = () => scale;

export function setRenderScale(value) {
  if (!RENDER_SCALES.includes(value)) return scale;
  scale = value;
  picker.value = String(scale);
  try { localStorage.setItem(key, String(scale)); } catch {}
  return scale;
}
for (const value of RENDER_SCALES) {
  picker.add(new Option(Math.round(180 * value) + 'p', String(value)));
}
try { setRenderScale(Number(localStorage.getItem(key))); } catch {}
picker.addEventListener('change', () => setRenderScale(Number(picker.value)));
picker.addEventListener('keydown', event => event.stopPropagation());
