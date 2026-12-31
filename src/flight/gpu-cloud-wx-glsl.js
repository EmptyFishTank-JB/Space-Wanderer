// The weather and the ten genera on the card (weather.js says what and why; the numbers are its WX). Included in the sea's common part after the clouds' volume library (gpu-cloud3d-lib-glsl.js: c3n3, c3Erode,
// the old deck's helpers), so the nodes' shade of the water, the march (gpu-cloud-layers-glsl.js) and the old deck all read one source. Three tiers:
//   wxBroad  the slow fields of a column (terrain, humidity, instability, the system's intensity, lift and lee, the lifting level, each genus's cover): worked out once per ~3.5 km of a ray and kept;
//   wxFine   the covers that need the pixel's footprint (the map's cover with its detail, the cumulus cells, the congestus, the storm, the cumulonimbus cells);
// The ground under the weather (wxGround) is the world's own (wx-ground.js): a coarse map of the whole world and a tile with a few km's detail round the eye, texels in the light's tables' texture (uTab) under
// its own rows; CLV5 = the near tile's origin (i0, j0) and its lattice's cells round the world (0: none). CLV7.w is the weather's own clock. A march may set w.zt from wxGround at each sample.
//   wxDens   the density of all ten (and the congestus) at a point: (extinction 1/m, the share of it that is dark (rain-bearing), ice, rain).
// The slots: CLV3 = (layers 1 / 0, meters per height code of the map's alpha, the world's ice 0..1, thick air 0 / 1). The map's alpha (gpu-ocean.js packOceanAux) is the terrain's height.
import { FLASH_WRAP } from './card-time.js';
import { WX, tropopauseOf, KNOB_ORDER } from './weather.js';
import { WXG } from './wx-ground.js';
import { TAB } from './gpu-ocean.js';
import { WXN_SIDE } from './wx-noise.js';
/** ?wxhash=1: the noise's lattice hashed in the shader instead of fetched (the same lattice: for comparing the two's draw time on a card). ?wxhash=2: the lattice before round 2, hashed and not
 * repeating (main's billows exactly: the table equals it only on lattice points 0..127 of each axis, and is uncorrelated with it elsewhere, round 3 of docs/engine/d3d-shaders.md), for the owner's
 * comparison of the look (the builds are round 1's slow ones then). */
