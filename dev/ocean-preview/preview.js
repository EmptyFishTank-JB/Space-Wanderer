// A preview of Codex's sea for Damian 1020 (proposals/damian-helm: coast.frag, its shader, and ocean.js, its wave
// trains, sea floor, sites and the Blackwater storm), run on its own page without the game, so it can be looked at
// and flown over freely: its sites, the star's height and heading, the resolution and the clock. Codex's files are
// read as they are; the shader's fixed sun is swapped for one set here, in memory only.
import { sites, bed, swell, waveSumGLSL, stormSumGLSL, stormCenter, windAt } from '../../proposals/damian-helm/ocean.js';

const canvas = document.getElementById('sea');
const info = document.getElementById('info');
const fail = (m) => { document.getElementById('err').textContent = m; console.error(m); };

const gl = canvas.getContext('webgl', { antialias: false, alpha: false, preserveDrawingBuffer: true });
if (!gl) fail('This preview needs WebGL.');

let set;
async function build() {
  const res = await fetch(new URL('../../proposals/damian-helm/coast.frag', import.meta.url));
  if (!res.ok) throw Error('coast.frag not found');
  const frag = (await res.text())
    .replace('WAVE_TRAIN_SUM', waveSumGLSL).replace('STORM_SUM', stormSumGLSL)
    .replace('precision highp float;', 'precision highp float;\nuniform vec3 sunDir;')
    .split('vec3 sun=normalize(vec3(-.63,1.,.32))').join('vec3 sun=sunDir');
  const pg = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'], [gl.FRAGMENT_SHADER, frag]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(pg, s);
  }
  gl.linkProgram(pg);
  if (!gl.getProgramParameter(pg, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(pg));
  gl.useProgram(pg);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(pg, 'p');
  gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  // (the rain's ripple stamps: none here, an empty texture for the shader to read)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, 256, 256, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, new Uint8Array(256 * 256));
  const loc = new Map();
  set = (k, ...v) => { if (!loc.has(k)) loc.set(k, gl.getUniformLocation(pg, k)); gl['uniform' + v.length + 'fv'](loc.get(k), v); };
}

// ───────── the camera: x east, y north, z up, in meters; yaw from east toward north ─────────
const cam = { x: 0, y: 0, z: 20, yaw: Math.PI / 2, pitch: -0.12 };
let simT = 40, rate = 1, dusk = 0;
function goSite(key) {
  const s = sites[key];
  Object.assign(cam, { x: s.x, y: s.y, z: s.h, yaw: Math.PI / 2, pitch: s.pitch ?? -0.12 });
  document.querySelectorAll('#sites button').forEach((b) => b.classList.toggle('on', b.dataset.site === key));
  dusk = key === 'lagoon' ? 1 : 0; document.getElementById('dusk').checked = !!dusk;
}
const box = document.getElementById('sites');
for (const [k, s] of Object.entries(sites)) {
  if (k === 'orbit') continue; // (Codex's orbit site is the game's globe, not this shader)
  const b = Object.assign(document.createElement('button'), { textContent: s.name, title: s.note });
  b.dataset.site = k; b.onclick = () => goSite(k); box.appendChild(b);
}

function resize(w) {
  canvas.width = w; canvas.height = Math.round((w * 9) / 16);
  gl.viewport(0, 0, canvas.width, canvas.height);
  const k = Math.max(1, Math.floor(Math.min(innerWidth / canvas.width, innerHeight / canvas.height)));
  canvas.style.width = `${canvas.width * k}px`; canvas.style.height = `${canvas.height * k}px`;
  document.querySelectorAll('[data-res]').forEach((b) => b.classList.toggle('on', +b.dataset.res === w));
}
document.querySelectorAll('[data-res]').forEach((b) => { b.onclick = () => resize(+b.dataset.res); });
document.querySelectorAll('[data-time]').forEach((b) => { b.onclick = () => { rate = +b.dataset.time; document.querySelectorAll('[data-time]').forEach((x) => x.classList.toggle('on', x === b)); }; });
document.getElementById('dusk').onchange = (e) => { dusk = e.target.checked ? 1 : 0; };
addEventListener('resize', () => resize(canvas.width));

