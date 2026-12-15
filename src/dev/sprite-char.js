// DEVELOPER PAGE: a sprite-set character (src/render/spritechar.js) standing in a small walk scene (the walk's own raster: floor,
// a back wall, pillars to stand behind and in front of, for the depth test), with a camera you orbit in yaw and pitch to watch
// the frame's yaw and elevation band switch. For looking at a set; it saves nothing.
import { Raster, pack } from '../walk/raster.js';
import { loadSpriteSet, drawSpriteChar, relativeYaw, relativeElevation } from '../render/spritechar.js';

const params = new URLSearchParams(location.search);
const num = (k, d) => (params.has(k) ? +params.get(k) : d);
const S = { az: num('az', 35), elev: num('elev', 10), facing: num('facing', 0), dist: num('dist', 5), action: params.get('action') || 'walk', t: num('t', 0), still: params.has('still') };
const SET = params.get('set') || 'test-figure';

const view = document.getElementById('view'), ctx = view.getContext('2d');
const R = new Raster(), layer = document.createElement('canvas');
layer.width = R.w; layer.height = R.h;
const lctx = layer.getContext('2d'), img = new ImageData(R.bytes, R.w, R.h);
const state = {}; // the hysteresis, kept between frames
const rad = (d) => (d * Math.PI) / 180;

// the controls
const ctl = document.getElementById('ctl'), inputs = {};
const control = (key, label, min, max, step) => {
  const l = document.createElement('label'), r = document.createElement('input'), o = document.createElement('output');
  l.textContent = label; r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = S[key];
  const sync = () => { o.textContent = Math.round(S[key] * 10) / 10; r.value = S[key]; };
  r.oninput = () => { S[key] = +r.value; sync(); };
  ctl.append(l, r, o); inputs[key] = sync; sync();
};
control('az', 'camera yaw', -180, 180, 1); control('elev', 'camera pitch', -60, 89, 1); control('facing', 'figure facing', -180, 180, 1); control('dist', 'distance m', 1.5, 12, 0.1);
{
  const l = document.createElement('label'), sel = document.createElement('select'), o = document.createElement('output');
  l.textContent = 'action'; ctl.append(l, sel, o);
  sel.onchange = () => { S.action = sel.value; };
  inputs.action = (names) => { sel.innerHTML = names.map((n) => `<option${n === S.action ? ' selected' : ''}>${n}</option>`).join(''); };
}

// orbit by dragging, zoom by the wheel
let drag = null;
view.onpointerdown = (e) => { drag = [e.clientX, e.clientY]; view.setPointerCapture(e.pointerId); view.style.cursor = 'grabbing'; };
view.onpointerup = () => { drag = null; view.style.cursor = 'grab'; };
view.onpointermove = (e) => {
  if (!drag) return;
  S.az = ((S.az - (e.clientX - drag[0]) * 0.4 + 540) % 360) - 180; S.elev = Math.max(-60, Math.min(89, S.elev + (e.clientY - drag[1]) * 0.3));
  drag = [e.clientX, e.clientY]; inputs.az(); inputs.elev();
};
view.onwheel = (e) => { e.preventDefault(); S.dist = Math.max(1.5, Math.min(12, S.dist * (e.deltaY > 0 ? 1.08 : 0.93))); inputs.dist(); };

const FLOOR = [pack([74, 78, 88]), pack([62, 66, 76])], WALL = pack([96, 104, 120]), PILLAR = [pack([140, 120, 90]), pack([112, 96, 72])];
/** A box as five polys (no bottom), flat colors. */
function box(x0, x1, y0, y1, z0, z1, cs) {
  const q = (pts, c) => R.poly(pts, null, { color: c });
  q([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], cs[0]);
  q([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], cs[1]); q([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], cs[0]);
  q([[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]], cs[1]); q([[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]], cs[0]);
}

