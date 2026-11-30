// A people drawn from its own concept sheet rather than from parts: the
// sheet's front, side and rear figures (src/aliens/sheets/, lifted off the
// sheet by tools/sheet2sprite.py) as the pictures themselves, one art pixel a
// texel. The sides are the sheet's side and its mirror; the four between
// (front-left, back-left and theirs on the right) are made from the three,
// row by row, as the figure would turn: each row a section through the body
// (as wide as the front shows it, as deep as the side does), turned an eighth
// of a turn, and each column of it taken from whichever of the three sees
// that part of the body most squarely. The stride: the body bobs, and the legs
// below the hips step (front and back: one side, then the other; from the
// side, swinging). Colors: the sheet's own for the clan and the skin it
// shows, the rest in their place (the palette's tabard and skin colors scaled
// to the individual's). Pure: no DOM.

const VIEWS = 8, POSES = 5;
const pack = (c) => ((255 << 24) | (Math.max(0, Math.min(255, c[2] | 0)) << 16) | (Math.max(0, Math.min(255, c[1] | 0)) << 8) | Math.max(0, Math.min(255, c[0] | 0))) >>> 0;

/** A view of the sheet as palette indexes: { w, h, px: Int16Array (-1 clear), left/right per row (the silhouette) }. */
function decode(sheet, v) {
  const { w, h, rows } = v, px = new Int16Array(w * h).fill(-1), A = sheet.alphabet;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const ch = rows[y][x]; if (ch !== '.') px[y * w + x] = A.indexOf(ch); }
  return { w, h, px };
}
const mirror = (im) => { const out = new Int16Array(im.px.length); for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) out[y * im.w + x] = im.px[y * im.w + (im.w - 1 - x)]; return { w: im.w, h: im.h, px: out }; };

/** Each row's extent about the figure's axis: the axis (the median of the rows' middles) and each row's half-width from it. */
function extents(im) {
  const mids = [], half = new Float32Array(im.h);
  for (let y = 0; y < im.h; y++) {
    let l = -1, r = -1;
    for (let x = 0; x < im.w; x++) if (im.px[y * im.w + x] >= 0) { if (l < 0) l = x; r = x; }
    if (l >= 0) mids.push((l + r + 1) / 2);
  }
  mids.sort((a, b) => a - b);
  const c = mids.length ? mids[mids.length >> 1] : im.w / 2;
  for (let y = 0; y < im.h; y++) {
    let m = 0;
    for (let x = 0; x < im.w; x++) if (im.px[y * im.w + x] >= 0) m = Math.max(m, Math.abs(x + 0.5 - c));
    half[y] = m;
  }
  // a little smoothing down the rows, so a section doesn't jump from one to the next
  const sm = Float32Array.from(half, (v, y) => Math.max(v, (half[y - 1] || 0) * 0.85, (half[y + 1] || 0) * 0.85));
  return { c, half: sm };
}

/**
 * The quarter view: the figure turned by phi (rad) from the front toward its left (pi/4 front-left, 3pi/4 back-left).
 * A row's section is an ellipse R wide (the front's) and D deep (the side's); a point on it at angle t (0 its front,
 * pi/2 its left, pi its back) lands at x = R sin t cos phi - D cos t sin phi, seen where cos(t - phi) > 0. Its color:
 * from the front (t near 0), the side (near pi/2) or the back (near pi), whichever's nearest.
 */
