// The card's splashes where hulls meet water (flight only; the races have their own spray: racesession.js): puffs of spray thrown up from a craft coming down on, driving through or heaving in a
// sea, falling back. Kept beside the craft (not saved), stepped with it, handed to the card's smoke pass (render-post.js). No card, no splash. Visual only: nothing in the flight reads it.
import { v3 } from './world3d.js';

const lists = new WeakMap();
/** The most a craft holds. */
export const SPLASH_MAX = 90;
let seq = 0;
const rnd = () => Math.random();
export const splashesOf = (c) => lists.get(c) || [];
/**
 * A burst at a body-fixed direction on a world's sea: speed (m/s) the water was met at, spread (m, the hull's half width); dt given, a steady stream at a rate set by the speed, else a burst.
 */
export function emitSplash(c, body, n, speed, spread, dt = 0) {
  if (speed < 0.6) return;
  let list = lists.get(c);
  if (!list) lists.set(c, (list = []));
  const count = dt ? (rnd() < Math.min(1, speed * dt * 4) ? 2 : 0) : Math.min(24, Math.round(6 + speed * 3));
  const t1 = v3.norm(v3.cross(n, Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), t2 = v3.cross(n, t1);
  for (let i = 0; i < count && list.length < SPLASH_MAX; i++) {
    const a = rnd() * Math.PI * 2, r = (0.4 + rnd() * 0.8) * spread, out = v3.add(v3.mul(t1, Math.cos(a)), v3.mul(t2, Math.sin(a)));
    const up = (0.6 + rnd()) * Math.min(9, speed * 1.2), side = (0.3 + rnd()) * Math.min(5, speed * 0.6);
    list.push({ body: body.id, p: v3.add(v3.mul(n, body.R), v3.mul(out, r / 1000)), v: v3.add(v3.mul(n, up), v3.mul(out, side)), age: 0, life: 0.8 + rnd() * 0.9, r0: 0.25 + rnd() * 0.35 * Math.min(2, spread / 3), seed: (seq = (seq + 0.618) % 1) });
  }
}
export function stepSplash(c, dt) {
  const list = lists.get(c);
  if (!list) return;
  for (let i = list.length - 1; i >= 0; i--) {
    const q = list[i];
    q.age += dt;
    if (q.age > q.life) { list.splice(i, 1); continue; }
    const n = v3.norm(q.p);
    q.v = v3.mul(v3.sub(q.v, v3.mul(n, 9.8 * dt)), Math.exp(-0.6 * dt));
    q.p = v3.add(q.p, v3.mul(q.v, dt / 1000));
  }
}
/** The puffs as the card's smoke takes them: toWorld(p) maps a body-fixed point to the world's. [{ p, r (m), c, dens, seed, k }] */
export function splashPuffs(c, toWorld) {
  return splashesOf(c).map((q) => { const k = q.age / q.life; return { p: toWorld(q), r: q.r0 * (1 + k * 2.5), c: [228, 238, 246], dens: 0.55 * (1 - k) ** 0.8, seed: q.seed, k }; });
}
