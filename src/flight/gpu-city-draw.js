// A settled world's city on the graphics card (src/city/gen.js plans it, src/city/view.js says what is drawn this frame): ONE program, one box mesh, the whole city's
// records (12 floats each: a building, a sign, a beacon, a tile's pavement, a park) in one static buffer sent ONCE, and per frame only a few uniforms and one instanced draw a
// visible tile (the buffer's attribute pointers moved to the tile's records: no instance offset in WebGL2). Zero readbacks. It is a pass of the shared GPU frame
// (src/render/gpu/frame.js), like the trackside pieces': the frame's depth tests every pixel and the pass writes the same depth after it.
//
// Everything about a building's look is made in the fragment shader from the record and the face's coordinates: the window grid (3 m by 3.4 m cells), which are lit (a hash of the
// building's seed, the face and the cell, against the star's height over the horizon: they come on at dusk, a share stays on late), the roof's trims, the corner lines and crowns,
// the stacks' bands. No texture a building. The signs read one atlas (signs.js: a slot a text, a mask the neon colors), the alien scripts' signs show their plain reading
// when the player has the translator (hand.translate). Far away the windows' pattern fades to its average (fwidth), so there is no shimmer at 320 x 180.
import { signClock } from './card-time.js';
import { gpuDevice, gpuMade, gpuFailed, gpuOk } from '../render/gpu/context.js';
import { frameOf, withZ } from '../render/gpu/frame.js';
import { NEAR } from '../walk/raster.js';
import { STRIDE } from '../city/gen.js';
import { drawList } from '../city/view.js';
import { bakeSignAtlas, SLOT_W, SLOT_H, PER_ROW } from '../city/signs.js';
import { OCCUPANCY } from '../city/palette.js';
import { WX_DECL, WX_FN, WX_SMEAR, wxLocs, wxBind } from './gpu-city-wx.js';
import { glError } from '../render/gpu/gl-check.js';

