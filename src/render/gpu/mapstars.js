// The galaxy map's stars on the card (stage 5, docs/galaxy-map/gpu-stage5.md): every star of the field kept in a buffer on the card, one
// instance a star, and placed, sized, faded and drawn by the shader from the camera's uniforms. Stage 4 had the processor work each of the
// 12,000 stars out every frame (its projection, its depth's fade, its size on the screen, its aura; in the REALISTIC view each glint's pixels
// one instance apiece) and send the result up, 0.3 to 0.8 MB a frame. Here a star's slot holds what does not change as the camera moves
// (its place relative to an origin near the camera, its radius in ly, its color, its aura's and its glint's numbers), written only when the
// star comes into the field or its record changes; each frame sends one float a slot (its strength: the field's fade, the pick's and the
// jump's), and only when that changed. The shader is galmw.js drawMwStars' rules (and galview.js screenRadius, starLook, lookPixels, galmw.js
// auraOf) rule for rule:
//   standard   the star's light at its place, radius screenRadius(R, z) (a dot's light half a pixel across: galmacro.js SPLAT), with its aura
//   REALISTIC  the glint, ONE instance: its disc's pixels and its cross flare (lookPixels) each a SPLAT square at its exact place, summed in
//              the fragment (a pixel overlaps at most two of them along each axis, so four are looked at), the raster's window as addPx
//              clips them; with its aura, as the processor's stage 4 drew it (an aura instance and a box a pixel)
// The processor still works out where the stars are on the screen (the pick, the sight's snap, the names and the marks need that, and the
// card is never read back), but only that: one lean pass with no drawing in it (galmw.js).
import { GEO_FS } from './mapgeo-glsl.js';

/** Floats a slot holds: A = (x, y, z relative to the origin, R ly), B = (aura sigma at a dot, aura strength, glint flare n, flags), C = (r, g, b 0..1, brightness). */
export const SLOT = 12;
/** flags: 1 the realistic view's glint, 2 a black hole's (only its disc's rim). */
export const F_GLINT = 1, F_HOLE = 2;
/** The camera moves this far (ly) from the origin and the origin moves to it (every slot written again: a float's reach). */
export const REBASE_LY = 256;

const COMMON = GEO_FS.slice(GEO_FS.indexOf('float overlap('), GEO_FS.indexOf('void main()'));

export const STARS_VS = `#version 300 es
precision highp float;
in vec4 aA; in vec4 aB; in vec4 aC; in float aK;
uniform vec2 uSize; uniform float uS;
uniform vec3 uE; uniform vec3 uF; uniform vec3 uR; uniform vec3 uU; // the camera (relative to the origin) and its axes
uniform vec4 uView; // cx, cy, FOC, the camera's distance
uniform vec4 uWin;  // the window a star is drawn in (galmw.js inWin): x from -4 to MW + 4, y from 14 to H; the SYSTEM SIZE factor
uniform vec4 uRas;  // the raster's window a glint's pixels are kept in (galmacro.js addPx): x0, y0, w, h
flat out vec4 fA; flat out vec4 fB; flat out vec4 fC; flat out vec4 fR;
out vec2 vL;
void main() {
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // (culled unless it is drawn)
  float k = aK;
  bool keep = k < -0.5;
  if (keep) k = 1.0;
  if (k < 0.02) return; // (hidden, faded out, or an empty slot)
  vec3 d = aA.xyz - uE;
  float z = d.x * uF.x + d.y * uF.y + d.z * uF.z;
  if (z < 0.3) return;
  float x = uView.x + uView.z * (d.x * uR.x + d.y * uR.y + d.z * uR.z) / z, y = uView.y - uView.z * (d.x * uU.x + d.y * uU.y + d.z * uU.z) / z;
  if (!(x > -4.0 && x < uWin.x + 4.0 && y > 14.0 && y < uWin.y)) return;
  float depth = keep ? 1.0 : max(0.3, min(1.0, 1.8 * uView.w / z));
  // galview.js screenRadius
  float r = aA.w * uView.z * uWin.z / max(z, 0.05), dim = 1.0;
  if (r > 4.0) r = 4.0 + 5.0 * (1.0 - exp(-(r - 4.0) / 5.0));
  if (r < 0.5) { dim = max(0.4, r / 0.5); r = 0.5; }
  int fl = int(aB.w + 0.5);
  bool glint = (fl & 1) != 0;
  float a = min(1.0, k * 1.15 * depth) * aC.a * (keep ? 1.0 : dim);
  if (!(a > 0.0)) return;
  float sigma = aB.x + 0.3 * max(0.0, r - 0.5);
  float n = glint ? max(0.0, aB.z - (z > 30.0 ? 1.0 : 0.0) - (z > 90.0 ? 1.0 : 0.0)) : 0.0;
  float h = (glint ? max(ceil(r), floor(r) + n) : max(r, 0.5));
  h = max(h, sigma * 3.0) + 1.5;
  vec2 loc = vec2(mix(-h, h, q.x), mix(-h, h, q.y));
  vec2 pos = (vec2(x, y) + loc) * uS;
  vL = loc;
  fA = vec4(x, y, r, sigma); fB = vec4(aB.y, n, float(fl), 0.0); fC = vec4(aC.rgb, a); fR = uRas;
  gl_Position = vec4(pos.x / uSize.x * 2.0 - 1.0, 1.0 - pos.y / uSize.y * 2.0, 0.0, 1.0);
}
`;