const WXN_MODE = typeof location !== 'undefined' ? (/[?&]wxhash=([12])\b/.exec(location.search || '') || [])[1] || '' : '';
const WXN_HASHED = !!WXN_MODE;

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
/** A genus's share from the world's knobs (weather.js weatherKnobsOf): 1 + its slot. */
export const knobGlsl = (g) => { const i = KNOB_ORDER.indexOf(g); return `(1.0 + uS[SH_CLW${i >> 2}].${'xyzw'[i & 3]})`; };
const seqC = (r) => `${f(r[0])}, ${f(r[1])}, ${f(r[2])}, ${f(r[3])}, ${f(r[4])}`;
/** Where the weather's ground sits in the tables' texture (uTab): rows under the light's tables, the coarse map at x 0, the near tile at x nearX. */
export const WXG_TEX = { y: TAB.H, nearX: WXG.GW + 32, rows: Math.max(WXG.GH, WXG.N) };
export const WX_LIB = `
// ───────── the weather and the ten genera (weather.js) ─────────
const float WX_CELL = ${f(WX.cb.cell)}, WX_CBP = ${f(WX.cb.p)}, WX_ANV = ${f(WX.cb.anvil)};
const float WX_TSt = ${f(WX.st.tau)}, WX_TSc = ${f(WX.sc.tau)}, WX_TCu = ${f(WX.cu.tau)}, WX_TCb = ${f(WX.cb.tau)}, WX_TAn = ${f(WX.cb.tauAnvil)}, WX_TAc = ${f(WX.ac.tau)}, WX_TAs = ${f(WX.as_.tau)}, WX_TNs = ${f(WX.ns_.tau)};
const float WX_TCi = ${f(WX.ci_.tau)}, WX_TCc = ${f(WX.cc.tau)}, WX_TCs = ${f(WX.cs_.tau)};
const float WX_TROE = ${f(WX.tropo.equator)}, WX_TROP = ${f(WX.tropo.pole)};
const float WX_TURNM = ${f(WX.turn.mid)}, WX_TURNH = ${f(WX.turn.high)};
const float WX_HALO = ${f(WX.halo.ang)}, WX_HALOW = ${f(WX.halo.width)};
const float WX_STD = ${f(WX.st.topDry)}, WX_STW = ${f(WX.st.topWet)}, WX_STF = ${f(WX.st.fogTop)};
const float WX_CGC = ${f(WX.cg.cell)}, WX_CGP = ${f(WX.cg.p)}, WX_CGB = ${f(WX.cg.base)}, WX_CGM = ${f(WX.cg.more)}, WX_TCg = ${f(WX.cg.tau)}, WX_CGK = ${f(WX.cg.clusterKm)};
const int WXG_Y = ${WXG_TEX.y}, WXG_NX = ${WXG_TEX.nearX}, WXG_GW = ${WXG.GW}, WXG_GH = ${WXG.GH}, WXG_N = ${WXG.N};
struct Wx {
  vec3 pc;                          // where it was worked out (the eye's frame)
  float zt, zc, sea, hum, ins, sys, lift, lee, lcl, heat, tropo, hz, shSt, stTop, fogF, dry;
  float cCi, cCc, cCs, cAc, cAs, cNs, cCb, cCu, cCg;
  float lowTop, midLo, midHi, hiLo, hiHi;
  vec2 wl, wm, wh;                  // the winds (east, north): low, mid, high
  vec3 ev, nv;                      // east and north in the map's frame
};
struct WxF { float mp, cu, st, cb, anv, cbid, cg, cgid; vec2 cxy; };

float wxSq(float x) { return x * x; }
float wxSeq(float a, float b, float c, float d, float keep, float s) { float up = smoothstep(a, b, s); return d > 1.0 ? up : up * (1.0 - (1.0 - keep) * smoothstep(c, d, s)); }
vec2 wxWind(float sl, float lev) {
  float a = abs(sl), w = smoothstep(0.35, 0.55, a), sg = sl < 0.0 ? -1.0 : 1.0;
  float u = 0.9 * w - 0.7 * (1.0 - w);
  u *= 1.0 - smoothstep(0.88, 0.98, a) * 1.6;
  float v = 0.22 * sin(a * 6.2832) * sg;
  float k = lev > 1.5 ? 1.9 : lev > 0.5 ? 1.3 : 1.0, tn = (lev > 1.5 ? WX_TURNH : lev > 0.5 ? WX_TURNM : 0.0) * sg;
  u *= k; v *= k;
  float c = cos(tn), s = sin(tn);
  return vec2(u * c - v * s, u * s + v * c);
}
// the map turned about its axis by a level's drift (the map's own drift OFF, the high winds faster)
float wxTurn(float k) { vec4 K4 = uS[SH_CLV4]; return k < 1.1 ? K4.x : k < 1.4 ? K4.y : k < 1.8 ? K4.z : K4.w; }
vec3 wxDrift(vec3 p, float k) { float a = wxTurn(k) * S_TAU, c = cos(a), s = sin(a); return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z); }
// a point's place for a noise that is lamH across and lamV deep: the sphere's radius in cells grows with the height (a vertical streak is lamV / lamH long)
vec3 wxP(vec3 tm, float h, float lamH, float lamV, float k) { return wxDrift(tm, k) * (uS[SH_EYE].y / lamH + h / lamV); }
// the longitude and latitude as cells (a fiber: along cells east, across cells north), the longitude cells whole in 256s so the date line has no seam
vec2 wxFib(vec3 tm, float k, float alongKm, float acrossKm) {
  float Rkm = uS[SH_EYE].y / 1000.0, X = fract(atan(tm.y, tm.x) / S_TAU + wxTurn(k)); // (in one turn: the drift's wrap is no jump)
  float N = 256.0 * max(1.0, floor(S_TAU * Rkm * 0.707 / (256.0 * alongKm) + 0.5));
  // (the sine of the latitude for the north coordinate: asin on a software card is quantized, and a quantized north is streaks along the east)
  return vec2(X * N, clamp(tm.z, -1.0, 1.0) * Rkm / acrossKm);
}
float wxMask(float n, float cov, float soft) { return smoothstep(0.0, 1.0, (n - (1.0 - cov) + 0.5 * soft) / soft); }
float wxTrop(float sl) { return mix(WX_TROE, WX_TROP, pow(smoothstep(0.0, 1.0, abs(sl)), 1.4)); }

// the world's coarse ground at texels f (m over the sea): bilinear between the coarse map's cell middles, round the date line
float wxCoarse(vec2 f) {
  float gu = fract(f.x / TEX_W) * float(WXG_GW) - 0.5, gv = clamp(f.y / (TEX_H - 1.0) * float(WXG_GH) - 0.5, 0.0, float(WXG_GH) - 1.001);
  int i0 = (int(floor(gu)) + WXG_GW) % WXG_GW, j0 = int(gv), i1 = (i0 + 1) % WXG_GW;
  float wu = fract(gu), wv = gv - float(j0);
  return mix(mix(texelFetch(uTab, ivec2(i0, WXG_Y + j0), 0).r, texelFetch(uTab, ivec2(i1, WXG_Y + j0), 0).r, wu), mix(texelFetch(uTab, ivec2(i0, WXG_Y + j0 + 1), 0).r, texelFetch(uTab, ivec2(i1, WXG_Y + j0 + 1), 0).r, wu), wv);
}
// the ground under the weather at texels f: (its height, the local floor), m over the sea: the near tile's where it reaches (its edge blended), else the coarse map's
vec2 wxGround(vec2 f) {
  vec4 K5 = uS[SH_CLV5];
  float zc = wxCoarse(f);
  if (K5.z < 1.0) return vec2(zc);
  float d = S_TAU / K5.z, x = mod(fract(f.x / TEX_W) * K5.z - K5.x, K5.z), y = (f.y / (TEX_H - 1.0) - 0.5) * PI / d - K5.y, top = float(WXG_N) - 1.0;
  if (x <= 0.0 || y <= 0.0 || x >= top || y >= top) return vec2(zc);
  int i = min(int(x), WXG_N - 2), j = min(int(y), WXG_N - 2);
  float wu = x - float(i), wv = y - float(j), k = clamp(min(min(x, y), min(top - x, top - y)) / 8.0, 0.0, 1.0);
  vec2 a = texelFetch(uTab, ivec2(WXG_NX + i, WXG_Y + j), 0).rg, b = texelFetch(uTab, ivec2(WXG_NX + i + 1, WXG_Y + j), 0).rg;
  vec2 c = texelFetch(uTab, ivec2(WXG_NX + i, WXG_Y + j + 1), 0).rg, e = texelFetch(uTab, ivec2(WXG_NX + i + 1, WXG_Y + j + 1), 0).rg;
  return mix(vec2(zc), mix(mix(a, b, wu), mix(c, e, wu), wv), k);
}
// the terrain at texels f for the orography: the coarse height (m over the sea), its slope (m per m, east and north) and the sea's share
void wxTerrain(vec2 f, out float zt, out vec2 gr, out float sea) {
  float fu = f.x - TEX_W * floor(f.x / TEX_W), fv = clamp(f.y, 0.0, TEX_H - 1.001);
  int i0 = min(int(fu), TEX_WI - 1), j0 = int(fv), i1 = i0 + 1 < TEX_WI ? i0 + 1 : 0;
  float wu = fu - float(i0), wv = fv - float(j0), Rm = uS[SH_EYE].y;
  float cu = TEX_W / float(WXG_GW), cv = (TEX_H - 1.0) / float(WXG_GH);
  zt = wxCoarse(f);
  float dx = S_TAU * Rm * cosLat(j0) / float(WXG_GW), dy = PI * Rm / float(WXG_GH);
  gr = vec2((wxCoarse(f + vec2(0.5 * cu, 0.0)) - wxCoarse(f - vec2(0.5 * cu, 0.0))) / dx, (wxCoarse(f + vec2(0.0, 0.5 * cv)) - wxCoarse(f - vec2(0.0, 0.5 * cv))) / dy);
  sea = mix(mix(texelFetch(uAux, ivec2(i0, j0), 0).b, texelFetch(uAux, ivec2(i1, j0), 0).b, wu), mix(texelFetch(uAux, ivec2(i0, j0 + 1), 0).b, texelFetch(uAux, ivec2(i1, j0 + 1), 0).b, wu), wv);
}
float wxSeaAt(vec2 f) {
  float fu = f.x - TEX_W * floor(f.x / TEX_W), fv = clamp(f.y, 0.0, TEX_H - 1.001);
  return texelFetch(uAux, ivec2(min(int(fu), TEX_WI - 1), int(fv)), 0).b;
}

// the slow fields of a column (tm: its up in the map's frame, f: its texels, lamG: the sun's height there)
Wx wxBroad(vec3 tm, vec2 f, float lamG, vec3 pc) {
  Wx w;
  vec4 K3 = uS[SH_CLV3];
  float sl = tm.z, al = abs(sl), Rm = uS[SH_EYE].y;
  w.pc = pc;
  float zt, sea; vec2 gr;
  wxTerrain(f, zt, gr, sea);
  float zg = wxGround(f).x;
  float rh = max(length(tm.xy), 0.05);
  w.ev = vec3(-tm.y, tm.x, 0.0) / rh; w.nv = cross(tm, w.ev);
  for (int k = 0; k < 3; k++) { vec2 wk = wxWind(sl, float(k)); if (k == 0) w.wl = wk; else if (k == 1) w.wm = wk; else w.wh = wk; } // (the three levels' winds: one call, Direct3D builds each call as a copy)
  float cl = max(sqrt(max(1.0 - sl * sl, 0.0)), 0.2);
  float zUp = wxCoarse(f - vec2(w.wl.x / cl, w.wl.y) * 1.3);
  // sea share over a wider ring (the marine air)
  float ring = 0.0; // (the four texels' shares in their old order, one call: f - (2.5, 0) is f + (-2.5, 0) to the bit)
  for (int k = 0; k < 4; k++) { float sk = wxSeaAt(f + (k == 0 ? vec2(2.5, 0.0) : k == 1 ? vec2(-2.5, 0.0) : k == 2 ? vec2(0.0, 2.5) : vec2(0.0, -2.5))); ring = k == 0 ? sk : ring + sk; }
  float seaW = 0.4 * sea + 0.15 * ring;
  // (the mask is a 0 or 1 byte, so it reads as 0 or 1/255: terrain version 4 takes it as the share it is, versions 1 to 3 as the clouds have always had it: weather.js seaShareScale)
  if (uS[SH_CLW4].x > 1.5) { sea = min(sea * uS[SH_CLW4].x, 1.0); seaW = min(seaW * uS[SH_CLW4].x, 1.0); }
  vec3 fc = texelFetch(uFace, ivec2(min(int(f.x - TEX_W * floor(f.x / TEX_W)), TEX_WI - 1), int(clamp(f.y, 0.0, TEX_H - 1.001))), 0).rgb;
  float dry = clamp((fc.r - fc.g) * 4.0 + (fc.r - fc.b) * 0.9 - 0.12, 0.0, 1.0) * (1.0 - sea);
  float iceG = smoothstep(0.78, 0.9, min(min(fc.r, fc.g), fc.b)) * (1.0 - sea);
  float mpB = (FLAGS & CLOUDS) != 0 ? cloudBase(f.x + OFF, f.y) : 0.0;
  float thick = K3.w, ice = K3.z;
  float tw = uS[SH_CLV7].w;
  vec3 ps = wxDrift(tm * Rm, 1.25);
  // (the system's five slow noises in one loop with one call of c3n3, each at its own scale and offset as before; the cold front's ridge's is the last)
  float nA = 0.0, nB = 0.0, nH = 0.0, nI = 0.0, nR = 0.0;
  for (int k = 0; k < 5; k++) {
    vec3 pk = k == 0 ? vec3(ps.xy / 1.9e6, ps.z / 1.9e6 + tw) : k == 1 ? vec3(ps.xy / 0.75e6 + 5.1, ps.z / 0.75e6 + tw * 2.0) : k == 2 ? vec3(ps.xy / 1.2e6 + 9.3, ps.z / 1.2e6 + 4.0 + tw * 0.7)
      : k == 3 ? vec3(ps.xy / 0.4e6 + 2.7, ps.z / 0.4e6 + 8.1 + tw * 1.4) : vec3(ps.xy / 0.55e6 + 21.0, ps.z / 0.55e6 + tw * 1.6);
    float nk = c3n3(pk);
    if (k == 0) nA = nk; else if (k == 1) nB = nk; else if (k == 2) nH = nk; else if (k == 3) nI = nk; else nR = nk;
  }
  float n1 = 0.62 * nA + 0.38 * nB;
  float itcz = exp(-sl * sl / 0.045), trk = exp(-wxSq((al - 0.75) / 0.2)), sub = exp(-wxSq((al - 0.45) / 0.14));
  float lift = clamp(dot(gr, w.wl) * 70.0, -1.0, 1.0), lee = clamp((zUp - zt) / 1800.0, 0.0, 1.0) * (1.0 - sea);
  float hum = 0.32 + 0.3 * itcz + 0.25 * trk - 0.28 * sub + 0.32 * seaW + 0.55 * (mpB - 0.3) - 0.42 * dry + 0.45 * (nH - 0.5) + 0.28 * max(lift, 0.0) - 0.4 * lee;
  // (the world's own: weather.js knobHumidity)
  hum += uS[SH_CLW2].z + uS[SH_CLW3].x * (1.0 - smoothstep(0.2, 0.55, al)) + uS[SH_CLW3].y * smoothstep(0.6, 0.9, al);
  hum = clamp(hum, 0.02, 1.0);
  float heat = clamp((lamG - 0.04) * 1.8, 0.0, 1.0);
  float ins = clamp(0.1 + 0.55 * heat * (1.0 - 0.55 * seaW) * (1.0 - 0.25 * dry) + 0.3 * itcz * hum + 0.3 * max(lift, 0.0) + 0.25 * (nI - 0.5) - 0.25 * iceG - 0.2 * ice, 0.0, 1.0) * (0.35 + 0.65 * sqrt(hum));
  float sR = n1 + 0.38 * (mpB - 0.3) + 0.2 * trk - 0.16 * sub + 0.1 * itcz * hum - 0.1 * dry;
  float sys = smoothstep(0.36, 0.76, sR);
  if (thick > 0.5) { sys = 1.0; hum = 1.0; ins = 0.05; }
  w.zt = zg; w.zc = zt; w.sea = sea; w.hum = hum; w.ins = ins; w.sys = sys; w.lift = lift; w.lee = lee; w.heat = heat; w.dry = dry;
  // (weather.js cuBaseOf: the lifting level, never under the fair-weather floor (lower on a truly humid coast), higher over a plateau)
  float lclB = clamp(${f(WX.lcl.wet)} + ${f(WX.lcl.dryAdd)} * pow(1.0 - hum, 1.3) + ${f(WX.lcl.heat)} * heat * (1.0 - hum * 0.5) - 420.0 * max(lift, 0.0), ${f(WX.lcl.min)}, ${f(WX.lcl.max)});
  float floorB = mix(${f(WX.lcl.floor)}, ${f(WX.lcl.coast)}, smoothstep(0.75, 0.9, hum) * smoothstep(0.08, 0.3, seaW));
  w.lcl = min(${f(WX.lcl.max)}, max(floorB, lclB + min(${f(WX.lcl.plateauMax)}, ${f(WX.lcl.plateau)} * max(0.0, zg - ${f(WX.lcl.plateauFrom)}))));
  w.lcl *= 1.0 + uS[SH_CLW2].w;
  w.fogF = smoothstep(0.55, 0.9, hum) * (1.0 - heat) * (1.0 - ins);
  w.stTop = max(0.0, zt) + mix(mix(WX_STD, WX_STW, clamp(hum, 0.0, 1.0)), WX_STF, w.fogF);
  w.shSt = pow(1.0 - ins, 1.3) * (1.0 - 0.7 * smoothstep(0.7, 0.92, sys));
  w.tropo = wxTrop(sl); w.hz = w.tropo / 10500.0;
  float ns = wxSeq(${seqC(WX.ns)}, sys) * smoothstep(0.3, 0.6, hum) + 0.7 * max(lift, 0.0) * smoothstep(0.55, 0.8, hum);
  w.cCi = clamp(wxSeq(${seqC(WX.ci)}, sys) * (1.0 + 0.8 * ice) + 0.12 * ins * hum, 0.0, 1.0);
  w.cCs = wxSeq(${seqC(WX.cs)}, sys) * 0.95;
  w.cAs = clamp(wxSeq(${seqC(WX.as)}, sys), 0.0, 1.0);
  w.cNs = clamp(ns, 0.0, 1.0);
  w.cAc = clamp((smoothstep(0.1, 0.35, sys) * (1.0 - smoothstep(0.5, 0.75, sys)) * 0.9 + 0.8 * lee) * smoothstep(0.2, 0.55, hum), 0.0, 1.0);
  w.cCc = clamp(smoothstep(0.2, 0.5, sys) * (1.0 - smoothstep(0.55, 0.8, sys)) * 0.5 * (0.5 + ice), 0.0, 1.0);
  w.cCu = clamp(ins * (1.0 - w.cNs) * smoothstep(0.15, 0.5, hum), 0.0, 1.0);
  w.cCg = thick > 0.5 ? 0.0 : WX_CGP * smoothstep(0.38, 0.62, ins) * smoothstep(0.35, 0.65, hum) * (1.0 - w.cNs);
  // the cold front's line: a ridge of a second noise inside the system, and the wet tropics' afternoon towers
  float rd = 1.0 - abs(2.0 * nR - 1.0);
  w.cCb = clamp(max(smoothstep(0.82, 0.95, rd) * smoothstep(0.45, 0.7, sys) * (1.0 - smoothstep(0.95, 1.0, sys)) * (0.35 + 0.65 * ins), itcz * hum * ins * 0.9) * smoothstep(0.25, 0.5, ins + 0.3 * hum), 0.0, 1.0);
  if (thick > 0.5) w.cCb = 0.0;
  // (the world's share of each genus: weather.js knobMix; stratus and stratocumulus come from the map's cover, so theirs is taken where they are drawn)
  w.cCi = clamp(w.cCi * ${knobGlsl('cirrus')}, 0.0, 1.0);
  w.cCs = clamp(w.cCs * ${knobGlsl('cirrostratus')}, 0.0, 1.0);
  w.cCc = clamp(w.cCc * ${knobGlsl('cirrocumulus')}, 0.0, 1.0);
  w.cAs = clamp(w.cAs * ${knobGlsl('altostratus')}, 0.0, 1.0);
  w.cAc = clamp(w.cAc * ${knobGlsl('altocumulus')}, 0.0, 1.0);
  w.cNs = clamp(w.cNs * ${knobGlsl('nimbostratus')}, 0.0, 1.0);
  w.cCu = clamp(w.cCu * ${knobGlsl('cumulus')}, 0.0, 1.0);
  w.cCg = clamp(w.cCg * ${knobGlsl('cumulus')}, 0.0, 1.0);
  w.cCb = clamp(w.cCb * ${knobGlsl('cumulonimbus')} * (uS[SH_CLW3].w > 0.5 ? smoothstep(0.6, 0.85, al) : 1.0), 0.0, 1.0);
  float hz = w.hz;
  // (the low window: only where some low genus can be: the map's cover, the cumulus's cells, a front's nimbostratus or cumulonimbus, the storm)
  bool lowAny = mpB > 0.003 || w.cCu > 0.02 || w.cCg > 0.02 || w.cCb > 0.02 || w.cNs > 0.02 || (FLAGS & STORM) != 0;
  w.lowTop = !lowAny ? -1e9 : max(max(mpB > 0.003 ? max(800.0, w.lcl * 0.75 + 1400.0) : 0.0, w.cCu > 0.02 ? w.lcl + 3200.0 : 0.0),
    max(max(w.cCg > 0.02 ? w.lcl + WX_CGB + WX_CGM * 1.25 + 200.0 : 0.0, w.cCb > 0.02 ? w.tropo - zg : 0.0), w.cNs > 0.02 ? ${f(WX.ns_.th)} : 0.0));
  if (mpB <= 0.003 || w.shSt <= 0.01) w.stTop = -1e9;
  w.midLo = (w.cAc > 0.02 || w.cAs > 0.02) ? ${f(WX.as_.base - 400)} * hz : 1e9;
  w.midHi = (w.cAc > 0.02 || w.cAs > 0.02) ? (${f(WX.as_.base + WX.as_.th + 300)}) * hz : -1.0;
  w.hiLo = (w.cCi > 0.02 || w.cCs > 0.02 || w.cCc > 0.02) ? ${f(WX.cc.base - 400)} * hz : 1e9;
  w.hiHi = (w.cCi > 0.02 || w.cCs > 0.02 || w.cCc > 0.02) ? ${f(WX.ci_.base + WX.ci_.th + 400)} * hz : -1.0;
  return w;
}

// one cell of a cumulus lattice (wxFine's, wxAnvil's, wx-here.js cbCells' twin): its cover at (gx, gy) cells where it beats best, and its id (no loop in here: the loops that walk the cells are flat)
void cbCellStep(float gx, float gy, int i, int j, int s, float pr, float bil, float soft, inout float best, inout float id) {
  if (hash3(i, j, s) > pr) return;
  float cx = float(i) + 0.15 + 0.7 * hash3(i, j, s + 2), cy = float(j) + 0.15 + 0.7 * hash3(i, j, s + 4), R = 0.2 + 0.25 * hash3(i, j, s + 6);
  float ex = gx - cx, ey = gy - cy, d = sqrt(ex * ex + ey * ey) / R, v = (1.0 - d + 0.35 * bil) / soft;
  if (v > 0.0) { float c = v >= 1.0 ? 1.0 : v * v * (3.0 - 2.0 * v); if (c > best) { best = c; id = hash3(i, j, s + 8); } }
}
// the covers of a column that wait on the pixel's footprint: the map's, the cumulus's, the storm's (the old deck's), the cumulonimbus cells (and the anvil's spread downwind, worked out where it is read)
// (mpKnown: the map's cover where a neighbor within a kilometer or two has it already: a light tap reuses it instead of walking the map's octaves; negative: work it out)
WxF wxFine(vec3 tm, vec2 f, float foot, int oct, in Wx w, float mpKnown) {
  WxF q;
  q.mp = 0.0; q.cu = 0.0; q.st = 0.0; q.cb = 0.0; q.anv = 0.0; q.cbid = 0.0; q.cg = 0.0; q.cgid = 0.0;
  int j = f.y < 0.0 ? 0 : f.y > TEX_H - 1.0 ? TEX_HI - 1 : int(f.y);
  q.cxy = vec2(mod(f.x + OFF, TEX_W) * KMT * cosLat(j), f.y * KMT); // (the drifted texel kept in one turn: cells keep their places as OFF wraps)
  if (mpKnown >= 0.0) q.mp = mpKnown;
  else if ((FLAGS & CLOUDS) != 0) q.mp = cloudCover(f.x + OFF, f.y, foot, oct);
  if ((FLAGS & CUMULUS) != 0) q.cu = cumulusAt(q.cxy.x, q.cxy.y, foot / 1000.0);
  // the weather's own fair-weather cumulus (a world with no cumulus look has none of the old field): cells where the air is unstable and humid, their share by the column's cover, the mean beyond the footprint's resolve
  if ((FLAGS & STORM) != 0) q.st = stormCover(tm);
  // the cells of three kinds in one flat loop over their cells (cbCellStep: Direct3D's compiler builds each call as a copy; docs/engine/d3d-shaders.md), each with its arguments and its own billow as before:
  //   k 0, the weather's own fair-weather cumulus: cells where the air is unstable and humid, their share by the column's cover, the mean beyond the footprint's resolve
  //   k 1, the congestus: big cumulus on a coarse grid of cells, in the same clusters;  k 2, the cumulonimbus
  float fkU = foot / 1000.0 / CU_KM, fkG = foot / 1000.0 / WX_CGC, meanU = 0.1 * w.cCu;
  float clus = w.cCu > 0.02 || w.cCg > 0.02 ? detailN(q.cxy.x / WX_CGK + 2.3, q.cxy.y / WX_CGK + 9.1) : 0.0; // (in clusters and gaps)
  if (w.cCu > 0.02 && !(fkU < 0.4)) q.cu = max(q.cu, meanU);
  // (the 27 cells in one flat loop, the three kinds' nine each in turn, di fastest: a kind's own numbers are set at its first cell, its result kept at its last, as the old calls returned it)
  bool on = false;
  float best = 0.0, id = 0.0, gx = 0.0, gy = 0.0, pr = 0.0, bil = 0.0, soft = 1.0;
  int ci = 0, cj = 0, cs = 0;
  for (int n = 0; n < 27; n++) {
    int k = n / 9, m = n - 9 * k;
    if (m == 0) {
      on = k == 0 ? w.cCu > 0.02 && fkU < 0.4 : k == 1 ? w.cCg > 0.02 && fkG < 0.6 : w.cCb > 0.02;
      best = 0.0; id = 0.0;
      if (on) {
        float kd = k == 0 ? 0.45 : k == 1 ? 1.3 : 0.9, cell = k == 0 ? CU_KM : k == 1 ? WX_CGC : CU_KM * WX_CELL;
        bil = detailN(q.cxy.x / kd + (k == 0 ? 13.1 : k == 1 ? 8.3 : 3.3), q.cxy.y / kd + (k == 0 ? 7.7 : k == 1 ? 4.7 : 1.7)) - 0.5;
        pr = k == 0 ? 0.6 * w.cCu * (0.4 + 1.2 * clus) : k == 1 ? w.cCg * smoothstep(0.3, 0.75, clus) * 2.0 : WX_CBP * w.cCb;
        soft = k == 0 ? 0.5 + fkU * 0.8 : k == 1 ? 0.8 + fkG : 1.15;
        cs = k == 0 ? 601 : k == 1 ? 933 : 811;
        gx = q.cxy.x / cell; gy = q.cxy.y / cell; ci = int(floor(gx)); cj = int(floor(gy));
      }
    }
    if (!on) continue;
    cbCellStep(gx, gy, ci + m % 3 - 1, cj + m / 3 - 1, cs, pr, bil, soft, best, id);
    if (m == 8) {
      if (k == 0) {
        float own = best * 0.92; // (a soft hill of cover: the cell is a dome, its rim low)
        if (fkU > 0.12) own += (meanU - own) * ((fkU - 0.12) / 0.28);
        q.cu = max(q.cu, own);
      } else if (k == 1) { q.cg = best; q.cgid = id; }
      else { q.cb = best; q.cbid = id; }
    }
  }
  return q;
}
// the anvil's cover at a column: the cells upwind spread downwind (the high wind), thinning with the distance
float wxAnvil(in WxF q, in Wx w) {
  float a = q.cb;
  // (three steps upwind, then the overhang half a step downwind, nine cells each: one flat loop of 36, in that order; each step's most times its weight, the most of all kept as before)
  float best = 0.0, id = 0.0, gx = 0.0, gy = 0.0;
  int ci = 0, cj = 0;
  for (int n = 0; n < 36; n++) {
    int m = n / 9 + 1, c = n - 9 * (m - 1);
    if (c == 0) {
      float d = float(m) * 5.5 / (CU_KM * WX_CELL);
      gx = m < 4 ? q.cxy.x / (CU_KM * WX_CELL) - w.wh.x * d : q.cxy.x / (CU_KM * WX_CELL) + w.wh.x * 0.5 * 5.5 / (CU_KM * WX_CELL);
      gy = m < 4 ? q.cxy.y / (CU_KM * WX_CELL) - w.wh.y * d : q.cxy.y / (CU_KM * WX_CELL) + w.wh.y * 0.5 * 5.5 / (CU_KM * WX_CELL);
      ci = int(floor(gx)); cj = int(floor(gy)); best = 0.0;
    }
    cbCellStep(gx, gy, ci + c % 3 - 1, cj + c / 3 - 1, 811, WX_CBP * w.cCb, 0.0, 1.15, best, id);
    if (c == 8) a = max(a, best * (m < 4 ? 1.0 - 0.24 * float(m) : 0.55));
  }
  return a;
}

// which levels hold cloud at height h over this column: bit 0 low, 1 mid, 2 high
int wxLevels(in Wx w, float h) {
  float g = h - w.zt;
  int b = 0;
  if (g > -800.0 && (g < w.lowTop || h < w.stTop)) b |= 1;
  if (h > w.midLo && h < w.midHi) b |= 2;
  if (h > w.hiLo && h < w.hiHi) b |= 4;
  return b;
}
// the nearest edge of a level's window above or below h (m): how far the ray may skip when none holds it
float wxGap(in Wx w, float h) {
  float g = h - w.zt, d = 1e9, lt = max(w.lowTop, w.stTop - w.zt);
  d = min(d, g < -800.0 ? -800.0 - g : g > lt ? g - lt : 0.0);
  if (w.midHi > 0.0) d = min(d, h < w.midLo ? w.midLo - h : h > w.midHi ? h - w.midHi : 0.0);
  if (w.hiHi > 0.0) d = min(d, h < w.hiLo ? w.hiLo - h : h > w.hiHi ? h - w.hiHi : 0.0);
  return d;
}

// the genera's own noise (a hash on the lattice: the library's table noise correlated its slices into rays on thin high layers), cells and billows
float wxH(ivec3 c) { uint h = uint(c.x) * 374761393u + uint(c.y) * 668265263u + uint(c.z) * 2147483647u; h = (h ^ (h >> 13u)) * 1274126177u; return float((h ^ (h >> 16u)) & 65535u) * 1.52587890625e-5; }
// the value noise: the lattice (wxH's values, 128 cells a side, repeating: wx-noise.js) read in one filtered fetch, the smoothstep carried in the coordinate (wrapped to the table first, so the
// coordinate stays small and exact however far out p is). textureLod: no derivatives (inside branches and loops). docs/engine/d3d-shaders.md: FXC built 39 inlined hashed copies of this for minutes.
uniform highp sampler3D uWxN;
${WXN_HASHED ? `float wxN(vec3 p) { // (?wxhash=1: the same lattice hashed at its 8 corners, not fetched: a comparison of the two's cost, not a picture)
  vec3 i = floor(p), t = p - i; t = t * t * (3.0 - 2.0 * t);
  ${WXN_MODE === '2' ? 'ivec3 c = ivec3(i), c1 = c + 1; // (?wxhash=2: not wrapped, the old lattice)' : `ivec3 c = ivec3(mod(i, ${f(WXN_SIDE)})), c1 = (c + 1) & ${WXN_SIDE - 1};`}
  float a = mix(mix(wxH(c), wxH(ivec3(c1.x, c.y, c.z)), t.x), mix(wxH(ivec3(c.x, c1.y, c.z)), wxH(ivec3(c1.x, c1.y, c.z)), t.x), t.y);
  float b = mix(mix(wxH(ivec3(c.x, c.y, c1.z)), wxH(ivec3(c1.x, c.y, c1.z)), t.x), mix(wxH(ivec3(c.x, c1.y, c1.z)), wxH(c1), t.x), t.y);
  return mix(a, b, t.z);
}` : `float wxN(vec3 p) {
  vec3 i = floor(p), t = p - i;
  return textureLod(uWxN, (mod(i, ${f(WXN_SIDE)}) + t * t * (3.0 - 2.0 * t) + 0.5) * ${f(1 / WXN_SIDE)}, 0.0).r;
}`}
// a billow: rounded lobes (1 at a lattice point) with creases between them (0)
float wxBil(vec3 p) { return abs(2.0 * wxN(p) - 1.0); }
// the nearest and second nearest feature points of a jittered lattice (each in the middle 0.7 of its cell, so the nearest is one of the 2 x 2 x 2 cells round p): (F1, F2, the nearest's id, its other hash)
vec4 wxWor(vec3 p, int s) {
  ivec3 b = ivec3(floor(p - 0.5));
  float d1 = 9.0, d2 = 9.0, id = 0.0, id2 = 0.0;
  for (int n = 0; n < 8; n++) { // (the 2 x 2 x 2 cells in one loop, x fastest as the three nested loops had them: FXC builds three nested loops round this many times slower)
    ivec3 g = b + ivec3(n & 1, (n >> 1) & 1, n >> 2);
    vec3 fp = vec3(g) + 0.15 + 0.7 * vec3(wxH(g + ivec3(s, 0, 0)), wxH(g + ivec3(0, s + 1, 0)), wxH(g + ivec3(0, 0, s + 2))), r = fp - p;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = wxH(g + ivec3(s + 5, s + 3, s + 1)); id2 = wxH(g + ivec3(s + 9, s + 7, s + 5)); } else if (d < d2) d2 = d;
  }
  return vec4(sqrt(d1), sqrt(d2), id, id2);
}

// the mean share of full fog along a run whose ends stand at u0, u1 (fall depths under the top, +0.5): weather.js poolRun
float wxPoolG(float u) { return u <= 0.0 ? 0.0 : u < 1.0 ? 0.5 * u * u : u - 0.5; }
float wxPoolRun(float u0, float u1) { return abs(u1 - u0) < 0.02 ? clamp(0.5 * (u0 + u1), 0.0, 1.0) : (wxPoolG(u1) - wxPoolG(u0)) / (u1 - u0); }

// the profile of a layer by x (0..1 up it): up in over a, off over b..1
float wxProf(float x, float a, float b) { return x <= 0.0 || x >= 1.0 ? 0.0 : smoothstep(0.0, a, x) * (1.0 - smoothstep(b, 1.0, x)); }

// the density of all ten genera at a point: (extinction 1/m, its dark share, its ice, its rain). pm: the point in the map's frame (m from the center), tm its up, h its height over the sea.
// Each genus has its own shape: cells (a 3D Worley on the sphere's shell: stratocumulus, altocumulus, cirrocumulus), billows (abs of a noise: rounded lobes with creases between, three scales: cumulus,
// cumulonimbus), ridged and warped stretched noise (cirrus fibers and hooks), smooth thick-and-thin sheets (altostratus, cirrostratus); a height profile with a flat base and a rounded top.
vec4 wxDens(vec3 pm, vec3 tm, float h, in Wx w, in WxF q, int oct) {
  float rho = 0.0, dark = 0.0, ice = 0.0, rain = 0.0;
  float g = h - w.zt, hz = w.hz, clvw = uS[SH_CLV].w, Rm = uS[SH_EYE].y;
  vec2 cxy = q.cxy;
  // ── low ──
  if (g > -800.0 && (g < w.lowTop || h < w.stTop)) {
    float mp = q.mp;
    // stratus: a gray low uniform deck with a flat top over the sea level: hills poke through it, valleys under it fill; a fog's reaches the ground
    if (mp > 0.01 && w.shSt > 0.01 && h < w.stTop) {
      // (inland, unless it is a fog, the deck keeps off the ground: its base at least WX.st.clear over it; over the sea and in a fog it lies as low as it is deep)
      float th = ${f(WX.st.th)} + ${f(WX.st.thVar)} * pow(mp, 0.6), zb = max(w.stTop - th, w.zt + ${f(WX.st.clear)} * (1.0 - max(w.fogF, w.sea))), x = (h - zb) / max(w.stTop - zb, 1.0);
      x = mix(x, max(x, 0.4), w.fogF);
      if (w.stTop - zb > 60.0 && x > 0.0 && x < 1.0) {
        float cov = clamp(mp * w.shSt * 1.35 * ${knobGlsl('stratus')}, 0.0, 1.0);
        float n = 0.7 * wxN(wxP(tm, h, 3000.0, 450.0, 1.0)) + 0.3 * wxN(wxP(tm, h, 700.0, 220.0, 1.0) + 3.7);
        rho += cov > 0.01 ? WX_TSt / (0.62 * th) * wxProf(x, 0.3, 0.9) * wxMask(n, cov, 0.55) : 0.0;
      }
    }
    // stratocumulus: cells (closed where the cover is high, open with blue gaps where it is low): each cell a flat-based lump with its own height, a lumpy top
    if (mp > 0.01 && w.shSt < 0.99) {
      float gb = max(${f(WX.sc.base)}, w.lcl * 0.75 + 250.0), th = ${f(WX.sc.th)} + ${f(WX.sc.thVar)} * pow(mp, 0.7), x = (g - gb) / th;
      if (x > 0.0 && x < 1.0) {
        float cov = clamp((mp * (1.0 - w.shSt) * 1.3 + 0.1 * w.ins) * ${knobGlsl('stratocumulus')}, 0.0, 1.0);
        vec3 pc = wxP(tm, h, 3600.0, 2600.0, 1.0);
        vec3 pw = pc + 0.5 * vec3(wxN(pc * 0.4 + 1.7) - 0.5, wxN(pc * 0.4 + 8.3) - 0.5, 0.0);
        vec4 wo = wxWor(pw, 51);
        float edge = wo.y - wo.x;
        float open = mix(0.62, -0.18, cov);
        float mk = smoothstep(open, open + 0.2, edge + 0.3 * (wxN(pc * 2.1) - 0.5));
        float ht = clamp(0.5 + 0.9 * (0.5 - wo.x) + 0.35 * (wo.z - 0.5), 0.25, 1.0);
        vec3 pb = wxP(tm, h, 700.0, 500.0, 1.0);
        float bil = 0.6 * wxBil(pb) + 0.4 * wxBil(pb * 2.7 + 3.1);
        float xr = x / ht;
        float prof = smoothstep(0.0, 0.06, x) * (1.0 - smoothstep(0.55, 1.0, xr + 0.5 * (0.5 - bil) * xr));
        rho += WX_TSc / (0.5 * th) * prof * mk * smoothstep(0.12, 0.5, bil + 0.55 * mk - 0.18);
      }
    }
    // cumulus: separate cells, flat bases at the lifting level, rounded cauliflower tops (billows at three scales), a cell's height by its own size
    if (q.cu > 0.01) {
      float nh = c3n3(pm / 2400.0), th = (${f(300)} + ${f(1500)} * uS[SH_CLV].z * pow(q.cu, 0.6) * (0.7 + 0.6 * nh)) * (0.35 + 0.9 * w.ins) * min(uS[SH_CLV].y, 1.2), T = min(th, 6000.0), x = (g - w.lcl) / T;
      if (x > 0.0 && x < 1.0) {
        float tau = -log(1.0 - C3_TAUK * q.cu) * clvw * WX_TCu / 4.0;
        vec3 pd = wxDrift(tm, 1.0) * (Rm + h);
        float b = 0.5 * wxBil(pd / 900.0) + 0.3 * wxBil(pd / 340.0 + 4.1) + 0.2 * wxBil(pd / 130.0 + 9.7);
        float dome = pow(q.cu, 0.45);
        float xt = x / max(dome * (0.72 + 0.6 * (b - 0.4)), 0.1);
        float prof = smoothstep(0.0, 0.04, x) * (1.0 - smoothstep(0.6, 1.0, xt));
        float side = smoothstep(0.2, 0.5, q.cu + 0.85 * (b - 0.42) - 0.55 * x);
        rho += tau / T * 1.7 / (dome + 0.25) * prof * side;
      }
    }
    // the storm's dark base (Blackwater: gpu-storm.js draws its towers)
    if (q.st > 0.01) {
      float zB = uS[SH_CLV].x, th = ${f(1500)} * (0.6 + 0.4 * q.st) * uS[SH_CLV].y, x = (h - zB) / th;
      if (x > 0.0 && x < 1.0) { float d = c3Bump(x, 0.0) * (-log(1.0 - C3_TAUK * q.st) * clvw) / th * C3_ERODE * c3Erode(pm, q.st, x); rho += d; dark += d; }
    }
    // the congestus: big towers of cumulus to 4 or 5 km, flat dark bases at the lifting level, billowed sides
    if (q.cg > 0.02) {
      float th = WX_CGB + WX_CGM * q.cg * (0.75 + 0.5 * fract(q.cgid * 5.3)), x = (g - w.lcl) / th;
      if (x > 0.0 && x < 1.0) {
        vec3 pd = wxDrift(tm, 1.0) * (Rm + h);
        float b = 0.5 * wxBil(pd / 1400.0) + 0.3 * wxBil(pd / 500.0 + 2.3) + 0.2 * wxBil(pd / 190.0 + 7.1);
        float core = q.cg * (1.25 - 0.45 * x) * (1.0 - 0.45 * x * x * x * x);
        float m = smoothstep(0.12, 0.34, core + 0.8 * (b - 0.42) + 0.08 * (1.0 - x));
        float d = WX_TCg / th * 1.6 * smoothstep(0.0, 0.03, x) * (1.0 - smoothstep(0.9, 1.0, x)) * m;
        rho += d; dark += d * 0.55 * (1.0 - smoothstep(0.0, 0.18, x));
      }
    }
    // cumulonimbus: towers to the tropopause with cauliflower billows on their sides, a flat dark base, rain shafts under it
    if (w.cCb > 0.02 && q.cb > 0.02) {
      float gb = w.lcl * 0.9 + 250.0, top = gb + (w.tropo - w.zt - gb) * (0.45 + 0.55 * pow(q.cb, 0.55) * (0.6 + 0.4 * w.cCb)), x = (g - gb) / (top - gb);
      if (x > 0.0 && x < 1.0) {
        vec3 pd = wxDrift(tm, 1.0) * (Rm + h);
        float b = 0.5 * wxBil(pd / 2300.0) + 0.3 * wxBil(pd / 820.0 + 6.1) + 0.2 * wxBil(pd / 300.0 + 2.7);
        float core = q.cb * (1.22 - 0.3 * x) * (1.0 - 0.55 * pow(x, 5.0));
        float m = smoothstep(0.14, 0.36, core + 0.85 * (b - 0.42) + 0.1 * (1.0 - x));
        float d = WX_TCb / (top - gb) * 1.6 * (0.25 + 0.75 * smoothstep(0.0, 0.05, x)) * (1.0 - smoothstep(0.93, 1.0, x)) * m;
        rho += d; dark += d * (1.0 - smoothstep(0.0, 0.7, x) * 0.6) * (1.0 - 0.7 * smoothstep(0.0, 0.1, x));
        dark += d * 0.7 * (1.0 - smoothstep(0.0, 0.09, x));
      }
      if (g < gb + 200.0 && g > 0.0) {
        float rm = smoothstep(0.35, 0.8, q.cb) * (1.0 - smoothstep(0.0, gb, g));
        float d = rm * 0.0011 * smoothstep(0.35, 0.75, wxN(wxP(tm, h, 140.0, 4000.0, 1.0) + 9.9));
        rho += d; rain += d;
      }
    }
    // nimbostratus: a thick dark rain layer from low to mid, with rain under it
    if (w.cNs > 0.02 && g < ${f(WX.ns_.th + 600)}) {
      float zb = w.zt + 250.0 + 250.0 * (1.0 - w.hum), top = w.zt + ${f(WX.ns_.th)} * (0.7 + 0.3 * w.sys) * hz, x = (h - zb) / (top - zb); // (the layer's top is over the ground, not the sea: over a range it stands on the slope)
      float nn = 0.65 * wxN(wxP(tm, h, 2800.0, 900.0, 1.25)) + 0.35 * wxN(wxP(tm, h, 800.0, 360.0, 1.25) + 4.4);
      if (x > 0.0 && x < 1.0) {
        float d = WX_TNs / (0.7 * (top - zb)) * wxProf(x, 0.2, 0.6) * wxMask(nn, w.cNs, 0.7);
        rho += d; dark += d;
      }
      if (h > w.zt && h < zb) {
        float d = w.cNs * 0.0005 * smoothstep(0.3, 0.7, wxN(wxP(tm, h, 200.0, 3000.0, 1.0) + 1.3)) * (1.0 - smoothstep(w.zt + 40.0, zb, h));
        rho += d; rain += d; dark += d * 0.5;
      }
    }
  }
  // ── the anvil (ice, at the tropopause): a flat top, a ragged underside, spread downwind, with a sheared overhang upwind ──
  if (w.cCb > 0.02 && g > w.tropo - w.zt - WX_ANV * 1.2) {
    float ta = w.tropo - w.zt, x = (g - (ta - WX_ANV)) / WX_ANV;
    if (x > 0.0 && x < 1.0) {
      float a = wxAnvil(q, w);
      if (a > 0.02) {
        vec2 fb = wxFib(tm, 2.0, 4.0, 1.1);
        float n = 0.55 * wxN(vec3(fb, h / 400.0)) + 0.45 * wxN(wxP(tm, h, 600.0, 320.0, 2.0) + 3.1);
        float under = smoothstep(0.0, 0.45, x + 0.5 * (a - 0.55) + 0.3 * (n - 0.5)), topf = 1.0 - smoothstep(0.8, 0.96, x);
        float d = WX_TAn / (0.5 * WX_ANV) * under * topf * wxMask(n, a, 0.5);
        rho += d; ice += d;
      }
    }
  }
  // ── mid ──
  if (h > w.midLo && h < w.midHi) {
    // altocumulus: patches or rows of small rounded puffs, each dense in its middle and lit from one side; a smooth lens downwind of a ridge
    if (w.cAc > 0.02) {
      float wave = 140.0 * sin(dot(cxy, vec2(w.wm.y, -w.wm.x)) * 0.8) * (1.0 - w.lee * 0.6);
      float x = (h - (${f(WX.ac.base)} * hz + wave)) / ${f(WX.ac.th)};
      if (x > 0.0 && x < 1.0) {
        vec3 pc = wxP(tm, h, 520.0, 380.0, 1.5);
        vec4 wo = wxWor(pc, 71);
        vec2 fb = wxFib(tm, 1.5, 1.0, 1.0), pr = normalize(vec2(-w.wm.y, w.wm.x) + 1e-4);
        float rows = 0.5 + 0.5 * sin(6.2832 * dot(fb, pr) / 2.4 + 5.0 * (wxN(vec3(fb / 6.0, 1.0)) - 0.5));
        float pch = wxN(wxP(tm, h, 14000.0, 14000.0, 1.5) + 8.8);
        float pm1 = clamp(1.0 - wo.x / 0.78, 0.0, 1.0);
        float cv = clamp(w.cAc * (0.35 + 1.1 * pch), 0.0, 1.0);
        float lens = wxN(vec3(fb / 3.0, h / 300.0));
        float puff = smoothstep(0.1, 0.5, pm1 * mix(1.0, 0.45 + 0.9 * rows, 0.7) - (1.0 - cv) * 0.7 + 0.25 * (wxBil(pc * 3.1) - 0.4));
        float m = mix(puff, wxMask(lens, cv, 0.3), w.lee * 0.65);
        float xt = x / (0.4 + 0.6 * pm1);
        float prof = smoothstep(0.0, 0.1, x) * (1.0 - smoothstep(0.5, 1.0, xt));
        rho += WX_TAc / (0.42 * ${f(WX.ac.th)}) * prof * m * (0.45 + 0.9 * pm1);
      }
    }
    // altostratus: a gray-blue sheet, thick and thin in patches (the sun a bright blur through the thin places)
    if (w.cAs > 0.02) {
      float x = (h - ${f(WX.as_.base)} * hz) / (${f(WX.as_.th)} * hz);
      if (x > 0.0 && x < 1.0) {
        float n = 0.6 * wxN(wxP(tm, h, 7500.0, 1800.0, 1.5) + 2.2) + 0.28 * wxN(wxP(tm, h, 1900.0, 700.0, 1.5)) + 0.12 * wxN(wxP(tm, h, 520.0, 300.0, 1.5) + 5.0);
        float th = smoothstep(0.0, 1.0, ((n - 0.5) * 3.4 + 0.5 - (1.0 - w.cAs) * 0.95 + 0.06) / 0.62);
        float d = WX_TAs / (0.62 * ${f(WX.as_.th)} * hz) * wxProf(x, 0.3, 0.5) * (0.04 + 1.1 * th * th);
        rho += d; dark += d * 0.35;
      }
    }
  }
  // ── high (ice) ──
  if (h > w.hiLo && h < w.hiHi) {
    // cirrus: thin fibers along the high wind with hooked ends (a ridged, stretched noise, warped more where a hook forms)
    if (w.cCi > 0.02) {
      float x = (h - ${f(WX.ci_.base)} * hz) / (${f(WX.ci_.th)} * hz);
      if (x > 0.0 && x < 1.0) {
        vec2 fb = wxFib(tm, 2.0, 7.0, 0.2);
        float hookZone = smoothstep(0.35, 0.75, wxN(vec3(fb.x / 9.0 + 7.0, fb.y / 160.0, 3.0)));
        float curl = 3.2 * (wxN(vec3(fb.x / 4.0, fb.y / 50.0, h / 9000.0)) - 0.5) * hookZone * 4.0 + 6.0 * (wxN(vec3(fb.x / 14.0, fb.y / 70.0, 5.0)) - 0.5);
        float r1 = 1.0 - abs(2.0 * wxN(vec3(fb.x / 4.5, fb.y / 1.6 + curl, h / 6000.0)) - 1.0);
        float r2 = 1.0 - abs(2.0 * wxN(vec3(fb.x / 1.8 + 9.0, fb.y * 1.7 + curl * 2.2, h / 3500.0)) - 1.0);
        float fib = 0.7 * r1 * r1 * r1 * r1 + 0.3 * r2 * r2 * r2;
        float pch = wxN(vec3(fb.x / 22.0 + 5.0, fb.y / 250.0, h / 20000.0));
        float cv = clamp(w.cCi * (0.4 + 1.0 * pch), 0.0, 1.0);
        float d = WX_TCi / (0.6 * ${f(WX.ci_.th)} * hz) * wxProf(x, 0.3, 0.5) * smoothstep(0.1, 0.5, fib * (0.35 + 1.2 * cv) - (1.0 - cv) * 0.3);
        rho += d; ice += d;
      }
    }
    // cirrocumulus: fine grains in rows and ripples, in patches
    if (w.cCc > 0.02) {
      float x = (h - ${f(WX.cc.base)} * hz) / (${f(WX.cc.th)} * hz);
      if (x > 0.0 && x < 1.0) {
        vec3 pc = wxP(tm, h, 520.0, 300.0, 2.0);
        vec4 wo = wxWor(pc, 91);
        vec2 fb = wxFib(tm, 2.0, 1.0, 1.0), pr = normalize(vec2(-w.wh.y, w.wh.x) + 1e-4);
        float rip = 0.5 + 0.5 * sin(6.2832 * dot(fb, pr) / 1.6 + 6.0 * (wxN(vec3(fb / 5.0, 2.0)) - 0.5));
        float pch = wxN(wxP(tm, h, 9000.0, 9000.0, 2.0) + 11.0);
        float cv = clamp(w.cCc * (0.5 + 1.8 * pch), 0.0, 1.0);
        float gr = clamp(1.0 - wo.x / 0.75, 0.0, 1.0);
        float d = WX_TCc / (0.5 * ${f(WX.cc.th)} * hz) * wxProf(x, 0.3, 0.6) * smoothstep(0.2, 0.55, gr * (0.35 + 0.9 * rip) - (1.0 - cv) * 0.55);
        rho += d; ice += d;
      }
    }
    // cirrostratus: a thin milky veil (its halo is the march's)
    if (w.cCs > 0.02) {
      float x = (h - ${f(WX.cs_.base)} * hz) / (${f(WX.cs_.th)} * hz);
      if (x > 0.0 && x < 1.0) {
        float n = 0.8 * wxN(wxP(tm, h, 12000.0, 2200.0, 2.0) + 6.0) + 0.2 * wxN(wxP(tm, h, 2600.0, 900.0, 2.0));
        float d = WX_TCs / (0.62 * ${f(WX.cs_.th)} * hz) * wxProf(x, 0.35, 0.5) * (0.3 + 0.7 * smoothstep(0.2, 0.8, (n - 0.5) * 2.0 + 0.5)) * smoothstep(0.0, 0.5, w.cCs);
        rho += d; ice += d;
      }
    }
  }
  return vec4(rho, dark, ice, rain);
}

// lightning inside a tower: each cumulonimbus cell flashes now and then (a stroke and a second one a moment later), lighting the cloud from inside; t the flash's clock (s within
// FLASH_WRAP, card-time.js: each cell's period is taken to a whole number of flashes in it, so the clock's wrap has no seam). 0..1
float wxFlash(in WxF q, in Wx w, float g, float t) {
  if (w.cCb < 0.3 || q.cb < 0.45) return 0.0;
  float P = ${f(FLASH_WRAP)} / floor(${f(FLASH_WRAP)} / (5.0 + 9.0 * fract(q.cbid * 7.31)) + 0.5), u = mod(t + P * fract(q.cbid * 13.7), P);
  float f = exp(-max(u, 0.0) * 11.0) + 0.7 * exp(-abs(u - 0.2) * 16.0) * step(0.15, u);
  float gb = w.lcl * 0.9 + 250.0, x = (g - gb) / max(w.tropo - w.zt - gb, 1000.0);
  float r = f * smoothstep(0.04, 0.25, x) * (1.0 - smoothstep(0.5, 0.85, x)) * q.cb;
  return r >= 0.0 && r < 4.0 ? r : 0.0; // (never a negative or a NaN: the glow is added light)
}

// the sun's optical depth through the layers ABOVE a height in this column (analytic: the mid and high layers' covers), a thin veil's share by how much of it is above
float wxTauAbove(in Wx w, float h) {
  float hz = w.hz, t = 0.0;
  t += w.cCs * WX_TCs * (1.0 - smoothstep(${f(WX.cs_.base)} * hz, (${f(WX.cs_.base + WX.cs_.th)}) * hz, h)) * 0.8;
  t += w.cCi * WX_TCi * 0.55 * (1.0 - smoothstep(${f(WX.ci_.base)} * hz, (${f(WX.ci_.base + WX.ci_.th)}) * hz, h));
  t += w.cCc * WX_TCc * 0.5 * (1.0 - smoothstep(${f(WX.cc.base)} * hz, (${f(WX.cc.base + WX.cc.th)}) * hz, h));
  t += w.cAs * WX_TAs * 0.8 * (1.0 - smoothstep(${f(WX.as_.base)} * hz, (${f(WX.as_.base + WX.as_.th)}) * hz, h));
  t += w.cAc * WX_TAc * 0.4 * (1.0 - smoothstep(${f(WX.ac.base)} * hz, (${f(WX.ac.base + WX.ac.th)}) * hz, h));
  return t;
}

// how lit the water or the ground is at q (the eye's plane, m): the sun's optical depth along its ray through the stack, one column worked out at each of seven heights (the low three over the ground, the mid
// deck, and cirrocumulus, cirrostratus and cirrus by the tropopause's scale), a thin ice layer's by 0.45 (the crystals scatter the sun forward). gz: the ground's height over the sea at q (the sea's is 0).
// The nodes' water shade and the ground's (SEA_FS_SHADOW) are this one function, so land and sea darken alike under every genus.
float c3SunLitG(vec3 q, vec3 L, float footM, float gz) {
  float slant = max(0.06, L.z), tau = 0.0;
  vec3 up0;
  mapAtG(q.x, q.y, gz, up0);
  vec2 uv0 = texUVG(up0); // (the map's texels by the point's up, not mapAtG's planar patch: a pass with no sea's patches packed has none, and its near points read texel 0)
  float hz = wxTrop(toMap(up0).z) / 10500.0;
  // (over land the low genera stand where the weather puts the ground, smoothed: the low taps follow it; the sea's are over sea level as ever)
  float zl = gz;
  if (gz > 0.5) zl = wxGround(uv0).x;
  for (int k = 0; k < 7; k++) {
    float z = k == 0 ? zl + 350.0 : k == 1 ? zl + 1100.0 : k == 2 ? zl + 2400.0 : k == 3 ? 4050.0 * hz : k == 4 ? 7110.0 * hz : k == 5 ? 8050.0 * hz : 9250.0 * hz;
    float dz = k == 0 ? 500.0 : k == 1 ? 900.0 : k == 2 ? 1700.0 : k == 3 ? 1100.0 * hz : k == 4 ? 300.0 * hz : k == 5 ? 700.0 * hz : 780.0 * hz;
    float s = min(max(z - zl, 60.0) / slant, 165000.0);
    vec3 up2;
    mapAtG(q.x + L.x * s, q.y + L.y * s, z, up2);
    vec2 uv2 = texUVG(up2);
    vec3 tm = toMap(up2);
    Wx w = wxBroad(tm, uv2, dot(L, up2), up2);
    WxF fq = wxFine(tm, uv2, footM, 2, w, -1.0);
    vec4 d = wxDens(tm * (uS[SH_EYE].y + z), tm, z, w, fq, 2);
    float dx = d.x * dz / slant * (k >= 4 ? 0.25 : 1.0);
    tau += dx >= 0.0 && dx < 60.0 ? dx : 0.0; // (a NaN or a runaway column is no shade)
  }
  return 1.0 - C3_SHADOWK * (1.0 - exp(-min(tau, 60.0) * C3_ERODE));
}
float c3SunLitL(vec3 q, vec3 L, float footM) { return c3SunLitG(q, L, footM, 0.0); }
`;