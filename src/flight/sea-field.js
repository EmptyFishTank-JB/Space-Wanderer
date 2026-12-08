// The sea near the eye, as the picture reads it: the waves of sea.js worked out once a frame on four square grids
// round the point under the eye (a clipmap), each four times as coarse as the last: half-meter texels over 64 m, 2 m
// over 256 m, 8 m over a kilometer, 32 m over 8 km. Each grid carries the trains long enough for it to show (a wave
// needs a few texels; a shorter one fades out of a coarser grid, its slopes counted instead as the roughness the
// grid can't show: sea-draw.js widens the glint by it), and holds the water's height, its slopes, the crests' downward
// pull (where it passes 0.4 g a crest breaks) and, on the two finest, the foam: where crests have broken in the last few
// seconds, fading as real foam does, worked out from the waves' own past (the same trains a moment ago), so a fresh
// renderer at a given moment draws exactly what one that flew there does. The grids are laid out on the plane of the
// anchor the eye is over (sea.js), each texel at a fixed place on the world (a grid steps two texels at a time as the
// eye moves), so the waves don't swim. It's the same function the flight reads (seaSample), cached: a texel's height
// is seaSample's there. Pure: no DOM.
import { anchorsAt, anchorFor, planeXY, phaseNow, coastWavesOf, bedAt, openFactor, coxMunk, WATER, COAST_GRID, COAST_LAM } from './sea.js';

const TAU = Math.PI * 2;
/** The grids: texel size (m) and texels along a side. */
export const LEVELS = [{ s: 0.5, N: 128 }, { s: 2, N: 128 }, { s: 8, N: 128 }, { s: 32, N: 256 }];
/** How far back the foam looks (s), and how it fades: e^(−age / foamTau). */
const FOAM_AGO = [0, 0.5, 1, 2, 3.5];
/** How many of the coarse bed's nodes along a grid's side. */
const BED_N = 33;