export const CITY_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;     // the unit box: x, y -0.5..0.5, z 0..1
layout(location = 1) in float aFace;   // 0 +x, 1 -x, 2 +y, 3 -y, 4 top, 5 bottom
layout(location = 2) in vec4 iA;       // x, y, base height, yaw (the port's frame, m)
layout(location = 3) in vec4 iB;       // width, depth, height, seed (a sign: width, thickness, height, its slot)
layout(location = 4) in vec4 iC;       // kind, district or neon, wall or alt slot, flags
uniform vec4 uView;                    // picture width, height, focal length, near
uniform vec3 uOrg, uF, uR, uN;         // the port's origin and axes in the camera's frame (right, up, ahead)
uniform float uRm;                     // the world's radius (m): the ground curves away from the port's plane
flat out vec4 vB; flat out vec4 vC; flat out float vFace; flat out vec3 vNs;
out vec3 vLoc; out vec2 vUV; out vec2 vSz;
void main() {
  float kind = iC.x;
  vec3 size = (kind > 1.5 && kind < 2.5) ? vec3(iB.x) : iB.xyz;
  vec3 lp = vec3(aPos.x * size.x, aPos.y * size.y, aPos.z * size.z);
  if (kind < 0.5 && aPos.z < 0.001) lp.z -= 8.0; // (a building's foundation: down into the ground)
  float cy = cos(iA.w), sy = sin(iA.w);
  vec2 xy = vec2(lp.x * cy - lp.y * sy, lp.x * sy + lp.y * cy) + iA.xy;
  vec3 P = vec3(xy, iA.z + lp.z - dot(xy, xy) / (2.0 * uRm));
  int f = int(aFace + 0.5);
  vec2 nl = f == 0 ? vec2(1, 0) : f == 1 ? vec2(-1, 0) : f == 2 ? vec2(0, 1) : f == 3 ? vec2(0, -1) : vec2(0);
  vNs = vec3(nl.x * cy - nl.y * sy, nl.x * sy + nl.y * cy, f == 4 ? 1.0 : f == 5 ? -1.0 : 0.0);
  float u = f == 0 ? lp.y + size.y * 0.5 : f == 1 ? size.y * 0.5 - lp.y : f == 2 ? size.x * 0.5 - lp.x : lp.x + size.x * 0.5;
  vUV = vec2(u, lp.z); vSz = f < 2 ? vec2(size.y, size.z) : vec2(size.x, size.z);
  if (f >= 4) { vUV = lp.xy + size.xy * 0.5; vSz = size.xy; }
  vLoc = vec3(xy, P.z); vB = iB; vC = iC; vFace = aFace;
  vec3 v = uOrg + P.x * uF + P.y * uR + P.z * uN;
  gl_Position = vec4(v.x * 2.0 * uView.z / uView.x, -v.y * 2.0 * uView.z / uView.y, v.z - 2.0 * uView.w, v.z);
}
`;
export const CITY_FS = `#version 300 es
precision highp float;
precision highp sampler2D;
flat in vec4 vB; flat in vec4 vC; flat in float vFace; flat in vec3 vNs;
in vec3 vLoc; in vec2 vUV; in vec2 vSz;
layout(location = 0) out vec4 oC;
layout(location = 1) out vec4 oZ;
uniform sampler2D uBaseZ;     // the picture's depth as it is before this pass
uniform sampler2D uSigns;     // the signs' atlas: a mask in the red channel
uniform vec3 uSunS;           // the star's direction in the port's frame
uniform float uSunEl;         // its sine of elevation over the city's horizon
uniform float uTime, uTrans;  // seconds; 1: the player has the translator
uniform vec3 uLit[5], uNeon[5], uWall[6];
uniform vec4 uOcc;            // the share of windows lit at deep night, by district
uniform vec3 uCity;           // the disc: the middle's x, y and its radius (m)
uniform vec2 uAtlas;          // the atlas's size (texels)
uniform vec4 uSlot;           // slot width, height, slots a row, 0
${WX_DECL}
/*Z_GLSL*/
${WX_FN}
${WX_SMEAR}
float hh(float a, float b, float c) {
  uint x = uint(int(a)) * 747796405u + uint(int(b) + 4096) * 2891336453u + uint(int(c) + 65536) * 277803737u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u; x = (x >> 22u) ^ x;
  return float(x & 0xffffffu) / 16777216.0;
}
void main() {
  float iz = gl_FragCoord.w;
  if (iz <= zDecode(texelFetch(uBaseZ, ivec2(gl_FragCoord.xy), 0))) discard;
  int face = int(vFace + 0.5), kind = int(vC.x + 0.5), style = int(vC.y + 0.5);
  float day = smoothstep(-0.06, 0.22, uSunEl), night = 1.0 - day;
  float sun = max(dot(vNs, uSunS), 0.0) * smoothstep(-0.02, 0.12, uSunEl);
  vec3 amb = mix(vec3(0.035, 0.045, 0.085), vec3(0.42, 0.48, 0.58), day);
  vec3 col = vec3(0.0);
  if (kind == 3) { // a tile's pavement: streets on the block grid (96 m, 18 m wide), lamps along them
    if (face != 4) discard;
    vec2 q = vLoc.xy - uCity.xy;
    if (length(q) > uCity.z) discard;
    vec2 m = abs(mod(vLoc.xy, 96.0) - 48.0);
    bool street = m.x < 9.0 || m.y < 9.0;
    vec3 base = street ? vec3(0.07, 0.07, 0.085) : vec3(0.15, 0.15, 0.16);
    col = base * (amb * 1.4 + vec3(sun * 0.8));
    col *= 1.0 - 0.38 * uWxB.x * (street ? 1.0 : 0.6);
    if (street && uWxB.x > 0.02) { bool alongY = m.x < m.y; col += wxSmear(alongY ? mod(vLoc.x, 96.0) - 48.0 : mod(vLoc.y, 96.0) - 48.0, alongY ? vLoc.y : vLoc.x, night, day, uWxB.x, 1.0 / iz); }
    if (street) {
      float lampLine = (m.x < 9.0) ? mod(vLoc.y, 24.0) : mod(vLoc.x, 24.0);
      float edge = (m.x < 9.0) ? 9.0 - m.x : 9.0 - m.y;
      float dash = (m.x < 1.0 && mod(vLoc.y, 8.0) < 4.0) || (m.y < 1.0 && mod(vLoc.x, 8.0) < 4.0) ? 1.0 : 0.0;
      col += vec3(0.5, 0.45, 0.3) * dash * 0.25 * (0.3 + day * 0.5);
      col += vec3(1.0, 0.72, 0.38) * night * (0.12 + 0.55 * smoothstep(4.0, 0.0, lampLine) * step(edge, 1.6)) * 0.9;
    }
  } else if (kind == 4) { // a park
    col = (face == 4 ? vec3(0.09, 0.27, 0.11) : vec3(0.05)) * (amb * 1.3 + vec3(sun * 0.8));
    if (face == 4) col += vec3(1.0, 0.8, 0.5) * night * step(0.94, hh(vB.w, floor(vUV.x / 12.0), floor(vUV.y / 12.0))) * 0.7;
  } else if (kind == 2) { // an aviation beacon: red, slow blink, seen by day too
    float b = smoothstep(0.35, 0.5, fract(uTime * 0.7 + vB.w));
    col = vec3(1.0, 0.1, 0.06) * (0.35 + 1.4 * b);
  } else if (kind == 1) { // a sign: a panel, and on its front face the words in the neon
    vec3 neon = uNeon[int(vC.y + 0.5) % 5];
    col = vec3(0.04, 0.045, 0.055) * (amb + sun);
    if (face == 2) {
      float slot = (uTrans > 0.5 && vC.w > 0.5 && vC.z >= 0.0) ? vC.z : vB.w;
      float wh = vB.x / vB.z; // (width over height: the text's pixels across over ten)
      float sx = mod(slot, uSlot.z) * uSlot.x, sy = floor(slot / uSlot.z) * uSlot.y;
      float tx = sx + uSlot.x * 0.5 + (vUV.x / vB.x - 0.5) * wh * uSlot.y, ty = sy + (1.0 - vUV.y / vB.z) * uSlot.y;
      float m = texture(uSigns, vec2(tx, ty) / uAtlas).r;
      col += neon * m * mix(0.6, 1.5, night) * (uTrans > 0.5 && vC.w > 0.5 ? vec3(0.7, 1.0, 0.8) : vec3(1.0));
      col += neon * 0.06 * night;
    }
  } else { // a building
    int wall = int(vC.z + 0.5) % 6;
    float fl = vC.w; bool trim = mod(fl, 2.0) > 0.5, corners = mod(floor(fl / 2.0), 2.0) > 0.5, stack = mod(floor(fl / 4.0), 2.0) > 0.5, crown = mod(floor(fl / 8.0), 2.0) > 0.5, shed = mod(floor(fl / 16.0), 2.0) > 0.5;
    vec3 wc = uWall[wall] * (0.85 + 0.3 * hh(vB.w, 5.0, 0.0));
    col = wc * (amb + vec3(sun * 0.85));
    if (face == 4) { // the roof
      col = wc * 0.7 * (amb + vec3(sun * 0.85));
      float e = min(min(vUV.x, vSz.x - vUV.x), min(vUV.y, vSz.y - vUV.y));
      if (trim && e < 0.9) col = uNeon[int(vB.w) % 5] * (0.35 + 1.0 * night);
      if (stack && length(vUV - vSz * 0.5) < vSz.x * 0.3) col = vec3(0.03);
    } else if (face == 5) { col = vec3(0.02); }
    else {
      float aa = smoothstep(1.0, 2.8, max(fwidth(vUV.x), fwidth(vUV.y)));
      float dusk = clamp((0.10 - uSunEl) / 0.22, 0.0, 1.0), duskLate = clamp((0.20 - uSunEl) / 0.22, 0.0, 1.0);
      float occ = (style >= 0 && style < 4 ? uOcc[style] : 0.3) * (0.55 + 0.9 * hh(vB.w, 99.0, 0.0));
      vec2 g = vec2(vUV.x / 3.0, vUV.y / 3.4); vec2 cell = floor(g), fr = fract(g);
      float hb = hh(vB.w, float(face), cell.x * 131.0 + cell.y), hl = hh(vB.w + 7.0, cell.x, cell.y);
      bool late = hl < 0.25;
      bool lit = hb < occ * (late ? duskLate : dusk);
      float pick = hh(vB.w, cell.y, cell.x);
      vec3 litC = uLit[int(pick * pick * 4.99)] * (0.8 + 0.5 * hl); // (the first colors the most: warm windows, a few cool ones)
      vec3 glassDay = mix(vec3(0.08, 0.13, 0.2), vec3(0.28, 0.4, 0.55), clamp(vUV.y / 120.0, 0.0, 1.0)) * (0.35 + 1.2 * day);
      vec3 pix = col;
      bool inWin = fr.x > 0.2 && fr.x < 0.8 && fr.y > 0.22 && fr.y < 0.78 && !shed && !stack;
      if (inWin) pix = lit ? litC * 0.85 : glassDay * (0.2 + 0.8 * day);
      if (shed && vUV.y > 5.0 && vUV.y < 6.5 && fract(vUV.x / 9.0) < 0.55) pix = hb < 0.5 * night ? vec3(1.0, 0.85, 0.6) : col * 0.6;
      if (vUV.y < 3.6 && !stack && !shed && style != 2) { // the street floor: shopfronts, warm at night
        bool open = hh(vB.w, floor(vUV.x / 6.0), float(face)) < 0.6;
        pix = (open && vUV.y > 0.4) ? (night > 0.5 ? litC * 0.9 : glassDay) : col * 0.8;
      }
      if (stack) { float band = step(0.5, fract(vUV.y / 14.0)); pix = mix(vec3(0.75, 0.12, 0.1), vec3(0.85), band) * (amb + sun) * (vUV.y > vSz.y * 0.35 ? 1.0 : 0.0) + (vUV.y > vSz.y * 0.35 ? vec3(0.0) : col); }
      vec3 litMean = (uLit[0] * 0.4476 + uLit[1] * 0.1857 + uLit[2] * 0.1424 + uLit[3] * 0.1197 + uLit[4] * 0.105); // (the mean of the pick's weights: pick^2 * 4.99 over 0..1)
      float fw = max(fwidth(vUV.x), fwidth(vUV.y));
      if (shed || stack) { // (a shed's strip and a stack's bands keep the old average)
        float dk = dusk * 0.8 + duskLate * 0.2;
        float pat = hh(vB.w, floor(vUV.x / 14.0) + float(face) * 31.0, floor(vUV.y / 10.0));
        vec3 avg = mix(col * 0.6, litMean * 0.8, clamp(dk * (occ * 0.8 + (pat - 0.5) * 0.6), 0.0, 0.7));
        col = mix(pix, avg, aa);
      } else {
        // THE WINDOW IMPOSTOR (the far and the mid distance, and the merged blocks): the windows are a coarser and coarser grid as the pixel grows (two levels blended, a mip's way), each cell
        // holding the lit share of the windows in it: the near windows' own share (occ x (0.75 dusk + 0.25 late dusk): the same rule as above, lights.js windowShare) with the sparkle a distant window has, the windows' palette (litMean), and the share of the wall the glass takes (WF). So the mean is what the near pattern's mean is, and nothing pops as you come in.
        float share = clamp(occ, 0.0, 1.0) * (0.75 * dusk + 0.25 * duskLate);
        float lod = log2(max(fw, 1.7) / 1.7), l0 = floor(lod), lf = lod - l0, mean = 0.0;
        for (int k = 0; k < 2; k++) {
          float L = l0 + float(k), sc = exp2(L);
          vec2 cg = floor(vec2(vUV.x / (3.0 * sc), vUV.y / (3.4 * sc)));
          // (sparkle: a cell is lit at full strength with the chance p and dark otherwise, p * strength = the share, so the mean is exact; coarser than ~40 m a pixel the sparkle gives way to its mean)
          float q = mix(0.4, 1.0, smoothstep(3.0, 6.0, L)), fv = min(1.0, share / max(q, 1e-3)), p = share / max(fv, 1e-3);
          float f = hh(vB.w + 3.0 * L, cg.x + float(face) * 57.0, cg.y) < p ? fv : 0.0;
          mean += f * (k == 0 ? 1.0 - lf : lf);
        }
        mean *= 1.0 - smoothstep(12000.0, 20000.0, 1.0 / iz); // (past 12 km the city's light is the lights' pass's, on the ground: cross-faded into it by 20 km)
        vec3 glass = glassDay * (0.2 + 0.8 * day);
        vec3 imp = col * (1.0 - 0.336) + 0.336 * (mean * litMean * 0.89 + (1.0 - mean) * glass);
        col = mix(pix, imp, aa);
      }
      float cu = min(vUV.x, vSz.x - vUV.x);
      if (corners && cu < 0.6) col = uNeon[int(vB.w + 1.0) % 5] * (0.3 + 1.2 * night);
      if (crown && vUV.y > vSz.y - 6.0 && vUV.y < vSz.y - 3.5) col = uNeon[int(vB.w + 2.0) % 5] * (0.4 + 1.6 * night);
    }
  }
  col = wxApply(col, 1.0 / iz, vLoc.z);
  oC = vec4(floor(clamp(col, 0.0, 1.0) * 255.0 + 0.5) / 255.0, 1.0);
  oZ = zEncode(iz);
  gl_FragDepth = iz / (1.0 + iz);
}
`;

function compile(gl, type, src, mode) {
  const s = gl.createShader(type);
  gl.shaderSource(s, withZ(src, mode));
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the city's shader: ${gl.getShaderInfoLog(s)}`);
  return s;
}
/** The unit box as triangles: 36 vertices of x, y, z, face. */
export function boxVerts() {
  const f = [[0, [[.5, -.5, 0], [.5, .5, 0], [.5, .5, 1], [.5, -.5, 1]]], [1, [[-.5, .5, 0], [-.5, -.5, 0], [-.5, -.5, 1], [-.5, .5, 1]]], [2, [[.5, .5, 0], [-.5, .5, 0], [-.5, .5, 1], [.5, .5, 1]]], [3, [[-.5, -.5, 0], [.5, -.5, 0], [.5, -.5, 1], [-.5, -.5, 1]]], [4, [[-.5, -.5, 1], [.5, -.5, 1], [.5, .5, 1], [-.5, .5, 1]]], [5, [[-.5, .5, 0], [.5, .5, 0], [.5, -.5, 0], [-.5, -.5, 0]]]];
  const out = [];
  for (const [id, q] of f) for (const k of [0, 1, 2, 0, 2, 3]) out.push(q[k][0], q[k][1], q[k][2], id);
  return new Float32Array(out);
}

