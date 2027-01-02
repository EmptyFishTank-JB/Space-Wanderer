// The card's lightning rows' second half (docs/lightning/README.md "The channel as a ribbon"): lightning3d.js packFlashes and tle3d.js packTles write each piece of a channel
// as 8 floats (a (camera m), half-width (m), b, light at b); beside those rows this keeps three more vec4s a row, in planes (one plane a texture row, gpu-lightning-draw.js):
//   plane 0: the point before a (camera m: the previous piece's start; a itself where the piece starts a chain), the light at a
//   plane 1: the point after b (the next piece's end; b itself where it ends one), its warmth (0 a fresh stroke's white-blue, 1 the cooling channel's orange-red)
//   plane 2: the half-width at b (m), 0, 0, 0
// With the pieces before and after, the card cuts each piece at the bisector of its joints, so the pieces of a channel tile it with no overlap: added light no longer doubles
// at a kink (the owner's "little bright dots" where the lightning changes direction, each then a glare cross). Importable in Node.

const planes = new WeakMap();
/** The side rows kept for a row array `data` (8 floats a row): 3 planes of cap x 4 floats, cap the rows data holds. Made once per array. */
export function extOf(data) {
  let E = planes.get(data);
  if (!E) { E = new Float32Array(3 * 4 * Math.floor(data.length / 8)); planes.set(data, E); }
  return E;
}
/** The row count a plane holds (the plane's stride, in rows). */
export const capOf = (data) => Math.floor(data.length / 8);

/** Row r's own side values: light at a, warmth, half-width at b (its neighbors are linkRows'). */
export function setRowExt(data, r, La, warm, hwB) {
  const E = extOf(data), cap = capOf(data), o = r * 4;
  E[o + 3] = La;
  E[cap * 4 + o + 3] = warm;
  E[2 * cap * 4 + o] = hwB; E[2 * cap * 4 + o + 1] = 0; E[2 * cap * 4 + o + 2] = 0; E[2 * cap * 4 + o + 3] = 0;
}

/**
 * The rows from..to-1 linked into chains: a row whose a is, to the bit, the row before's b continues it (the writers lay each chain's pieces in order, sharing the joint's
 * very numbers); otherwise it starts one (its point before is its own a), and likewise at its end. Returns how many joints it found.
 */
export function linkRows(data, from, to) {
  const E = extOf(data), cap = capOf(data), P1 = cap * 4;
  let joints = 0;
  for (let r = from; r < to; r++) {
    const o = r * 8, e = r * 4;
    const back = r > from && data[o - 4] === data[o] && data[o - 3] === data[o + 1] && data[o - 2] === data[o + 2];
    const on = r + 1 < to && data[o + 8] === data[o + 4] && data[o + 9] === data[o + 5] && data[o + 10] === data[o + 6];
    const p = back ? o - 8 : o, q = on ? o + 12 : o + 4;
    E[e] = data[p]; E[e + 1] = data[p + 1]; E[e + 2] = data[p + 2];
    E[P1 + e] = data[q]; E[P1 + e + 1] = data[q + 1]; E[P1 + e + 2] = data[q + 2];
    if (on) joints++;
  }
  return joints;
}