const keys = new Set();
addEventListener('keydown', (e) => { if (e.target.tagName === 'INPUT') return; keys.add(e.key.toLowerCase()); if (e.key.toLowerCase() === 'h') document.getElementById('panel').toggleAttribute('hidden'); if (e.key.startsWith('Arrow')) e.preventDefault(); });
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
let drag = null;
canvas.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY]; canvas.classList.add('drag'); canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointerup', () => { drag = null; canvas.classList.remove('drag'); });
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  cam.yaw -= (e.clientX - drag[0]) * 0.004; cam.pitch = Math.max(-1.45, Math.min(1.45, cam.pitch - (e.clientY - drag[1]) * 0.004));
  drag = [e.clientX, e.clientY];
});

const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  simT += dt * rate;
  const fast = keys.has('shift') ? 12 : 1, sp = (cam.z < 200 ? 40 : 40 + cam.z * 0.5) * fast;
  const turn = 1.2 * dt;
  if (keys.has('arrowleft')) cam.yaw += turn;
  if (keys.has('arrowright')) cam.yaw -= turn;
  if (keys.has('arrowup')) cam.pitch = Math.min(1.45, cam.pitch + turn);
  if (keys.has('arrowdown')) cam.pitch = Math.max(-1.45, cam.pitch - turn);
  const fx = Math.cos(cam.yaw), fy = Math.sin(cam.yaw);
  const mv = (keys.has('w') ? 1 : 0) - (keys.has('s') ? 1 : 0), st = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0);
  cam.x += (fx * mv + fy * st) * sp * dt; cam.y += (fy * mv - fx * st) * sp * dt;
  cam.z += ((keys.has('r') ? 1 : 0) - (keys.has('f') ? 1 : 0)) * sp * dt;
  // (never under the water or the reef: a couple of meters over whichever is higher)
  cam.z = Math.min(9000, Math.max(cam.z, Math.max(bed(cam.x, cam.y), swell(cam.x, cam.y, simT)) + 2));

  const f = [Math.cos(cam.pitch) * fx, Math.cos(cam.pitch) * fy, Math.sin(cam.pitch)];
  const r = norm(cross(f, [0, 0, 1])), u = cross(r, f);
  const sh = (+document.getElementById('sunH').value * Math.PI) / 180, sa = (+document.getElementById('sunA').value * Math.PI) / 180;
  document.getElementById('sunHv').textContent = `${document.getElementById('sunH').value}°`;
  document.getElementById('sunAv').textContent = `${document.getElementById('sunA').value}°`;
  set('sunDir', Math.cos(sh) * Math.cos(sa), Math.cos(sh) * Math.sin(sa), Math.sin(sh));
  set('eye', cam.x, cam.y, cam.z); set('fw', ...f); set('rt', ...r); set('up', ...u);
  set('cell', ...stormCenter); set('rippleOrigin', cam.x - 32, cam.y - 32);
  set('time', simT); set('dusk', dusk); set('size', canvas.width, canvas.height); set('lens', 0.45);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  const w = windAt(cam.x, cam.y, cam.z, simT), toStorm = Math.hypot(cam.x - stormCenter[0], cam.y - stormCenter[1]) / 1000;
  const hdg = ((90 - (cam.yaw * 180) / Math.PI) % 360 + 360) % 360;
  info.textContent = `x ${cam.x.toFixed(0)} m  y ${cam.y.toFixed(0)} m  height ${cam.z.toFixed(1)} m  heading ${hdg.toFixed(0)}°\n` +
    `Blackwater ${toStorm.toFixed(1)} km  rain ${(w.rain * 100).toFixed(0)}%  wind ${Math.hypot(w.east, w.north).toFixed(1)} m/s  t ${simT.toFixed(0)} s`;
  requestAnimationFrame(frame);
}

build().then(() => {
  resize(320);
  const q = new URLSearchParams(location.search).get('site');
  goSite(q && sites[q] && q !== 'orbit' ? q : 'reef');
  document.querySelector('[data-time="1"]').classList.add('on');
  requestAnimationFrame(frame);
}).catch((e) => fail(String(e.message || e)));
