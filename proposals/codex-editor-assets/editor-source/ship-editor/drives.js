// Latchwing already describes its hinges, limits and exhausts in the flight renderer.
import {
  DRIVE_PIVOT, driveAngles, exhausts as latchwingExhausts,
} from '../src/ships/latchwing.js';

const radians = Math.PI / 180;
const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
const dot = (a,b) => a.reduce((value,n,i)=>value+n*b[i],0);
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const add = (a,b) => a.map((n,i)=>n+b[i]);
const mul = (a,k) => a.map((n)=>n*k);

function rigidRotation(point,pivot,axis,angle) {
  const v = point.map((value,i)=>value-pivot[i]);
  const c=Math.cos(angle), s=Math.sin(angle);
  return add(pivot,add(mul(v,c),add(mul(cross(axis,v),s),mul(axis,dot(v,axis)*(1-c)))));
}

function mountDirection(point, rotation = [0,0,0]) {
  const unit = [[1,0,0],[0,1,0],[0,0,1]];
  return unit.reduce((value,axis,i)=>rigidRotation(value,[0,0,0],axis,rotation[i]*radians),point);
}

export function pitchPoint(point, pivot, angle) {
  const x = point[0] - pivot[0], z = point[2] - pivot[2];
  const cos = Math.cos(angle), sin = Math.sin(angle);
  return [pivot[0] + x * cos - z * sin, point[1], pivot[2] + x * sin + z * cos];
}

export function vectorTarget({ forward = 0, up = 0, gear = true }) {
  return Math.hypot(forward, up) > .12 ? Math.atan2(up, forward) : gear ? Math.PI / 2 : 0;
}

/** Mirror the flight model's 2.2 rad/s swivel rate. */
export function slew(current, desired, seconds) {
  const step = 2.2 * seconds;
  return wrap(current + clamp(wrap(desired - current), -step, step));
}

export function latchwingDriveGroup(id) {
  if (/^port_engine(?!_link)|^thrust_port/.test(id)) return 'driveP';
  if (/^starboard_engine(?!_link)|^thrust_starboard/.test(id)) return 'driveS';
  return null;
}

export function bindLatchwingDrives(project) {
  project.drives = [
    { id: 'driveP', name: 'Port drive', native: 'latchwing', pivot: [...DRIVE_PIVOT], parts: [] },
    { id: 'driveS', name: 'Starboard drive', native: 'latchwing', pivot: [...DRIVE_PIVOT], parts: [] },
  ];
  for (const part of project.geometry.exterior || []) {
    const group = latchwingDriveGroup(part.id);
    const drive = project.drives.find((entry) => entry.id === group);
    if (drive) drive.parts.push(part.id);
  }
}

export function drivePreview(project, pose) {
  const drives = {}, partGroups = {}, thrust = clamp(Math.hypot(pose.forward, pose.up), 0, 1.3);
  const authored = (project.drives || []).filter((drive) => drive.native === 'latchwing');
  const angles = authored.length ? driveAngles(pose) : {};
  const nativeExhausts = authored.length ? latchwingExhausts(pose) : [];
  const exterior = new Set((project.geometry.exterior || []).map((part) => part.id));
  for (const drive of project.drives || []) {
    const { id, pivot, parts = [], native } = drive;
    if (!Array.isArray(pivot) || pivot.length !== 3 || !pivot.every(Number.isFinite)) continue;
    let angle, exhausts, transform;
    if (native === 'latchwing') {
      angle = angles[id === 'driveP' ? 'P' : 'S'];
      exhausts = nativeExhausts.filter(({ p }) => (p[1] < 0) === (id === 'driveP'));
    } else {
      const min = clamp(Number(drive.minAngle ?? -55), -180, 180);
      const max = clamp(Number(drive.maxAngle ?? 100), min, 180);
      const axis = mountDirection([0,-1,0],drive.mountRotation);
      const fore = mountDirection([1,0,0],drive.mountRotation);
      const up = mountDirection([0,0,1],drive.mountRotation);
      const desired = [Math.cos(pose.vector),0,Math.sin(pose.vector)];
      const local = Math.atan2(dot(desired,up),dot(desired,fore));
      angle = clamp(wrap(local + (drive.rollSign || 0) * .6 * pose.roll), min*radians, max*radians);
      const tip = Array.isArray(drive.exhaust) ? drive.exhaust : add(pivot,mul(fore,-1));
      transform = (point)=>rigidRotation(point,pivot,axis,angle);
      const d = rigidRotation(mul(fore,-1),[0,0,0],axis,angle);
      exhausts = [{ p: transform(tip), d, r: drive.radius || .25 }];
    }
    drives[id] = { group: id, pivot, angle, exhausts, thrust, transform };
    for (const part of parts) if (exterior.has(part)) partGroups[part] = id;
  }
  return { drives, partGroups };
}