let set = null;
function frame(now) {
  const t = S.still ? S.t : now / 1000 + S.t, az = rad(S.az), el = rad(S.elev), target = [0, 0, set ? set.m.height * 0.5 : 0.88];
  const eye = [target[0] + Math.cos(el) * Math.cos(az) * S.dist, target[1] + Math.cos(el) * Math.sin(az) * S.dist, target[2] + Math.sin(el) * S.dist];
  R.begin({ at: eye, yaw: az + Math.PI, pitch: -el });
  for (let i = -10; i < 10; i++) for (let j = -10; j < 10; j++) R.poly([[i, j, 0], [i + 1, j, 0], [i + 1, j + 1, 0], [i, j + 1, 0]], null, { color: FLOOR[(i + j) & 1] });
  R.poly([[-9, -10, 0], [-9, 10, 0], [-9, 10, 4], [-9, -10, 4]], null, { color: WALL }); // a wall behind
  for (const [x, y] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) box(x - 0.25, x + 0.25, y - 0.25, y + 0.25, 0, 3, PILLAR); // four pillars to stand behind or in front of
  box(0.9, 1.4, -1.6, -1.1, 0, 0.6, PILLAR); // and a low crate by the figure, hiding its feet from some angles
  const camR = [-Math.sin(az + Math.PI), Math.cos(az + Math.PI)];
  let pick = null;
  if (set) pick = drawSpriteChar(R, set, { action: S.action, t, facing: rad(S.facing), at: [0, 0, 0], eye, camR, state });
  const g = ctx; g.imageSmoothingEnabled = false;
  const sky = g.createLinearGradient(0, 0, 0, R.h); sky.addColorStop(0, '#202838'); sky.addColorStop(1, '#3a4254');
  g.fillStyle = sky; g.fillRect(0, 0, R.w, R.h);
  lctx.putImageData(img, 0, 0); g.drawImage(layer, 0, 0);
  if (pick && set) hud(pick, eye);
  window.__spriteChar = { S, pick, state };
  if (!S.still) requestAnimationFrame(frame);
  window.rendered = true;
}

const bandsEl = document.getElementById('bands'), infoEl = document.getElementById('info');
let built = false, cvs = [];
function hud(pick, eye) {
  const m = set.m;
  if (!built) {
    built = true;
    m.elevations.forEach((e, i) => { const f = document.createElement('figure'), c = document.createElement('canvas'); c.width = m.frame.w; c.height = m.frame.h; c.style.width = `${m.frame.w * 3}px`; c.style.height = `${m.frame.h * 3}px`; f.append(c, `${e}°`); bandsEl.append(f); cvs.push([f, c]); });
  }
  cvs.forEach(([f, c], i) => {
    f.className = i === pick.elev ? 'on' : '';
    const { tex } = set.frame(pick.action, i, pick.yaw, pick.frame), g = c.getContext('2d'), im = g.createImageData(tex.w, tex.h);
    new Uint32Array(im.data.buffer).set(tex.data); g.clearRect(0, 0, c.width, c.height); g.putImageData(im, 0, 0);
  });
  const rel = ((relativeYaw(rad(S.facing), [0, 0, 0], eye) * 180 / Math.PI) % 360 + 360) % 360;
  infoEl.textContent = `viewer yaw round the figure ${rel.toFixed(0)}° -> yaw ${pick.yaw} of ${m.yaws} (${(pick.yaw * 360 / m.yaws).toFixed(0)}°)${pick.mirror ? ' mirrored' : ''}\nviewer elevation ${relativeElevation([0, 0, 0], eye, m.height).toFixed(0)}° -> band ${pick.elev} (${m.elevations[pick.elev]}°)\n${pick.action} frame ${pick.frame + 1}/${m.actions[pick.action].frames}`;
}

try {
  set = await loadSpriteSet(new URL(`../../assets/sprites/${SET}/manifest.json`, import.meta.url).href);
  inputs.action(Object.keys(set.m.actions));
} catch (e) { infoEl.textContent = `could not load the set "${SET}": ${e.message}`; }
requestAnimationFrame(frame);
