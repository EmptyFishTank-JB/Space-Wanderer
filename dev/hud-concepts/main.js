// The page: one concept over one frame at one size, composed as the game does (the picture, then the UI layer at its own grain over it).
import { makeScenes, W0, H0 } from './scenes.js';
import { layoutUi, setUiSize } from '../../src/render/ui.js';
import * as UI from '../../src/render/ui.js';

const q = new URLSearchParams(location.search);
const concept = q.get('concept') || 'console', sceneId = q.get('scene') || 'flight', res = q.get('res') || '320', hold = q.get('hold') === '1';
try {
  const scenes = await makeScenes();
  const sc = scenes[sceneId];
  if (false) console.log(JSON.stringify({ cam: sc.cam, models: sc.models.map((m) => ({ id: m.id, p: m.p, cls: m.cls && m.cls.id })), station: sc.scene.station && { c: sc.scene.station.c, name: sc.scene.station.name }, bodies: sc.scene.bodies.map((b) => ({ id: b.id, c: b.c, R: b.R, kind: b.kind })).slice(0, 12) }));
  const [SW, SH, s] = res === '1080' ? [1920, 1080, 6] : [960, 540, 3];
  setUiSize(res === '1080' ? 0.7 : 1);
  layoutUi(SW, SH, s);
  const out = document.getElementById('c');
  out.width = SW; out.height = SH; out.style.width = `${SW}px`; out.style.height = `${SH}px`;
  const octx = out.getContext('2d');
  // the picture: rendered at 3x its pixels at most (the renderer's finest), laid over the screen with no smoothing
  const rs = res === '1080' ? 3 : 1, pic = Object.assign(document.createElement('canvas'), { width: W0 * rs, height: H0 * rs });
  sc.frame(pic.getContext('2d', { willReadFrequently: true }), rs);
  octx.imageSmoothingEnabled = false;
  octx.drawImage(pic, 0, 0, SW, SH);
  // the UI layer
  const ui = Object.assign(document.createElement('canvas'), { width: UI.UW, height: UI.UH }), uctx = ui.getContext('2d');
  const mod = await import(`./${concept}.js`);
  mod.draw(uctx, { UW: UI.UW, UH: UI.UH, UK: UI.UK, U: UI.U, scene: sc, hold, res });
  octx.drawImage(ui, 0, 0, UI.UW * UI.U, UI.UH * UI.U);
  window.hudReady = true;
} catch (e) { window.hudError = String(e && e.stack || e); console.log(window.hudError); }