function quarter(F, S, B, phi, W, H, mode = 'hybrid') {
  const eF = extents(F), eS = extents(S), eB = extents(B), out = new Int16Array(W * H).fill(-1), cx = W / 2;
  const at = (im, x, y) => (x >= 0 && x < im.w && y >= 0 && y < im.h ? im.px[y * im.w + x] : -1);
  const N = 240, headRows = H - Math.round(F.h * 0.7); // (the shoulders: about three tenths of the way down)
  for (let y = 0; y < H; y++) {
    const yF = y - (H - F.h), yS = y - (H - S.h), yB = y - (H - B.h);
    const R = Math.max(yF >= 0 && yF < F.h ? eF.half[yF] : 0, yB >= 0 && yB < B.h ? eB.half[yB] : 0), D = yS >= 0 && yS < S.h ? eS.half[yS] : 0;
    if (R <= 0 && D <= 0) continue;
    // the visible half of the section, sampled finely, each sample's screen column and its source
    let best = new Float32Array(W).fill(1e9);
    for (let i = 0; i <= N; i++) {
      const t = phi - Math.PI / 2 + (Math.PI * i) / N;
      const x = R * Math.sin(t) * Math.cos(phi) - D * Math.cos(t) * Math.sin(phi);
      const col = Math.floor(cx + x);
      if (col < 0 || col >= W) continue;
      // the source that sees this part of the body most squarely
      const tt = ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      const dFront = Math.min(tt, 2 * Math.PI - tt), dSide = Math.abs(tt - Math.PI / 2), dBack = Math.abs(tt - Math.PI);
      let v;
      // (hybrid: the head, above the shoulders, from all three, so it turns its snout; the body below wrapped from one)
      if (mode === 'single' || (mode === 'hybrid' && y >= headRows)) {
        // from the one picture nearest the turn, wrapped round its own section (the front for the front quarters, the back for the back's)
        const back = phi > Math.PI / 2, s0 = Math.max(-1, Math.min(1, Math.sin(t)));
        if (back ? Math.cos(t) > 0.02 : Math.cos(t) < -0.02) continue;
        v = back ? at(B, Math.floor(eB.c - eB.half[yB] * s0), yB) : at(F, Math.floor(eF.c + eF.half[yF] * s0), yF);
      } else if (dFront <= dSide && dFront <= dBack) v = at(F, Math.floor(eF.c + eF.half[yF] * Math.sin(t)), yF);
      else if (dSide <= dBack) v = at(S, Math.floor(eS.c - eS.half[yS] * Math.cos(t)), yS);
      else v = at(B, Math.floor(eB.c - eB.half[yB] * Math.sin(t)), yB);
      // (of the samples landing on a column, the one facing the eye most: nearest the turn's own angle)
      const facing = Math.abs(Math.atan2(Math.sin(t - phi), Math.cos(t - phi)));
      if (v >= 0 && facing < best[col]) { best[col] = facing; out[y * W + col] = v; }
    }
  }
  // fill the gaps the sampling left inside a row (two texels at most), and a texel missing between the rows above and below
  for (let y = 0; y < H; y++) for (let x = 1; x < W - 2; x++) {
    const k = y * W + x;
    if (out[k] >= 0 || out[k - 1] < 0) continue;
    if (out[k + 1] >= 0) out[k] = out[k - 1];
    else if (out[k + 2] >= 0) { out[k] = out[k - 1]; out[k + 1] = out[k + 2]; }
  }
  for (let y = 1; y < H - 1; y++) for (let x = 0; x < W; x++) { const k = y * W + x; if (out[k] < 0 && out[k - W] >= 0 && out[k + W] >= 0) out[k] = out[k - W]; }
  return { w: W, h: H, px: out };
}

/** On a canvas of W × H, bottom and axis aligned. */
function place(im, W, H) {
  const e = extents(im), out = new Int16Array(W * H).fill(-1), dx = Math.round(W / 2 - e.c), dy = H - im.h;
  for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) { const v = im.px[y * im.w + x], X = x + dx; if (v >= 0 && X >= 0 && X < W) out[(y + dy) * W + X] = v; }
  return { w: W, h: H, px: out };
}