const sm = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export class SeaField {
  constructor() {
    this.levels = LEVELS.map(({ s, N }, L) => ({
      L, s, N, x0: 0, y0: 0, h: new Float32Array(N * N), he: new Float32Array(N * N), hn: new Float32Array(N * N), brk: new Float32Array(N * N),
      foam: L <= 1 ? new Float32Array((N / 2) * (N / 2)) : null, bed: new Float32Array(BED_N * BED_N), bedKey: '', kOpen: new Float32Array(BED_N * BED_N), shallow: false,
      amax: 0, smax: 0, sig2Res: 0, sig2Un: 0, inCoast: false,
      bedD: 1, bedM0: 0, bedN0: 0, bedCache: null, bedCacheA: '', wStorm: null,
    }));
    this.tmp = { sA: new Float64Array(256), cA: new Float64Array(256), sB: new Float64Array(256), cB: new Float64Array(256) };
    this.acc = null;
    this.aux = new Float32Array(256 * 256 * 4);
    this.rowC = new Float64Array(3 * 1100);
    this.body = null; this.A = null;
  }
  /**
   * Work the grids out for a world at mission time mt round the point under the eye (eyeN: the eye's body-fixed
   * direction; altM its height over the sea, m). Returns this. stats: build ms on this.ms.
   */
  build(body, eyeN, altM, mt) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    this.body = body; this.mt = mt;
    const A = anchorFor(body, eyeN);
    this.A = A;
    const XY = [0, 0];
    planeXY(A, eyeN, XY);
    this.ex = XY[0]; this.ey = XY[1];
    const G = A.coast ? coastWavesOf(body, A) : null;
    this.G = G;
    const sig2CM = coxMunk(A.st.U);
    this.sig2CM = sig2CM;
    let amaxAll = 0, smaxAll = 0;
    for (const Lv of this.levels) {
      const { s, N } = Lv;
      Lv.x0 = Math.round(this.ex / (2 * s)) * 2 * s - (N / 2) * s;
      Lv.y0 = Math.round(this.ey / (2 * s)) * 2 * s - (N / 2) * s;
      this.bedOf(body, A, Lv);
      this.levelWaves(body, A, Lv, mt, G);
      amaxAll = Math.max(amaxAll, Lv.amax); smaxAll = Math.max(smaxAll, Lv.smax);
    }
    this.amax = amaxAll; this.smax = smaxAll;
    this.ms = typeof performance !== 'undefined' ? +(performance.now() - t0).toFixed(2) : 0;
    return this;
  }
  /**
   * A grid's coarse sea floor (m) and the open sea's depth factor there (openFactor): on nodes fixed to the plane, 32
   * spans to the grid's side, each worked out once and kept (the grid steps over them as the eye moves).
   */
  bedOf(body, A, Lv) {
    const D = (Lv.s * Lv.N) / (BED_N - 1), m0 = Math.floor(Lv.x0 / D), n0 = Math.floor(Lv.y0 / D), key = `${A.key}:${m0}:${n0}`;
    Lv.bedD = D; Lv.bedM0 = m0; Lv.bedN0 = n0;
    if (Lv.bedKey === key) return;
    Lv.bedKey = key;
    if (!Lv.bedCache || Lv.bedCacheA !== A.key) { Lv.bedCache = new Map(); Lv.bedCacheA = A.key; }
    const C = Lv.bedCache, d = [0, 0, 0];
    let shallow = false;
    for (let j = 0; j < BED_N; j++) for (let i = 0; i < BED_N; i++) {
      const m = m0 + i, n = n0 + j, k = m * 1048576 + n;
      let b = C.get(k);
      if (b === undefined) {
        b = bedAt(body, toBodyDir(A, m * D, n * D, d));
        C.set(k, b);
        if (C.size > 8000) C.delete(C.keys().next().value);
      }
      const o = j * BED_N + i;
      Lv.bed[o] = b;
      Lv.kOpen[o] = openFactor(body, A, Math.max(0, -b));
      if (Lv.kOpen[o] !== 1) shallow = true;
    }
    Lv.shallow = shallow;
    const G = A.coast ? coastWavesOf(body, A) : null, span = Lv.s * (Lv.N - 1);
    Lv.inCoast = !!G && Lv.x0 < G.x0 + G.s * (G.n - 1) && Lv.x0 + span > G.x0 && Lv.y0 < G.x0 + G.s * (G.n - 1) && Lv.y0 + span > G.x0;
  }
  /** A grid's floor at (x, y) of its plane (m), from its coarse nodes. */
  bedAtXY(Lv, x, y) {
    const fx = x / Lv.bedD - Lv.bedM0, fy = y / Lv.bedD - Lv.bedN0, i = Math.max(0, Math.min(BED_N - 2, fx | 0)), j = Math.max(0, Math.min(BED_N - 2, fy | 0));
    const a = Math.max(0, Math.min(1, fx - i)), b = Math.max(0, Math.min(1, fy - j)), B = Lv.bed, o = j * BED_N + i;
    return (B[o] * (1 - a) + B[o + 1] * a) * (1 - b) + (B[o + BED_N] * (1 - a) + B[o + BED_N + 1] * a) * b;
  }
  /** One grid's waves: every anchor's trains that show at its size, summed (the separable sines), then its foam. */
  levelWaves(body, A0, Lv, mt, G) {
    const { s, N } = Lv, NN = N * N, H = Lv.h, HE = Lv.he, HN = Lv.hn, BK = Lv.brk;
    H.fill(0); HE.fill(0); HN.fill(0); BK.fill(0);
    // (the anchors over the grid: those at its middle, by weight; their weights through it from its corners')
    const span = s * (N - 1), xm = Lv.x0 + span / 2, ym = Lv.y0 + span / 2, d = [0, 0, 0];
    toBodyDir(A0, xm, ym, d);
    const set = anchorsAt(body, d, []).map((o) => o.A);
    const cw = [[Lv.x0, Lv.y0], [Lv.x0 + span, Lv.y0], [Lv.x0, Lv.y0 + span], [Lv.x0 + span, Lv.y0 + span]].map(([x, y]) => { toBodyDir(A0, x, y, d); const an = anchorsAt(body, d, []); return set.map((B) => { const f = an.find((o) => o.A === B); return f ? f.w : 0; }); });
    let sig2 = 0;
    const one = set.length === 1;
    if (!one && (!this.acc || this.acc.length < NN * 4)) this.acc = new Float32Array(256 * 256 * 4);
    set.forEach((B, bi) => {
      const w00 = cw[0][bi], w10 = cw[1][bi], w01 = cw[2][bi], w11 = cw[3][bi];
      if (Math.max(w00, w10, w01, w11) < 1e-4) return;
      // texel (i, j) on B's plane, near enough linear over a grid: its place there at three corners
      const P0 = [0, 0], Pi = [0, 0], Pj = [0, 0];
      toBodyDir(A0, Lv.x0, Lv.y0, d); planeXY(B, d, P0);
      toBodyDir(A0, Lv.x0 + span, Lv.y0, d); planeXY(B, d, Pi);
      toBodyDir(A0, Lv.x0, Lv.y0 + span, d); planeXY(B, d, Pj);
      const bi_ = [(Pi[0] - P0[0]) / (N - 1), (Pi[1] - P0[1]) / (N - 1)], bj_ = [(Pj[0] - P0[0]) / (N - 1), (Pj[1] - P0[1]) / (N - 1)];
      const tH = one ? H : this.acc.subarray(0, NN), tE = one ? HE : this.acc.subarray(NN, 2 * NN), tN = one ? HN : this.acc.subarray(2 * NN, 3 * NN), tB = one ? BK : this.acc.subarray(3 * NN, 4 * NN);
      if (!one) { tH.fill(0); tE.fill(0); tN.fill(0); tB.fill(0); }
      const coastHere = B === A0 && G && Lv.inCoast ? G : null;
      const wMean = one ? 1 : (w00 + w10 + w01 + w11) / 4;
      // the long trains over the coast as the reef has made them (coastWavesOf); the rest, which feel the floor only
      // over its shallowest, summed apart and cut there by the depth (openFactor's, by the grid's floor) with the open
      // sea's waves over shallows elsewhere
      const apart = Lv.shallow || !!coastHere;
      if (apart) this.aux.fill(0, 0, 4 * NN);
      const aH = apart ? this.aux.subarray(0, NN) : tH, aE = apart ? this.aux.subarray(NN, 2 * NN) : tE, aN = apart ? this.aux.subarray(2 * NN, 3 * NN) : tN, aB = apart ? this.aux.subarray(3 * NN, 4 * NN) : tB;
      const plain = [], amps = [];
      B.trains.forEach((t, ti) => {
        const fade = sm((t.lam / s - 2.5) / 2.5);
        if (fade <= 0) { return; }
        sig2 += (t.a * fade * t.k * wMean) ** 2 / 2;
        if (coastHere && t.lam >= COAST_LAM) this.train(t, ti, P0, bi_, bj_, Lv, mt, t.a * fade, tH, tE, tN, tB, coastHere, null);
        else { plain.push(t); amps.push(t.a * fade); }
      });
      this.trainsSum(plain, amps, P0, bi_, bj_, Lv, mt, aH, aE, aN, aB);
      if (apart) this.shallows(Lv, aH, aE, aN, aB, tH, tE, tN, tB);
      const wS = B.storm ? this.stormGrid(Lv, P0, bi_, bj_) : null;
      if (wS) {
        // Blackwater's seas, by its reach: weighted per texel
        B.storm.forEach((t) => {
          const fade = sm((t.lam / s - 2.5) / 2.5);
          if (fade <= 0) return;
          this.train(t, -1, P0, bi_, bj_, Lv, mt, t.a * fade, tH, tE, tN, tB, null, wS);
        });
      }
      if (!one) {
        for (let j = 0; j < N; j++) {
          const v = j / (N - 1), wa = w00 + (w01 - w00) * v, wb = w10 + (w11 - w10) * v;
          for (let i = 0, o = j * N; i < N; i++, o++) { const w = wa + (wb - wa) * (i / (N - 1)); H[o] += w * tH[o]; HE[o] += w * tE[o]; HN[o] += w * tN[o]; BK[o] += w * tB[o]; }
        }
      }
    });
    let amax = 0, smax = 0;
    for (let o = 0; o < NN; o++) {
      const h = H[o] < 0 ? -H[o] : H[o];
      if (h > amax) amax = h;
      const sl = HE[o] * HE[o] + HN[o] * HN[o];
      if (sl > smax) smax = sl;
    }
    Lv.amax = amax + 0.05; Lv.smax = Math.sqrt(smax);
    Lv.sig2Res = sig2;
    Lv.sig2Un = Math.max(0.002, this.sig2CM - sig2);
    if (Lv.foam) this.foamOf(body, A0, Lv, mt, G, set);
  }
  /**
   * The trains summed apart (aH, aE, aN, aB) added into the grid's (tH, tE, tN, tB), each texel's cut by the depth there
   * (openFactor's, between the grid's floor nodes: 1 over water 15 m deep or more).
   */
  shallows(Lv, aH, aE, aN, aB, tH, tE, tN, tB) {
    const { s, N } = Lv, K = Lv.kOpen, f = s / Lv.bedD, ox = Lv.x0 / Lv.bedD - Lv.bedM0, oy = Lv.y0 / Lv.bedD - Lv.bedN0;
    for (let j = 0; j < N; j++) {
      const fy = oy + j * f, j0 = Math.max(0, Math.min(BED_N - 2, fy | 0)), b = fy - j0;
      for (let i = 0, o = j * N; i < N; i++, o++) {
        const fx = ox + i * f, i0 = Math.max(0, Math.min(BED_N - 2, fx | 0)), a = fx - i0, q = j0 * BED_N + i0;
        const k = (K[q] * (1 - a) + K[q + 1] * a) * (1 - b) + (K[q + BED_N] * (1 - a) + K[q + BED_N + 1] * a) * b;
        tH[o] += k * aH[o]; tE[o] += k * aE[o]; tN[o] += k * aN[o]; tB[o] += k * aB[o];
      }
    }
  }
  /**
   * Blackwater's weight over a grid (per texel, and which rows it reaches), or null where its reach is nowhere on it.
   * P0, bi_, bj_: the grid's texels on the coast anchor's plane.
   */
  stormGrid(Lv, P0, bi_, bj_) {
    const { N } = Lv, span = N - 1;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [i, j] of [[0, 0], [span, 0], [0, span], [span, span]]) { const x = P0[0] + bi_[0] * i + bj_[0] * j, y = P0[1] + bi_[1] * i + bj_[1] * j; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    if (x1 < 4000 - 35200 || x0 > 4000 + 35200 || y1 < 42000 - 29600 || y0 > 42000 + 29600) return null;
    if (!Lv.wStorm || Lv.wStorm.length !== N * N) { Lv.wStorm = new Float32Array(N * N); Lv.wStorm.rows = new Uint8Array(N); }
    const W = Lv.wStorm, rows = W.rows;
    let any = false;
    for (let j = 0; j < N; j++) {
      const xj = P0[0] + bj_[0] * j, yj = P0[1] + bj_[1] * j;
      let r = 0;
      for (let i = 0; i < N; i++) { const v = stormW(xj + bi_[0] * i, yj + bi_[1] * i); W[j * N + i] = v; if (v > 0) r = 1; }
      rows[j] = r; if (r) any = true;
    }
    return any ? W : null;
  }
  /** Whether a point of the coast's frame is on its waves' grid. */
  inGrid(G, x, y) { const e = G.x0 + G.s * (G.n - 1); return x >= G.x0 && y >= G.x0 && x < e && y < e; }
  /**
   * One train summed onto a grid: sin(α + β i + γ j) as sin(A_i + B_j) from a row's and a column's tables. On the
   * coast's grid, its height and phase there (shoaling, refraction, breaking: coastWavesOf); with wS, Blackwater's
   * weight per texel.
   */
  train(t, ti, P0, bi_, bj_, Lv, mt, amp, tH, tE, tN, tB, G, wS) {
    const { s, N } = Lv, { sA, cA, sB, cB } = this.tmp;
    const alpha = t.kx * P0[0] + t.ky * P0[1] + phaseNow(t, mt), beta = t.kx * bi_[0] + t.ky * bi_[1], gamma = t.kx * bj_[0] + t.ky * bj_[1];
    for (let i = 0; i < N; i++) { const p = beta * i; sA[i] = Math.sin(p); cA[i] = Math.cos(p); }
    for (let j = 0; j < N; j++) { const p = alpha + gamma * j; sB[j] = Math.sin(p); cB[j] = Math.cos(p); }
    const ae = (amp * beta) / s, an = (amp * gamma) / s, aq = amp * t.q;
    // (Blackwater's weight: Codex's ellipse, by texel; worked out a row at a time from the grid's own place)
    let gi0 = N, gi1 = 0, gj0 = N, gj1 = 0;
    if (G) {
      gi0 = Math.max(0, Math.ceil((G.x0 - Lv.x0) / s)); gi1 = Math.min(N, Math.ceil((G.x0 + G.s * (G.n - 1) - Lv.x0) / s));
      gj0 = Math.max(0, Math.ceil((G.x0 - Lv.y0) / s)); gj1 = Math.min(N, Math.ceil((G.x0 + G.s * (G.n - 1) - Lv.y0) / s));
    }
    for (let j = 0; j < N; j++) {
      const sb = sB[j], cb = cB[j], row = j * N;
      if (wS) {
        // (Blackwater: only the coast's anchor carries it, its reach on that anchor's plane)
        if (!wS.rows[j]) continue;
        for (let i = 0; i < N; i++) {
          const w = wS[row + i];
          if (w <= 0) continue;
          const o = row + i, sn = sA[i] * cb + cA[i] * sb, cs = cA[i] * cb - sA[i] * sb;
          tH[o] += amp * w * sn; tE[o] += ae * w * cs; tN[o] += an * w * cs; tB[o] += aq * w * sn;
        }
        continue;
      }
      const inRow = G && j >= gj0 && j < gj1;
      for (let i = 0; i < N; i++) {
        if (inRow && i === gi0) {
          // the coast's grid across this row: the train as the reef has made it (the grid's two rows blended once for
          // the columns this row crosses, then along it)
          const y = Lv.y0 + j * s, fy = (y - G.x0) / G.s, jj = Math.min(G.n - 2, fy | 0), b = fy - jj, Ct = G.C[ti], St = G.S[ti], Kt = G.K[ti], n = G.n;
          const c0i = Math.max(0, Math.min(n - 2, ((Lv.x0 + gi0 * s - G.x0) / G.s) | 0)), c1i = Math.min(n - 1, (((Lv.x0 + (gi1 - 1) * s - G.x0) / G.s) | 0) + 1);
          const RC = this.rowC, r0 = jj * n, r1 = r0 + n, kb = 1 - b;
          for (let ii = c0i; ii <= c1i; ii++) { const u = (ii - c0i) * 3; RC[u] = (Ct[r0 + ii] * kb + Ct[r1 + ii] * b) * (1 / 8192); RC[u + 1] = (St[r0 + ii] * kb + St[r1 + ii] * b) * (1 / 8192); RC[u + 2] = (Kt[r0 + ii] * kb + Kt[r1 + ii] * b) * (1 / 32); }
          for (; i < gi1; i++) {
            const fx = (Lv.x0 + i * s - G.x0) / G.s, ii = Math.min(n - 2, fx | 0), a = fx - ii, u = (ii - c0i) * 3;
            const C = RC[u] + (RC[u + 3] - RC[u]) * a, S = RC[u + 1] + (RC[u + 4] - RC[u + 1]) * a, kf = RC[u + 2] + (RC[u + 5] - RC[u + 2]) * a;
            const o = row + i, s0 = sA[i] * cb + cA[i] * sb, c0 = cA[i] * cb - sA[i] * sb, sn = s0 * C + c0 * S, cs = c0 * C - s0 * S;
            tH[o] += amp * sn; tE[o] += ae * kf * cs; tN[o] += an * kf * cs; tB[o] += aq * sn;
          }
          if (i >= N) break;
        }
        const o = row + i, sn = sA[i] * cb + cA[i] * sb, cs = cA[i] * cb - sA[i] * sb;
        tH[o] += amp * sn; tE[o] += ae * cs; tN[o] += an * cs; tB[o] += aq * sn;
      }
    }
  }
  /**
   * Trains summed onto a grid together (each as train() would, without the coast or the storm): a texel at a time, every
   * train's sine from its row's and its column's tables, so each texel is written once.
   */
  trainsSum(list, amps, P0, bi_, bj_, Lv, mt, tH, tE, tN, tB) {
    const { s, N } = Lv, n = list.length;
    if (!n) return;
    if (!this.rowT || this.rowT.length < n * 256) { this.rowT = new Float64Array(Math.max(16, n) * 256 * 2); this.colT = new Float64Array(Math.max(16, n) * 2); this.kT = new Float64Array(Math.max(16, n) * 4); }
    const RT = this.rowT, CB = this.colT, K = this.kT;
    const alpha = new Float64Array(n), gamma = new Float64Array(n);
    for (let q = 0; q < n; q++) {
      const t = list[q], amp = amps[q];
      alpha[q] = t.kx * P0[0] + t.ky * P0[1] + phaseNow(t, mt);
      const beta = t.kx * bi_[0] + t.ky * bi_[1]; gamma[q] = t.kx * bj_[0] + t.ky * bj_[1];
      for (let i = 0; i < N; i++) { const p = beta * i; RT[(q * N + i) * 2] = Math.sin(p); RT[(q * N + i) * 2 + 1] = Math.cos(p); }
      K[q * 4] = amp; K[q * 4 + 1] = (amp * beta) / s; K[q * 4 + 2] = (amp * gamma[q]) / s; K[q * 4 + 3] = amp * t.q;
    }
    for (let j = 0; j < N; j++) {
      for (let q = 0; q < n; q++) { const p = alpha[q] + gamma[q] * j; CB[q * 2] = Math.sin(p); CB[q * 2 + 1] = Math.cos(p); }
      const row = j * N;
      for (let i = 0; i < N; i++) {
        let h = 0, e = 0, nn = 0, b = 0;
        for (let q = 0; q < n; q++) {
          const r = (q * N + i) * 2, sa = RT[r], ca = RT[r + 1], sb = CB[q * 2], cb = CB[q * 2 + 1];
          const sn = sa * cb + ca * sb, cs = ca * cb - sa * sb, k = q * 4;
          h += K[k] * sn; e += K[k + 1] * cs; nn += K[k + 2] * cs; b += K[k + 3] * sn;
        }
        const o = row + i;
        tH[o] += h; tE[o] += e; tN[o] += nn; tB[o] += b;
      }
    }
  }
  /**
   * The foam on a fine grid (every other texel): the most a crest's pull has passed 0.4 g there over the last few
   * seconds, each moment's faded by how long ago it was (e^(−age/3 s)), from the same trains at those moments. A crest
   * that broke leaves its foam where it broke as the wave runs on.
   */
  foamOf(body, A0, Lv, mt, G, set) {
    const { s, N } = Lv, M = N / 2, F = Lv.foam, nAgo = FOAM_AGO.length;
    const acc = this.foamAcc && this.foamAcc.length >= M * M * nAgo ? this.foamAcc : (this.foamAcc = new Float32Array(128 * 128 * nAgo));
    acc.fill(0, 0, M * M * nAgo);
    const B = set[0], d = [0, 0, 0], P0 = [0, 0], Pi = [0, 0], Pj = [0, 0], span = s * (N - 1);
    toBodyDir(A0, Lv.x0, Lv.y0, d); planeXY(B, d, P0);
    toBodyDir(A0, Lv.x0 + span, Lv.y0, d); planeXY(B, d, Pi);
    toBodyDir(A0, Lv.x0, Lv.y0 + span, d); planeXY(B, d, Pj);
    const step = 2 * s, bi_ = [((Pi[0] - P0[0]) / (N - 1)) * 2, ((Pi[1] - P0[1]) / (N - 1)) * 2], bj_ = [((Pj[0] - P0[0]) / (N - 1)) * 2, ((Pj[1] - P0[1]) / (N - 1)) * 2];
    const { sA, cA, sB, cB } = this.tmp, cm = new Float64Array(nAgo), sm2 = new Float64Array(nAgo);
    const trains = B.storm ? B.trains.concat(B.storm) : B.trains;
    for (const t of trains) {
      const fade = sm((t.lam / s - 2.5) / 2.5);
      if (fade <= 0) continue;
      const aq = t.a * fade * t.q;
      const alpha = t.kx * P0[0] + t.ky * P0[1] + phaseNow(t, mt), beta = t.kx * bi_[0] + t.ky * bi_[1], gamma = t.kx * bj_[0] + t.ky * bj_[1];
      for (let i = 0; i < M; i++) { const p = beta * i; sA[i] = Math.sin(p); cA[i] = Math.cos(p); }
      for (let j = 0; j < M; j++) { const p = alpha + gamma * j; sB[j] = Math.sin(p); cB[j] = Math.cos(p); }
      for (let m = 0; m < nAgo; m++) { cm[m] = Math.cos(t.omega * FOAM_AGO[m]); sm2[m] = Math.sin(t.omega * FOAM_AGO[m]); }
      const storm = t.group === 'storm' || (B.storm && B.storm.includes(t));
      for (let j = 0; j < M; j++) {
        const sb = sB[j], cb = cB[j], xj = P0[0] + bj_[0] * j, yj = P0[1] + bj_[1] * j;
        for (let i = 0; i < M; i++) {
          let w = aq;
          if (storm) { w *= stormW(xj + bi_[0] * i, yj + bi_[1] * i); if (w <= 0) continue; }
          const sn = sA[i] * cb + cA[i] * sb, cs = cA[i] * cb - sA[i] * sb, o = (j * M + i) * nAgo;
          // (a moment ago the phase was ω·age further on: sin(p + ω age))
          for (let m = 0; m < nAgo; m++) acc[o + m] += w * (sn * cm[m] + cs * sm2[m]);
        }
      }
    }
    // (on the reef the waves are the coast's: the swell's height there against the open sea's scales the pull)
    const T0 = G ? G.C[0] : null;
    for (let j = 0, o = 0; j < M; j++) for (let i = 0; i < M; i++, o++) {
      let k = 1;
      if (T0) { const x = Lv.x0 + i * step, y = Lv.y0 + j * step; if (this.inGrid(G, x, y)) { const q = Math.round((y - G.x0) / G.s) * G.n + Math.round((x - G.x0) / G.s); k = Math.hypot(G.C[0][q], G.S[0][q]) / 8192; } }
      let f = 0;
      for (let m = 0; m < nAgo; m++) { const v = (acc[o * nAgo + m] * k - WATER.breakB) / 0.25; if (v > 0) { const e = Math.min(1, v) * Math.exp(-FOAM_AGO[m] / WATER.foamTau); if (e > f) f = e; } }
      F[o] = f;
    }
  }
  /** The grid that holds a point (x, y on the anchor's plane) at a footprint (m): the finest whose texel is at least half of it; -1 for none. */
  levelFor(foot, x, y) {
    for (let L = 0; L < this.levels.length; L++) {
      const Lv = this.levels[L];
      if (Lv.s * 2 < foot) continue;
      const fx = (x - Lv.x0) / Lv.s, fy = (y - Lv.y0) / Lv.s;
      if (fx >= 0 && fy >= 0 && fx < Lv.N - 1 && fy < Lv.N - 1) return L;
    }
    return -1;
  }
  /** A grid's height at (x, y) (bilinear). */
  hAt(L, x, y) {
    const Lv = this.levels[L], N = Lv.N, fx = (x - Lv.x0) / Lv.s, fy = (y - Lv.y0) / Lv.s, i = fx | 0, j = fy | 0, a = fx - i, b = fy - j, o = j * N + i, h = Lv.h;
    return (h[o] * (1 - a) + h[o + 1] * a) * (1 - b) + (h[o + N] * (1 - a) + h[o + N + 1] * a) * b;
  }
}
/** Blackwater's weight at a point of the coast's frame (coast.js stormWeight, inlined for the grids' loops). */
function stormW(x, y) {
  const u = (x - 4000) / 35200, v = (y - 42000) / 29600, r = Math.sqrt(u * u + v * v);
  if (r >= 1) return 0;
  const k = 1 - r;
  return k * k * (3 - 2 * k);
}
/** The body-fixed direction at (x, y) on an anchor's plane (gnomonic): into d. */
export function toBodyDir(A, x, y, d) {
  const R = A.Rm, px = A.n0[0] * R + A.e[0] * x + A.n[0] * y, py = A.n0[1] * R + A.e[1] * x + A.n[1] * y, pz = A.n0[2] * R + A.e[2] * x + A.n[2] * y;
  const l = Math.sqrt(px * px + py * py + pz * pz);
  d[0] = px / l; d[1] = py / l; d[2] = pz / l;
  return d;
}
export { COAST_GRID };