export const STARS_FS = `#version 300 es
precision highp float;
flat in vec4 fA; flat in vec4 fB; flat in vec4 fC; flat in vec4 fR;
in vec2 vL;
uniform float uS;
out vec4 o;
${COMMON}
// a glint's share of the light at the pixel (dx, dy) of its middle (galview.js lookPixels: the disc, the rim a little dimmer, a black hole's
// rim alone; a dot's four soft neighbors; the cross flare past the disc, fading as it goes)
float lookAt(float dx, float dy, float rad, float n, bool hole) {
  float w = 0.0, R = ceil(rad);
  if (abs(dx) <= R && abs(dy) <= R) {
    float dd = sqrt(dx * dx + dy * dy);
    if (dd <= rad && !(hole && rad > 1.0 && dd < rad - 1.0)) w += (dd > rad - 1.0 && rad > 1.2) ? 0.7 : 1.0;
  }
  if (rad < 1.0 && abs(dx) + abs(dy) == 1.0) w += 0.2;
  float e0 = floor(rad);
  if (dy == 0.0 && abs(dx) > e0 && abs(dx) - e0 <= n) w += 0.62 * pow(0.55, abs(dx) - e0 - 1.0);
  if (dx == 0.0 && abs(dy) > e0 && abs(dy) - e0 <= n) w += 0.62 * pow(0.55, abs(dy) - e0 - 1.0);
  return w;
}
void main() {
  float r = fA.z, sigma = fA.w;
  int fl = int(fB.z + 0.5);
  float core = 0.0;
  if ((fl & 1) != 0) {
    bool hole = (fl & 2) != 0;
    vec2 b = floor(vL);
    for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
      vec2 dd = b + vec2(float(i), float(j));
      float w = lookAt(dd.x, dd.y, r, fB.y, hole);
      if (w <= 0.0) continue;
      vec2 P = floor(fA.xy + dd) - fR.xy; // (the raster's pixel it would land in: kept only inside the raster, as addPx keeps it)
      if (P.x < 0.0 || P.y < 0.0 || P.x >= fR.z || P.y >= fR.w) continue;
      core += w * 4.0 * overlap(vL, dd - 0.25, dd + 0.25);
    }
  } else core = r <= 0.5 ? 4.0 * overlap(vL, vec2(-0.25), vec2(0.25)) : clamp(r + 0.5 - length(vL), 0.0, 1.0);
  float aura = sigma > 0.0 ? fB.x * exp(-dot(vL, vL) / (2.0 * sigma * sigma)) : 0.0;
  float al = (core + aura) * fC.a;
  if (al <= 0.0) discard;
  o = addOut(fC.rgb * al);
}
`;

/** Slot numbers (unsorted, repeats allowed) as runs [a0, b0, a1, b1, ...] (b exclusive), sorted and merged. */
export function slotRuns(list) {
  const v = Int32Array.from(list).sort(), out = [];
  for (let i = 0; i < v.length; i++) { const x = v[i]; if (out.length && x <= out[out.length - 1]) { if (x === out[out.length - 1]) out[out.length - 1] = x + 1; continue; } out.push(x, x + 1); }
  return out;
}
function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the map stars' shader: ${gl.getShaderInfoLog(s)}`);
  return s;
}

