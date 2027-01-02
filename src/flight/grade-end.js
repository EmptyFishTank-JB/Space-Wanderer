// The color grade and the eye where the walk ends its picture on the card itself (src/walk/walk-card.js: a concourse hall, a cabin with no glass, a fight in a corridor: no flight
// frame, so render-post.js colorGradeOnCard never runs). The same grade (grade.js), eased by the same mix, and the same eye (post-gl.js's two 1 x 1 textures, metered here on the
// walk's byte picture, the exposure taken by the grade pass), on one clock with the flight's end, so walking from a window into a hall turns the colors smoothly.
import { gfx } from '../render/graphics.js';
import { gradeTarget, gradeUniform, GRADE_STRENGTH, GRADE_MIX } from '../render/grade.js';
import { HDR_LOOK } from '../render/hdr-look.js';
import { gradeState, gradePlace } from './grade-context.js';

/** The eye's clock, shared by both frame ends (ms of the page's clock at the last step). */
export const EYE_CLOCK = { t: null };
/** Seconds since the eye's last step, and the clock moved on to now. */
export function eyeDtNow(now = performance.now()) {
  const dt = EYE_CLOCK.t == null ? 0 : Math.max(0, (now - EYE_CLOCK.t) / 1000);
  EYE_CLOCK.t = now;
  return dt;
}
const U = new Float32Array(16);
/** The grade (and the eye's exposure) on the walk's frame F before its palette (quant: one follows). Returns what it did, or null. */
export function gradeWalkEnd(X, C, F, quant) {
  const k = GRADE_STRENGTH[gfx('grade')] ?? 0, ae = gfx('autoExposure') !== false && gfx('tone') === 'filmic' && HDR_LOOK.eye;
  const now = performance.now(), dt = eyeDtNow(now);
  const st = gradeState({ gradeWalk: gradePlace() || 'ship' }), eye = ae ? X.eye(F, dt, true, st.key) : null;
  if (!(k > 0) && !eye) return null;
  const u = gradeUniform(GRADE_MIX.step(gradeTarget(st), now), k, !!eye, U);
  if (u) C.grade(F, u, eye ? eye.tex : null, !quant);
  return { k, eye: !!eye, pass: !!u, walk: st.walk, key: st.key };
}
