// The clip under the water for the water's reflected view (src/flight/water-reflect-view.js, docs/water-reflect/README.md). The reflected view draws the
// ground and the models from the eye mirrored under the water's plane; whatever is under the water (the seabed, a shore's wet slope, a hull's keel, the rocks
// on the floor) must not stand between that eye and what is over the water. The passes that can have such things (the ground's rings, rocks, plants and rock
// shapes: gpu-ground-glsl.js PROJECT; the models: gpu-models-glsl.js) carry one more uniform each, all zeros (nothing clipped) unless the reflected view set it,
// and drop the fragments under the plane. A program's uniform keeps its value, so each draw site calls applyClip(gl, prog, kind) after useProgram: the values
// go up only when they changed since that program last had them (a generation count), so the main view's draws cost a WeakMap lookup and nothing else.
// Importable in Node: nothing runs on load.

/** The clip now: ground (two vec4s: the water's up in the ground's body frame and the offset, then 1 / 2R for the world's curve), models (one vec4: the up in the eye's axes and the offset). */
export const CLIP = { gen: 1, on: false, ground: new Float32Array(8), models: new Float32Array(4) };

/** The reflected view's clip set (ground: 8 numbers, models: 4); applyClip sends them to each program at its next draw. */
export function setClip(ground, models) {
  CLIP.ground.set(ground); CLIP.models.set(models);
  CLIP.on = true; CLIP.gen++;
}
/** Nothing clipped again (the main view's draws): zeros sent to each program that had a clip, at its next draw. */
export function clearClip() {
  if (!CLIP.on) return;
  CLIP.ground.fill(0); CLIP.models.fill(0);
  CLIP.on = false; CLIP.gen++;
}

const seen = new WeakMap();
/** After gl.useProgram(prog): the clip's uniform (uClipP for 'ground', uClipM for 'models') set where this program's is out of date. A program without one is left alone. */
export function applyClip(gl, prog, kind = 'ground') {
  if (!prog) return;
  let s = seen.get(prog);
  if (!s) { s = { gen: 1, loc: gl.getUniformLocation(prog, kind === 'models' ? 'uClipM' : 'uClipP') }; seen.set(prog, s); } // (gen 1: a new program holds zeros, the clip's first state)
  if (s.gen === CLIP.gen) return;
  s.gen = CLIP.gen;
  if (s.loc) gl.uniform4fv(s.loc, kind === 'models' ? CLIP.models : CLIP.ground);
}