export class GpuCity {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation;
    const p = (this.prog = gl.createProgram());
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, CITY_VS, dev.zMode));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, CITY_FS, dev.zMode));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`the city's shader: ${gl.getProgramInfoLog(p)}`);
    gl.useProgram(p);
    gl.uniform1i(gl.getUniformLocation(p, 'uBaseZ'), 4); gl.uniform1i(gl.getUniformLocation(p, 'uSigns'), 5);
    this.u = Object.fromEntries(['uView', 'uOrg', 'uF', 'uR', 'uN', 'uRm', 'uSunS', 'uSunEl', 'uTime', 'uTrans', 'uLit', 'uNeon', 'uWall', 'uOcc', 'uCity', 'uAtlas', 'uSlot'].map((n) => [n, gl.getUniformLocation(p, n)])); Object.assign(this.u, wxLocs(gl, p));
    this.vao = gl.createVertexArray(); this.box = gl.createBuffer(); this.inst = null; this.atlas = null; this.planKey = null;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.box);
    gl.bufferData(gl.ARRAY_BUFFER, boxVerts(), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 12);
    gl.bindVertexArray(null);
    /** What the last frame did: draws, triangles, instances, bytes sent (the city's records once, then none), tiles drawn and culled. */
    this.last = { draws: 0, tris: 0, instances: 0, bytes: 0, tiles: 0, culled: 0 };
  }
  get frame() { return frameOf(this.dev); }
  ok() { return !this.dev.lost && this.dev.generation === this.gen && !this.gl.isContextLost(); }
  /** A city's records and sign atlas on the card (once for each plan). */
  load(plan) {
    if (this.planKey === plan) return 0;
    const gl = this.gl;
    if (this.inst) gl.deleteBuffer(this.inst);
    if (this.atlas) gl.deleteTexture(this.atlas);
    this.inst = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst); gl.bufferData(gl.ARRAY_BUFFER, plan.inst, gl.STATIC_DRAW);
    const A = (plan.atlas ||= bakeSignAtlas(plan.signTexts));
    this.atlas = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, A.w, A.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, A.data);
    gl.generateMipmap(gl.TEXTURE_2D);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.planKey = plan; this.atlasSize = [A.w, A.h];
    return plan.inst.byteLength + A.data.byteLength;
  }
  /** Draw a city: plan (gen.js planCity), the hand (the port's axes in the camera's frame, the star, the palette: render-post.js cityHand), the culled list. True once drawn; false where the card is lost or failed (the frame as it was). */
  drawCity(R, plan, hand) {
    if (!this.ok()) return false;
    try { this.draw(R, plan, hand); gpuOk(); return true; } catch (e) { this.frame.recover(R); gpuFailed(e); console.warn('The city would not draw:', e); return false; }
  }
  draw(R, plan, hand) {
    const gl = this.gl, F = frameOf(this.dev), u = this.u, S = STRIDE * 4;
    const sent = this.load(plan), dl = drawList(plan, hand.cam, { W: R.w, H: R.h, focal: R.focal }, hand.lod);
    this.last = { draws: 0, tris: 0, instances: dl.instances, bytes: sent, tiles: dl.list.length, culled: dl.culled };
    F.size(R.w, R.h);
    const box = [0, 0, R.w - 1, R.h - 1];
    F.begin(box, null, R);
    gl.useProgram(this.prog);
    gl.uniform4f(u.uView, R.w, R.h, R.focal, NEAR);
    gl.uniform3fv(u.uOrg, hand.org); gl.uniform3fv(u.uF, hand.F); gl.uniform3fv(u.uR, hand.R); gl.uniform3fv(u.uN, hand.N);
    gl.uniform1f(u.uRm, hand.Rm); gl.uniform3fv(u.uSunS, hand.sunS); gl.uniform1f(u.uSunEl, hand.sunEl); gl.uniform1f(u.uTime, signClock(hand.time || 0)); gl.uniform1f(u.uTrans, hand.translate ? 1 : 0);
    gl.uniform3fv(u.uLit, hand.pal.lit.flat()); gl.uniform3fv(u.uNeon, hand.pal.neon.flat()); gl.uniform3fv(u.uWall, hand.pal.wall.flat());
    gl.uniform4fv(u.uOcc, OCCUPANCY); gl.uniform3f(u.uCity, plan.center[0], plan.center[1], plan.radius);
    gl.uniform2f(u.uAtlas, this.atlasSize[0], this.atlasSize[1]); gl.uniform4f(u.uSlot, SLOT_W, SLOT_H, PER_ROW, 0); wxBind(gl, u, hand);
    gl.activeTexture(gl.TEXTURE0 + 4); gl.bindTexture(gl.TEXTURE_2D, F.read().z);
    gl.activeTexture(gl.TEXTURE0 + 5); gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.GREATER); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    // (the instance attributes enabled and stepped once a frame (the vertex array keeps both); a tile's draw only points them at its run of records, and tiles whose runs follow one another
    // in the buffer are one draw: the same instances in the same order, a few hundred calls fewer a frame)
    for (let loc = 2; loc <= 4; loc++) { gl.enableVertexAttribArray(loc); gl.vertexAttribDivisor(loc, 1); }
    const L = dl.list;
    for (let q = 0; q < L.length;) {
      const off = L[q].off;
      let n = L[q].n;
      for (q++; q < L.length && L[q].off === off + n; q++) n += L[q].n;
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, S, off * S); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, S, off * S + 16); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, S, off * S + 32);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, n);
      this.last.draws++; this.last.tris += 12 * n;
    }
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    gl.activeTexture(gl.TEXTURE0 + 4); gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0 + 5); gl.bindTexture(gl.TEXTURE_2D, null);
    F.commit();
    if (gl.isContextLost()) throw new Error('the card was lost drawing the city');
    if (!F.end(R, box)) throw new Error('the card was lost drawing the city');
    const err = glError(this, gl, `${F.w}x${F.h}`);
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the city`);
  }
}

let current = null, brokeGen = -1;
/** The city's drawer on the card as it is now, or null (no card made, lost, or its shader would not build here). Never makes a card itself. */
export function gpuCity() {
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuCity(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The city\'s shader would not build here.', e); return null; }
  }
  return current;
}
