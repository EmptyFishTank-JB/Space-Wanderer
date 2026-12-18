// A person as a handful of boxes (an upgrade from the first city life's four): two legs, a torso, two arms, a head with hair, and a thing in the hand or on the back. Poses are a few
// numbers each (how high the hips are, how far the legs and arms swing, whether the forearm is raised), so a figure sits, stands to eat, queues, walks, jogs, talks, smokes, crouches to
// pick up litter, carries a box or rests on the grass, from the same ten boxes. Pure: it only calls `B.part(x, y, z, yaw, ox, oy, oz, sx, sy, sz, color, glow, kind)` (life.js's Boxes).
// At 320 x 180 a person is a few pixels tall: the silhouette (seated, upright, bent, a dog beside) and one lit thing (a phone, a cigarette, a cup) are what carry.
const rgb = (r, g, b) => [r / 255, g / 255, b / 255];
export const SKIN = [rgb(255, 214, 178), rgb(224, 172, 128), rgb(168, 112, 76), rgb(112, 74, 50), rgb(206, 224, 236), rgb(236, 190, 150)];
export const CLOTHES = [rgb(70, 80, 100), rgb(160, 60, 70), rgb(70, 130, 110), rgb(210, 190, 90), rgb(220, 220, 224), rgb(52, 52, 60), rgb(150, 100, 170), rgb(220, 120, 60), rgb(60, 110, 170), rgb(190, 90, 130)];
export const TROUSERS = [rgb(40, 44, 56), rgb(70, 74, 90), rgb(110, 96, 78), rgb(30, 30, 34), rgb(84, 100, 120), rgb(120, 62, 56)];
export const HAIR = [rgb(24, 20, 20), rgb(70, 46, 30), rgb(150, 110, 60), rgb(200, 190, 170), rgb(150, 60, 50), rgb(60, 140, 200), rgb(210, 70, 150)];
export const HIVIS = rgb(255, 150, 20);
const UMB = [rgb(200, 40, 70), rgb(40, 60, 130), rgb(30, 30, 36), rgb(230, 190, 50), rgb(40, 130, 120), rgb(150, 70, 170), rgb(230, 230, 236)], DARK_POLE = rgb(30, 30, 34);
const FOOD = rgb(255, 190, 90), CUP = rgb(240, 240, 235), PHONE = rgb(120, 220, 255), EMBER = rgb(255, 120, 40), BOX = rgb(190, 150, 100), BAG = [rgb(90, 60, 40), rgb(40, 60, 90), rgb(120, 40, 50)];
const hh = (a, b = 0) => { let h = (Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** The poses a figure takes (the first is the default). */
export const POSES = ['stand', 'walk', 'sit', 'eat', 'queue', 'talk', 'jog', 'smoke', 'lawn', 'clean', 'carry', 'drop', 'tend'];
/** Boxes a figure takes (at most): for the caps and the tests. */
export const FIGURE_BOXES = 19; // (with an umbrella: a pole and two layers of canopy)
/**
 * One figure: { x, y, z (feet), yaw (facing: forward is (cos yaw, sin yaw)), pose, phase (radians: the walk or the gesture cycle), id (the look), vest, scale (0..1 shrinks into a door), item (override the hand's) }.
 * Returns the number of boxes written.
 */
export function emitFigure(B, f) {
  const { x, y, z, yaw, id } = f, pose = f.pose || 'stand', ph = f.phase || 0, vest = !!f.vest, sc = f.scale ?? 1;
  const n0 = B.n;
  const cl = vest ? HIVIS : CLOTHES[(hh(id, 1) * CLOTHES.length) | 0], lg = TROUSERS[(hh(id, 2) * TROUSERS.length) | 0], sk = SKIN[(hh(id, 3) * SKIN.length) | 0], hr = HAIR[(hh(id, 4) * HAIR.length) | 0];
  const tall = (0.93 + 0.14 * hh(id, 5)) * sc, w = 0.9 + 0.2 * hh(id, 6), item = f.item || (hh(id, 7) < 0.3 ? 'bag' : null);
  const P = (ox, oy, oz, sx, sy, sz, c, g = 0, k = 0) => B.part(x, y, z, yaw, ox * tall, oy * tall * w, oz * tall, sx * tall, sy * tall * w, sz * tall, c, g, k);
  let hip = 0.82, legA = 0, armA = 0, armR = 0, armL = 0, lean = 0, bob = 0, seat = false, ground = false, crouch = false, mouth = false, headX = 0.02;
  switch (pose) {
    case 'walk': legA = Math.sin(ph) * 0.27; armA = -legA * 0.9; bob = Math.abs(Math.sin(ph)) * 0.035; break;
    case 'jog': legA = Math.sin(ph) * 0.4; armA = -legA * 1.2; bob = Math.abs(Math.sin(ph)) * 0.09; lean = 0.08; break;
    case 'sit': seat = true; hip = 0.46; break;
    case 'lawn': ground = true; hip = 0.12; break;
    case 'eat': armR = 2; bob = Math.sin(ph * 0.7) * 0.01; headX = 0.05 + 0.03 * Math.max(0, Math.sin(ph * 0.7)); break;
    case 'queue': armR = hh(id, 8) < 0.45 ? 3 : 0; bob = Math.sin(ph * 0.4) * 0.008; legA = Math.sin(ph * 0.25 + id) * 0.03; break;
    case 'talk': armR = Math.sin(ph * 1.7 + id) > 0.3 ? 1 : 0; armL = Math.sin(ph * 1.3 + id * 2) > 0.7 ? 1 : 0; bob = Math.sin(ph * 0.9 + id) * 0.01; break;
    case 'smoke': armR = Math.sin(ph * 0.5) > -0.2 ? 4 : 0; break;
    case 'clean': crouch = true; hip = 0.56; lean = 0.28; armA = 0.3 * Math.sin(ph * 1.2); break;
    case 'carry': legA = Math.sin(ph) * 0.2; armR = 5; armL = 5; bob = Math.abs(Math.sin(ph)) * 0.025; break;
    case 'drop': armR = 1; break;
    case 'tend': armR = Math.sin(ph * 0.8) > 0 ? 1 : 0; armL = Math.sin(ph * 0.6 + 1) > 0.5 ? 1 : 0; bob = Math.sin(ph * 0.5) * 0.01; break;
    default: bob = Math.sin(ph * 0.3 + id) * 0.006;
  }
  // legs
  if (seat) { // thighs forward, shins down
    for (const s of [-1, 1]) { P(0.22, s * 0.1, 0.4, 0.46, 0.17, 0.16, lg); P(0.43, s * 0.1, 0, 0.16, 0.16, 0.42, lg); }
  } else if (ground) { // sitting on the grass: legs out in front
    for (const s of [-1, 1]) P(0.24, s * 0.12 + (s * 0.05 * hh(id, 9)), 0.02, 0.5, 0.17, 0.14, lg);
  } else if (crouch) {
    for (const s of [-1, 1]) { P(0.16, s * 0.11, 0.28, 0.3, 0.17, 0.2, lg); P(0.24, s * 0.11, 0, 0.17, 0.17, 0.3, lg); }
  } else { P(legA, 0.1, 0, 0.2, 0.17, hip, lg); P(-legA, -0.1, 0, 0.2, 0.17, hip, lg); }
  // torso, head, hair
  const lx = lean + (ground ? 0.04 : 0), ty = bob;
  const torsoH = ground ? 0.5 : 0.6;
  P(lx * 0.5, 0, hip + ty, 0.26, 0.46, torsoH, cl, vest ? 0.25 : 0);
  const headZ = hip + torsoH + 0.02 + ty;
  P(headX + lx, 0, headZ, 0.22, 0.22, 0.24, sk);
  P(headX + lx - 0.01, 0, headZ + 0.2, 0.24, 0.24, 0.08, hr);
  // arms: hanging (swinging), forward (talking, working), to the mouth (eating, smoking), holding a phone, carrying a box
  const shoulder = hip + torsoH - 0.06 + ty;
  const arm = (s, mode) => {
    if (mode === 0) { P(armA * s * 0.9, s * 0.29, shoulder - 0.5, 0.12, 0.12, 0.52, cl); return; }
    if (mode === 5) { P(0.16, s * 0.2, shoulder - 0.34, 0.3, 0.12, 0.12, cl); return; }
    P(0.02, s * 0.29, shoulder - 0.3, 0.12, 0.12, 0.32, cl); // the upper arm
    if (mode === 1) P(0.24, s * 0.28, shoulder - 0.3, 0.3, 0.1, 0.1, sk); // the forearm out
    else if (mode === 2) { P(0.14, s * 0.2, shoulder - 0.3, 0.12, 0.1, 0.1, sk); P(0.17, s * 0.12, shoulder - 0.12, 0.1, 0.1, 0.14, sk); P(0.2, s * 0.1, shoulder + 0.02, 0.12, 0.1, 0.1, FOOD, 0.35); }
    else if (mode === 3) { P(0.2, s * 0.22, shoulder - 0.28, 0.24, 0.1, 0.1, sk); P(0.34, s * 0.2, shoulder - 0.3, 0.12, 0.1, 0.16, PHONE, 1.5); }
    else if (mode === 4) { P(0.14, s * 0.2, shoulder - 0.32, 0.12, 0.1, 0.1, sk); P(0.16, s * 0.12, shoulder - 0.1, 0.1, 0.1, 0.14, sk); P(0.22, s * 0.1, shoulder + 0.03, 0.06, 0.05, 0.05, EMBER, 3.2, 2); }
  };
  arm(1, armR); arm(-1, armL);
  if (item === 'bag' && pose !== 'sit' && pose !== 'lawn') P(-0.08, 0.3, hip - 0.1, 0.1, 0.12, 0.3, BAG[(hh(id, 10) * BAG.length) | 0]);
  if (f.umbrella && pose !== 'lawn') { // an umbrella held over the head: a pole in the hand, a flat canopy and a smaller crown
    const uc = UMB[(hh(id, 12) * UMB.length) | 0], top = hip + torsoH + 0.62 + ty;
    P(0.12, 0.3, hip + 0.1 + ty, 0.03, 0.03, top - hip - 0.1 - ty, DARK_POLE);
    P(0.1, 0.3, top, 0.92, 0.92, 0.04, uc); P(0.1, 0.3, top + 0.04, 0.5, 0.5, 0.05, uc);
  }
  if (pose === 'carry') P(0.34, 0, hip + 0.18 + ty, 0.34, 0.4, 0.26, BOX);
  if (pose === 'eat' && armR === 2 && hh(id, 11) < 0.4) P(0.2, -0.28, shoulder - 0.4, 0.1, 0.1, 0.14, CUP, 0.1);
  void mouth; void ground;
  return B.n - n0;
}
