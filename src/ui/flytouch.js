// Touch controls for flying, on a touch screen with no controller: a stick on the left (forward and back move the
// throttle and leave it where it is, sideways rolls), an aim pad on the right (drag from where you touch: the farther,
// the harder it pitches and yaws, back to level when you let go), and the ship's buttons. They show only while flying
// (walking has its own); a panel's own taps still work over them. The pilot reads `fly` each frame.
const CSS = `
.fly-touch { position: fixed; inset: 0; pointer-events: none; z-index: 10; display: none; font: 11px ui-monospace, Menlo, Consolas, monospace; }
body.flying.touch .fly-touch { display: block; }
body.flying.touch.gamepad .fly-touch, body.flying.touch.panel-up .fly-touch { display: none; }
body.flying .walk-touch { display: none !important; }
.fly-touch .stick { position: absolute; left: 18px; bottom: 18px; width: 120px; height: 120px; border-radius: 50%; border: 1px solid rgba(255, 190, 110, 0.4); background: rgba(0, 0, 0, 0.25); pointer-events: auto; touch-action: none; }
.fly-touch .knob { position: absolute; left: 40px; top: 40px; width: 40px; height: 40px; border-radius: 50%; background: rgba(255, 190, 110, 0.35); }
.fly-touch .stick .lab { position: absolute; left: 0; right: 0; top: -16px; text-align: center; color: rgba(255, 210, 160, 0.7); }
.fly-touch .aim { position: absolute; right: 0; top: 0; width: 50%; height: 62%; pointer-events: auto; touch-action: none; }
.fly-touch .ring { position: absolute; width: 90px; height: 90px; margin: -45px 0 0 -45px; border-radius: 50%; border: 1px solid rgba(150, 240, 190, 0.4); display: none; }
.fly-touch .dot { position: absolute; width: 16px; height: 16px; margin: -8px 0 0 -8px; border-radius: 50%; background: rgba(150, 240, 190, 0.5); display: none; }
.fly-touch .btns { position: absolute; right: 8px; bottom: 8px; display: grid; grid-template-columns: repeat(4, 44px); gap: 4px; pointer-events: auto; opacity: 0.85; }
.fly-touch button { all: unset; text-align: center; padding: 8px 0; font-size: 10px; color: rgba(230, 240, 235, 0.9); border: 1px solid rgba(150, 240, 190, 0.35); background: rgba(0, 0, 0, 0.45); border-radius: 6px; touch-action: none; }
.fly-touch button.fire { border-color: rgba(255, 110, 90, 0.6); color: rgba(255, 170, 150, 0.95); }
.fly-touch button.on { background: rgba(150, 240, 190, 0.25); }
`;
/** The buttons: [label, command (or 'fire', held), class]. */
export const FLY_BUTTONS = [
  ['FIRE', 'fire', 'fire'], ['BOOST', 'boost'], ['TARGET', 'ahead'], ['NEXT', 'next'],
  ['JUMP', 'jump'], ['SC', 'sconly'], ['DOCK', 'dock'], ['GEAR', 'gear'],
  ['HARDPT', 'hardpoints'], ['NAV', 'nav'], ['MAP', 'galaxy'], ['SYS', 'sysmap'],
  ['VIEW', 'view'], ['STOP', 'stop'], ['SHIP', 'right'], ['PAUSE', 'pause'],
];
/** The stick's reach: a touch this far from its middle (px) is all the way over. */
const REACH = 50, AIM_REACH = 45;
/** Where a touch is on a stick, as -1..1 each way, held to the round. */
export function stickValue(dx, dy, reach = REACH) {
  let x = dx / reach, y = dy / reach;
  const l = Math.hypot(x, y);
  if (l > 1) { x /= l; y /= l; }
  return [x, y];
}
/**
 * Build the controls (once) and hand back their state: { fly: { thr (-1..1: up the stick, the throttle rising),
 * roll, aim: [yaw, pitch] (-1..1), fire } }. onCommand(name) runs a button's command.
 */
export function flyTouch(onCommand) {
  if (typeof document === 'undefined') return { fly: { thr: 0, roll: 0, aim: [0, 0], fire: false } };
  const fly = { thr: 0, roll: 0, aim: [0, 0], fire: false };
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const el = document.createElement('div');
  el.className = 'fly-touch';
  el.innerHTML = `<div class="aim"><div class="ring"></div><div class="dot"></div></div><div class="stick"><div class="lab">THROTTLE · ROLL</div><div class="knob"></div></div><div class="btns">${FLY_BUTTONS.map(([l, c, k]) => `<button data-c="${c}" class="${k || ''}">${l}</button>`).join('')}</div>`;
  document.body.appendChild(el);
  if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
  // the left stick
  const stick = el.querySelector('.stick'), knob = el.querySelector('.knob');
  const stickAt = (e) => { const r = stick.getBoundingClientRect(), [x, y] = stickValue(e.clientX - r.left - 60, e.clientY - r.top - 60); fly.thr = -y; fly.roll = x; knob.style.left = `${40 + x * 40}px`; knob.style.top = `${40 + y * 40}px`; };
  const stickOff = () => { fly.thr = 0; fly.roll = 0; knob.style.left = '40px'; knob.style.top = '40px'; };
  stick.addEventListener('pointerdown', (e) => { stick.setPointerCapture(e.pointerId); stickAt(e); });
  stick.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'touch') stickAt(e); });
  stick.addEventListener('pointerup', stickOff); stick.addEventListener('pointercancel', stickOff);
  // the aim pad: a stick that appears where you touch
  const aim = el.querySelector('.aim'), ring = el.querySelector('.ring'), dot = el.querySelector('.dot');
  let o = null;
  const show = (on) => { ring.style.display = dot.style.display = on ? 'block' : 'none'; };
  aim.addEventListener('pointerdown', (e) => { aim.setPointerCapture(e.pointerId); const r = aim.getBoundingClientRect(); o = [e.clientX - r.left, e.clientY - r.top]; ring.style.left = dot.style.left = `${o[0]}px`; ring.style.top = dot.style.top = `${o[1]}px`; show(true); });
  aim.addEventListener('pointermove', (e) => { if (!o) return; const r = aim.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, [vx, vy] = stickValue(x - o[0], y - o[1], AIM_REACH); fly.aim = [vx, -vy]; dot.style.left = `${o[0] + vx * AIM_REACH}px`; dot.style.top = `${o[1] + vy * AIM_REACH}px`; });
  const aimOff = () => { o = null; fly.aim = [0, 0]; show(false); };
  aim.addEventListener('pointerup', aimOff); aim.addEventListener('pointercancel', aimOff);
  // the buttons: fire held, the rest a tap
  el.querySelectorAll('button').forEach((b) => {
    const c = b.dataset.c;
    if (c === 'fire') {
      b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); fly.fire = true; b.classList.add('on'); });
      const off = () => { fly.fire = false; b.classList.remove('on'); };
      b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off);
    } else b.addEventListener('pointerdown', (e) => { e.preventDefault(); onCommand(c); });
  });
  return { fly };
}
