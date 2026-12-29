// Walking inside a .glb interior (the zones of src/models/glb/: the spire's hangars, corridors and concourse to come): a person's feet on the zones'
// col_floor_* / col_ramp_* faces, their body kept out of the col_* solids (src/models/glb/collide.js), stepping up a stair's rise and down a drop of
// up to a meter, never walking off where no floor is (an edge with no floor below is a wall). The place is in the asset's own frame (x fore,
// y starboard, z up, meters), as the Trailglass Beetle's cabin walk is in the rover's (src/flight/roverwalk.js): the camera, the lamps and the saves
// can see an ordinary walker by putting this frame where the asset is. The world is a function of where you are (the zones loaded change as you
// walk: view.js collisionNear). Pure.
import { floorAt, pushWalker } from '../models/glb/collide.js';

export const GLB_WALK = { walk: 1.5, run: 3.2, eye: 1.62, r: 0.28, step: 0.42, height: 1.8, drop: 1.0, fall: 9.8, sub: 0.08 };

export class GlbWalker {
  /** world(): the collision world where the walker is (collide.js collisionWorld); doorOpen(name): whether a door is open. */
  constructor(world, doorOpen = null) { this.world = world; this.doorOpen = doorOpen; this.x = 0; this.y = 0; this.z = 0; this.vz = 0; this.yaw = 0; this.pitch = 0; this.moving = false; this.blocked = 0; }
  /** Stand at a point (a spawn marker's: its p and yaw), on the floor under it. Returns false where there is no floor within 3 m below. */
  place(p, yaw = 0) {
    const W = this.world(), f = floorAt(W, p[0], p[1], p[2] + 0.5, p[2] - 3);
    this.x = p[0]; this.y = p[1]; this.z = f ? f.z : p[2]; this.vz = 0; this.yaw = yaw;
    return !!f;
  }
  get eye() { return [this.x, this.y, this.z + GLB_WALK.eye]; }
  /** Whether (x, y) can be stood on from feet at z: the floor's height there, or null. */
  standAt(W, x, y, z) {
    const f = floorAt(W, x, y, z + GLB_WALK.step, z - GLB_WALK.drop);
    return f ? f.z : null;
  }
  /** Advance by dt: input { fwd, side (-1..1), run, turn (rad/s), look: [dyaw, dpitch] }. Returns { moved (m), blocked }. */
  step(dt, input = {}) {
    const W = this.world();
    if (input.look) { this.yaw += input.look[0]; this.pitch = Math.max(-1.4, Math.min(1.4, this.pitch + input.look[1])); }
    if (input.turn) this.yaw += input.turn * dt;
    this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
    const fwd = input.fwd || 0, side = input.side || 0, mag = Math.hypot(fwd, side);
    this.moving = mag > 0.01;
    let moved = 0, blocked = false;
    if (this.moving) {
      const sp = (input.run ? GLB_WALK.run : GLB_WALK.walk) * Math.min(1, mag) * dt;
      const f = [Math.cos(this.yaw), Math.sin(this.yaw)], r = [-f[1], f[0]]; // (right: +y of the heading, starboard)
      const dx = ((f[0] * fwd + r[0] * side) / mag) * sp, dy = ((f[1] * fwd + r[1] * side) / mag) * sp, n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / GLB_WALK.sub));
      for (let i = 0; i < n; i++) {
        const sx = dx / n, sy = dy / n;
        let ok = false;
        for (const [ax, ay] of [[sx, sy], [sx, 0], [0, sy]]) {
          if (!ax && !ay) continue;
          let nx = this.x + ax, ny = this.y + ay;
          const z = this.standAt(W, nx, ny, this.z);
          if (z == null) continue; // (no floor: an edge, or a wall's foot)
          const p = pushWalker(W, nx, ny, z, GLB_WALK, this.doorOpen);
          if (p.stuck) continue;
          nx += p.dx; ny += p.dy;
          const z2 = this.standAt(W, nx, ny, this.z);
          if (z2 == null) continue;
          moved += Math.hypot(nx - this.x, ny - this.y);
          this.x = nx; this.y = ny;
          if (z2 >= this.z) { this.z = z2; this.vz = 0; } // (lower: the fall below takes it down)
          ok = true; break;
        }
        if (!ok) blocked = true;
      }
    }
    // down onto a lower floor (a step down, a ramp): fall, quickly
    const g = this.standAt(W, this.x, this.y, this.z);
    if (g != null && g < this.z) { this.vz += GLB_WALK.fall * dt; this.z = Math.max(g, this.z - this.vz * dt); if (this.z === g) this.vz = 0; }
    else if (g != null) { this.z = g; this.vz = 0; }
    this.blocked = blocked ? this.blocked + 1 : 0;
    return { moved, blocked };
  }
}