/**
 * The stars' deck: the slots (the processor's copy, Float32Array) and, once there is a card, their buffer on it. The map's frame calls
 * begin(key, origin) once, then put(star, k) for each star of the field (a slot found or given, the record's static numbers written where they
 * changed: static(slot) the caller's), then end(); draw(...) on the card's frame.
 */
export class StarDeck {
  constructor() {
    this.cap = 0; this.f = new Float32Array(0); this.k = new Float32Array(0); this.kSent = new Float32Array(0); this.kLast = new Float32Array(0); this.moved = false;
    this.recs = []; this.seen = new Int32Array(0); this.free = []; this.n = 0; // (slots in use reach n)
    this.sig = []; // (what each slot's static numbers were written from: [mcolor, reach, pop, inhabited, color], the record's own values)
    this.z = new Float64Array(0); this.zf = new Int32Array(0); // (each slot's depth this frame, and the frame it was worked out in: galmw.js starRpx)
    this.frame = 0; this.key = null; this.O = [0, 0, 0]; this.epoch = 0; // (epoch: moved on whenever a star comes into the deck or leaves it: what a frame's lookups by star can be kept by)
    this.lo = Infinity; this.hi = -1; this.dirty = []; this.kDirty = true; this.stamp = 0; this.gl = null; this.gen = -1;
    this.stats = { slots: 0, wrote: 0, sentStatic: 0, sentK: 0 };
  }
  grow(n) {
    let cap = Math.max(1024, this.cap);
    while (cap < n) cap *= 2;
    if (cap === this.cap) return;
    const f = new Float32Array(cap * SLOT); f.set(this.f); this.f = f;
    const k = new Float32Array(cap); k.set(this.k); this.k = k;
    const ks = new Float32Array(cap); ks.set(this.kSent); this.kSent = ks;
    const kl = new Float32Array(cap); kl.set(this.kLast); this.kLast = kl;
    const s = new Int32Array(cap); s.set(this.seen); this.seen = s;
    const z = new Float64Array(cap); z.set(this.z); this.z = z;
    const zf = new Int32Array(cap); zf.set(this.zf); this.zf = zf;
    this.cap = cap; this.lo = 0; this.hi = this.n - 1; this.resized = true;
  }
  /**
   * A frame starts: key (what every slot's static numbers depend on: the view, the POPULATION SCALING row), C (the camera, ly). A new key and every
   * slot is written again; the camera REBASE_LY from the origin and the slots' places are moved to a new one where they are (2026-12-27: they were
   * written again, the 12,000 records' numbers worked out afresh in one frame, every REBASE_LY of a pan). Returns whether the slots were all let go.
   */
  begin(key, C) {
    this.frame++; this.stats.wrote = 0;
    const far = Math.hypot(C[0] - this.O[0], C[1] - this.O[1], C[2] - this.O[2]) > REBASE_LY;
    if (key === this.key && far) { // (only the origin moved: the slots' places moved under it in place, the records' numbers not worked out again; the range sent)
      const O = [Math.round(C[0]), Math.round(C[1]), Math.round(C[2])], f = this.f;
      for (let i = 0; i < this.n; i++) { const s = this.recs[i]; if (!s) continue; const o = i * SLOT, p = s.pos; f[o] = p[0] - O[0]; f[o + 1] = p[1] - O[1]; f[o + 2] = p[2] - O[2]; } // (from the star's own place, as write() puts it: no float error carried from one origin to the next)
      this.O = O; this.lo = 0; this.hi = this.n - 1; this.whole = true; this.moved = true;
      return false;
    }
    if (key !== this.key) {
      this.key = key; this.O = [Math.round(C[0]), Math.round(C[1]), Math.round(C[2])];
      this.sig.length = 0; // (every record's numbers written again)
      this.lo = 0; this.hi = this.n - 1; this.moved = true;
      return true;
    }
    return false;
  }
  /** The slot of a star (given one if it has none), and whether its static numbers are to be written (it is new, or the frame said so). */
  slot(s) {
    let i = s._ds;
    if (i === undefined || this.recs[i] !== s) {
      i = this.n++; // (a newcomer at the end, not in a freed slot: a pan's newcomers are then one run to send, not scattered over the deck; the freed slots go at the next compaction)
      if (i >= this.cap) this.grow(i + 1);
      this.recs[i] = s; s._ds = i; this.sig[i] = null; this.epoch++;
    }
    this.seen[i] = this.frame;
    return i;
  }
  /** Whether a star was put this frame. */
  has(s) { const i = this.slotOf(s); return i >= 0 && this.seen[i] === this.frame; }
  /** A star's slot, or -1 if it has none. */
  slotOf(s) { const i = s._ds; return i !== undefined && this.recs[i] === s ? i : -1; }
  /** Whether the record a slot holds changed since its numbers were written (or they never were). */
  changed(i, s) { const g = this.sig[i]; return !g || g[0] !== s.mcolor || g[1] !== s.reach || g[2] !== s.pop || g[3] !== s.inhabited || g[4] !== s.color; }
  /** The record's values its slot was written from (changed() compares them). */
  mark(i, s) { const g = this.sig[i] || (this.sig[i] = [null, null, null, null, null]); g[0] = s.mcolor; g[1] = s.reach; g[2] = s.pop; g[3] = s.inhabited; g[4] = s.color; }
  /** A slot's static numbers written (12 floats from o: see SLOT). */
  write(i, a0, a1, a2, R, sig, auraA, n, flags, c, al) {
    const f = this.f, o = i * SLOT, O = this.O;
    f[o] = a0 - O[0]; f[o + 1] = a1 - O[1]; f[o + 2] = a2 - O[2]; f[o + 3] = R;
    f[o + 4] = sig; f[o + 5] = auraA; f[o + 6] = n; f[o + 7] = flags;
    f[o + 8] = c[0] / 255; f[o + 9] = c[1] / 255; f[o + 10] = c[2] / 255; f[o + 11] = al;
    if (i < this.lo) this.lo = i;
    if (i > this.hi) this.hi = i;
    this.dirty.push(i);
    this.stats.wrote++;
  }
  /** The frame's stars are all put: a slot not seen this frame is let go (its strength 0, the slot free for another star). */
  end() {
    const k = this.k, seen = this.seen, fr = this.frame;
    for (let i = 0; i < this.n; i++) if (seen[i] !== fr && this.recs[i]) { const s = this.recs[i]; if (s._ds === i) s._ds = undefined; this.recs[i] = null; this.sig[i] = null; k[i] = 0; this.free.push(i); this.epoch++; this.moved = true; }
    const live = this.n - this.free.length;
    if (this.n > 2 * live + 1024) this.compact(); // (a field mostly let go, a new view's: the slots in use moved down, so the draw runs over no more than it holds)
    // (the stamp moves on when anything the card draws changed since the last frame: a slot written, let go or moved, a strength)
    let same = !this.moved && this.stats.wrote === 0 && this.n === this.nLast;
    if (same) for (let i = 0; i < this.n; i++) if (k[i] !== this.kLast[i]) { same = false; break; }
    this.kLast.set(k.subarray(0, this.n)); this.nLast = this.n; this.moved = false;
    if (!same) this.stamp++;
    this.stats.slots = this.n;
  }
  /** The slots in use moved down to 0.. (their order kept), every one of them to be sent again. */
  compact() {
    let j = 0;
    const f = this.f, k = this.k;
    for (let i = 0; i < this.n; i++) {
      const s = this.recs[i];
      if (!s) continue;
      if (i !== j) {
        f.copyWithin(j * SLOT, i * SLOT, (i + 1) * SLOT); k[j] = k[i]; this.z[j] = this.z[i]; this.zf[j] = this.zf[i]; this.seen[j] = this.seen[i];
        this.recs[j] = s; this.sig[j] = this.sig[i]; s._ds = j;
      }
      j++;
    }
    for (let i = j; i < this.n; i++) { this.recs[i] = null; this.sig[i] = null; k[i] = 0; }
    this.recs.length = j; this.sig.length = j; this.n = j; this.free.length = 0; this.epoch++;
    this.lo = 0; this.hi = j - 1; this.kSent.fill(NaN); this.moved = true; this.whole = true; // (every slot moved: the range, not the written runs)
  }
  /** On the card: the slots' buffers brought up to date (only what changed), then one instanced draw of every slot, additive. */
  draw(m, W, H, s, u) {
    const gl = m.gl;
    if (this.gl !== gl || this.gen !== m.generation) this.init(m);
    const P = this.p;
    gl.useProgram(P.prog);
    gl.bindVertexArray(P.vao);
    if (this.n > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, P.fb);
      if (this.resized || P.cap !== this.cap) { gl.bufferData(gl.ARRAY_BUFFER, this.f.subarray(0, this.cap * SLOT), gl.DYNAMIC_DRAW); this.stats.sentStatic += this.cap * SLOT * 4; }
      else if (this.lo <= this.hi) {
        // (the written slots as runs, where few: a pan's newcomers land in freed slots all over the deck, and one range from the lowest to the
        // highest would send most of it; many runs, or a full one, and the range goes as one)
        const runs = !this.whole && this.dirty.length <= 512 ? slotRuns(this.dirty) : null;
        if (runs && runs.length <= 32) for (let r = 0; r < runs.length; r += 2) { gl.bufferSubData(gl.ARRAY_BUFFER, runs[r] * SLOT * 4, this.f.subarray(runs[r] * SLOT, runs[r + 1] * SLOT)); this.stats.sentStatic += (runs[r + 1] - runs[r]) * SLOT * 4; }
        else { gl.bufferSubData(gl.ARRAY_BUFFER, this.lo * SLOT * 4, this.f.subarray(this.lo * SLOT, (this.hi + 1) * SLOT)); this.stats.sentStatic += (this.hi + 1 - this.lo) * SLOT * 4; }
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, P.kb);
      if (this.resized || P.cap !== this.cap) gl.bufferData(gl.ARRAY_BUFFER, this.k.subarray(0, this.cap), gl.DYNAMIC_DRAW);
      else {
        let lo = -1, hi = -1;
        const k = this.k, ks = this.kSent;
        for (let i = 0; i < this.n; i++) if (k[i] !== ks[i]) { if (lo < 0) lo = i; hi = i; }
        if (lo >= 0) { gl.bufferSubData(gl.ARRAY_BUFFER, lo * 4, k.subarray(lo, hi + 1)); this.stats.sentK += (hi + 1 - lo) * 4; }
      }
      this.kSent.set(this.k.subarray(0, this.n));
      P.cap = this.cap; this.resized = false; this.lo = Infinity; this.hi = -1; this.dirty.length = 0; this.whole = false;
      gl.uniform2f(P.u.size, W, H); gl.uniform1f(P.u.sc, s);
      gl.uniform3f(P.u.e, u.C[0] - this.O[0], u.C[1] - this.O[1], u.C[2] - this.O[2]);
      gl.uniform3f(P.u.f, u.f[0], u.f[1], u.f[2]); gl.uniform3f(P.u.r, u.r[0], u.r[1], u.r[2]); gl.uniform3f(P.u.u, u.u[0], u.u[1], u.u[2]);
      gl.uniform4f(P.u.view, u.cx, u.cy, u.foc, u.dist); gl.uniform4f(P.u.win, u.MW, u.H, u.sizeK, 0); gl.uniform4f(P.u.ras, u.ras[0], u.ras[1], u.ras[2], u.ras[3]);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.n);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
    return 1;
  }
  init(m) {
    const gl = (this.gl = m.gl);
    this.gen = m.generation;
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, STARS_VS));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, STARS_FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`the map stars' shader: ${gl.getProgramInfoLog(prog)}`);
    const U = (n) => gl.getUniformLocation(prog, n);
    const P = (this.p = { prog, vao: gl.createVertexArray(), fb: gl.createBuffer(), kb: gl.createBuffer(), cap: -1,
      u: { size: U('uSize'), sc: U('uS'), e: U('uE'), f: U('uF'), r: U('uR'), u: U('uU'), view: U('uView'), win: U('uWin'), ras: U('uRas') } });
    gl.bindVertexArray(P.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, P.fb);
    ['aA', 'aB', 'aC'].forEach((name, i) => { const loc = gl.getAttribLocation(prog, name); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, SLOT * 4, i * 16); gl.vertexAttribDivisor(loc, 1); });
    gl.bindBuffer(gl.ARRAY_BUFFER, P.kb);
    const lk = gl.getAttribLocation(prog, 'aK'); gl.enableVertexAttribArray(lk); gl.vertexAttribPointer(lk, 1, gl.FLOAT, false, 4, 0); gl.vertexAttribDivisor(lk, 1);
    gl.bindVertexArray(null);
    this.resized = true; // (a new card's buffers: everything up)
    this.kSent.fill(NaN);
  }
}
