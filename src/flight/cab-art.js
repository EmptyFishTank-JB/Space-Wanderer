// The cab's 2D art that is not the rover's (src/flight/rover-cab.js is that): the helmet's visor and the struts and dash of a craft with no modeled cockpit, drawn on a 2D context at the game's native 320 x 180. They are drawn
// on the page's canvas after the frame, or (GPU stage 5g: src/flight/gpu-last.js) on a recorder whose ops the graphics card lays inside the frame. Pure: no DOM.

/** The helmet's visor: its rim dark round the edge, a glint, the suit's lamp. fw, fh: the picture (320 x 180). */
export function visorArt(ctx, fw = 320, fh = 180) {
  ctx.save();
  ctx.fillStyle = 'rgba(8,10,12,0.92)';
  ctx.beginPath(); ctx.rect(0, 0, fw, fh);
  if (ctx.roundRect) ctx.roundRect(10, 8, fw - 20, fh - 16, 34); else ctx.rect(10, 8, fw - 20, fh - 16);
  ctx.fill('evenodd');
  ctx.strokeStyle = 'rgba(120,140,150,0.35)'; ctx.lineWidth = 1;
  ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(10.5, 8.5, fw - 21, fh - 17, 34); else ctx.rect(10.5, 8.5, fw - 21, fh - 17); ctx.stroke();
  ctx.fillStyle = 'rgba(200,230,255,0.05)'; ctx.beginPath(); ctx.ellipse(70, 34, 40, 10, -0.3, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
/** Struts and dash for the skiff and ships without a modeled cockpit. */
export function strutsArt(ctx, kind) {
  ctx.fillStyle = 'rgba(30,32,36,0.95)';
  if (kind === 'skiff') {
    ctx.beginPath(); ctx.moveTo(0, 180); ctx.lineTo(0, 150); ctx.lineTo(90, 142); ctx.lineTo(160, 146); ctx.lineTo(230, 142); ctx.lineTo(320, 150); ctx.lineTo(320, 180); ctx.fill();
    ctx.fillRect(0, 0, 320, 8);
    ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(30, 8); ctx.lineTo(8, 150); ctx.lineTo(0, 150); ctx.fill();
    ctx.beginPath(); ctx.moveTo(320, 8); ctx.lineTo(290, 8); ctx.lineTo(312, 150); ctx.lineTo(320, 150); ctx.fill();
  } else {
    ctx.fillRect(0, 150, 320, 30); ctx.fillRect(0, 0, 320, 14); ctx.fillRect(0, 0, 14, 180); ctx.fillRect(306, 0, 14, 180);
    ctx.fillStyle = 'rgba(60,64,70,0.95)'; ctx.fillRect(110, 150, 100, 4);
  }
}