const built = new Map();
/** The sheet's eight views, standing: [view] → { w, h, px }. Built once per sheet. */
export function sheetViews(sheet, mode = 'hybrid') {
  let v = built.get(`${sheet.id}:${mode}`);
  if (v) return v;
  const F = decode(sheet, sheet.views.front), S = decode(sheet, sheet.views.side), B = decode(sheet, sheet.views.back);
  const H = Math.max(F.h, S.h, B.h) + 2;
  const W0 = Math.max(F.w, S.w, B.w), W = Math.ceil((W0 + 8) / 2) * 2;
  const front = place(F, W, H), back = place(B, W, H), left = place(S, W, H);
  const fl = quarter(F, S, B, Math.PI / 4, W, H, mode), bl = quarter(F, S, B, (3 * Math.PI) / 4, W, H, mode);
  // 0 front, 1 front-left, 2 its left, 3 back-left, 4 back, 5 back-right, 6 its right, 7 front-right
  v = [front, fl, left, bl, back, mirror(bl), mirror(left), mirror(fl)];
  built.set(`${sheet.id}:${mode}`, v);
  return v;
}
/** The picture's size: every view the same. */
export function sheetSize(sheet) { const v = sheetViews(sheet)[0]; return { w: v.w, h: v.h }; }

/** A stride's pose of a view: the body up a texel as the legs pass, the legs below the hips stepping. */
function posed(im, view, pose, hipRow) {
  if (!pose) return im.px;
  // (frames 1 and 3: the legs passing, the body at the top of the step; 2 and 4: a stride either way, the body down)
  const { w, h } = im, out = new Int16Array(w * h).fill(-1), ph = ((pose - 1) * Math.PI) / 2, bob = 1 - Math.round(Math.abs(Math.sin(ph)));
  const side = view === 2 || view === 6, quarterV = view % 2 === 1, dir = view === 2 || view === 1 || view === 3 ? -1 : 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = im.px[y * w + x];
    if (v < 0) continue;
    let X = x, Y = y - bob;
    if (y >= hipRow) {
      const k = (y - hipRow) / Math.max(1, h - hipRow); // 0 at the hips, 1 at the feet
      if (side || quarterV) X = x + Math.round(Math.sin(ph) * 3 * k * dir * (x < w / 2 ? 1 : -1) * (side ? 1 : 0.6)); // the legs swinging apart and back
      else Y = y - bob - (x < w / 2 ? Math.round(Math.max(0, Math.sin(ph)) * 2 * k) : Math.round(Math.max(0, -Math.sin(ph)) * 2 * k)); // one foot up, then the other
    }
    if (X >= 0 && X < w && Y >= 0 && Y < h) out[Y * w + X] = v;
  }
  return out;
}

const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
/**
 * The individual's palette: the sheet's, with its groups in their colors. k: { [group]: { to } | { scale } }: `to`, the
 * group's colors become that color, each as light against it as it was against the group's own average (its shading
 * kept); `scale`, a tint, channel by channel. No entry for a group: the sheet's own colors, exactly as drawn.
 */
function paletteFor(sheet, k) {
  const byMat = {};
  for (const [m, ids] of Object.entries(sheet.groups)) for (const i of ids) byMat[i] = m;
  return sheet.palette.map((c, i) => {
    const s = byMat[i] && k[byMat[i]];
    if (!s) return pack(c);
    if (s.scale) return pack([c[0] * s.scale[0], c[1] * s.scale[1], c[2] * s.scale[2]]);
    const w = lum(c) / Math.max(1, lum(sheet.means[byMat[i]]));
    return pack([s.to[0] * w, s.to[1] * w, s.to[2] * w]);
  });
}

/** One picture of an individual drawn from a sheet: { w, h, data, wrap: false, ppm }. k: their colors (paletteFor); tall: their height (m). */
export function sheetSprite(sheet, view, pose, k = {}, tall = sheet.height) {
  const views = sheetViews(sheet), im = views[((view % VIEWS) + VIEWS) % VIEWS];
  const pal = paletteFor(sheet, k), hip = Math.round(im.h - sheet.tall * 0.47);
  const px = posed(im, view, Math.max(0, Math.min(POSES - 1, pose)), hip), data = new Uint32Array(im.w * im.h);
  for (let i = 0; i < px.length; i++) if (px[i] >= 0) data[i] = pal[px[i]];
  // texels a meter: the sheet's figure is as tall as they are
  return { w: im.w, h: im.h, data, wrap: false, ppm: sheet.tall / tall };
}
