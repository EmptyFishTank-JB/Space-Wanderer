// The reference images' pictures (the data model is src/editor/references.js): fetched or decoded once each and kept,
// so a view draws them on every frame; a picture loaded from disk is read, and shrunk when it is too big to keep in
// the browser's storage with the design; the repo's concept art is listed from its catalog.json.
import { fitSize, sourceUrl, MAX_SIDE } from '../references.js';

export const CONCEPTS = 'assets/concepts/ships/';
/** The most characters a picture's data: URL may take in the design (the browser keeps about five million for a whole page). */
export const MAX_CHARS = 1_500_000;

const cache = new Map();
/**
 * A reference's picture if it is ready, else null (it's being loaded; `onReady` is called once it is, or `onFail`).
 * `state(r)` says 'loading', 'ready' or 'failed'.
 */
export function imageFor(r, onReady, onFail) {
  const url = sourceUrl(r);
  let e = cache.get(url);
  if (!e) {
    e = { img: new Image(), state: 'loading', waiting: [] };
    cache.set(url, e);
    e.img.onload = () => { e.state = 'ready'; for (const f of e.waiting.splice(0)) f(true); };
    e.img.onerror = () => { e.state = 'failed'; for (const f of e.waiting.splice(0)) f(false); };
    e.img.src = url;
  }
  if (e.state === 'ready') return e.img;
  if (e.state === 'loading') e.waiting.push((ok) => (ok ? onReady && onReady() : onFail && onFail()));
  return null;
}
export const state = (r) => { const e = cache.get(sourceUrl(r)); return e ? e.state : 'loading'; };

/** An image from a URL, decoded: resolves to the Image (rejects if it isn't one). */
export function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => (img.naturalWidth > 0 ? resolve(img) : reject(new Error('the picture has no size')));
    img.onerror = () => reject(new Error('that is not a picture this browser can show'));
    img.src = url;
  });
}

/** A picture file read as { url (a data: URL), name, aspect }; shrunk (and kept as WebP) when it is too big to keep with the design. */
export async function readPictureFile(file) {
  const raw = await new Promise((resolve, reject) => { const fr = new FileReader(); fr.onload = () => resolve(String(fr.result)); fr.onerror = () => reject(new Error('could not read the file')); fr.readAsDataURL(file); });
  const img = await loadImage(raw);
  const aspect = img.naturalHeight / img.naturalWidth;
  if (raw.length <= MAX_CHARS && Math.max(img.naturalWidth, img.naturalHeight) <= MAX_SIDE) return { url: raw, name: file.name, aspect };
  let [w, h] = fitSize(img.naturalWidth, img.naturalHeight), q = 0.9, url = raw;
  for (let i = 0; i < 12; i++) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    url = c.toDataURL('image/webp', q);
    if (url.length <= MAX_CHARS) break;
    if (q > 0.6) q -= 0.15; else { w = Math.max(1, Math.round(w * 0.8)); h = Math.max(1, Math.round(h * 0.8)); }
  }
  return { url, name: file.name, aspect };
}

/** A picture chosen from disk: a File, or null. */
export function pickPicture() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/*'; input.style.display = 'none';
    input.addEventListener('change', () => { const f = input.files && input.files[0]; input.remove(); resolve(f || null); });
    input.addEventListener('cancel', () => { input.remove(); resolve(null); });
    document.body.append(input);
    input.click();
  });
}

let concepts = null;
/** The repo's concept art: [{ id, description, path }] from assets/concepts/ships/catalog.json (fetched once). */
export async function conceptList() {
  if (concepts) return concepts;
  const r = await fetch(`../${CONCEPTS}catalog.json`);
  if (!r.ok) throw new Error(`${r.status} ${CONCEPTS}catalog.json`);
  const j = await r.json();
  concepts = (j.ships || []).map((s) => ({ id: s.id, description: s.description || '', size: s.size || '', path: `${CONCEPTS}${s.id}.webp` }));
  return concepts;
}
