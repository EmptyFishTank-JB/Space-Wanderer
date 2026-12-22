// THE CPU HEIGHT SAMPLER (docs/terrain/contract.md): the one place collision, landing, the rocks and whatever is placed on a world ask how high the ground is. It is relief() (world3d.js), the
// reference; the unified terrain's height pass (gpu-terrain-glsl.js) and its JS twin (gpu-terrain-ref.js) are held to it by tests/terrain-parity.test.mjs and tools/terrain-gpu-check.mjs. Pure.
import { relief, wetAt, v3 } from './world3d.js';

/** The ground's height (km over the world's radius, settlements' flats in) at a body-fixed unit direction n; the sea's level where it is sea. */
export const heightAt = (body, n) => relief(body, n);
/** Whether a body-fixed direction is open sea. */
export const seaAt = (body, n) => wetAt(body, n);
/** The ground's upward normal (body-fixed unit) at n, from heights stepM apart (the same three samples at any level of detail). */
export function groundNormal(body, n, stepM = 1, h0 = relief(body, n)) {
  const t1 = v3.norm(v3.cross(n, Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), t2 = v3.cross(n, t1), e = stepM / 1000 / body.R;
  const at = (t) => { const d = v3.norm([n[0] + t[0] * e, n[1] + t[1] * e, n[2] + t[2] * e]); return v3.mul(d, body.R + relief(body, d)); };
  const p0 = v3.mul(n, body.R + h0), a = v3.sub(at(t1), p0), b = v3.sub(at(t2), p0), m = v3.norm(v3.cross(a, b));
  return v3.dot(m, n) < 0 ? v3.mul(m, -1) : m;
}
