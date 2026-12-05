import { COLORS } from '../graphics/palette';
import { DEV } from './retro/actors';
import { TAU } from './engine/math';

/**
 * The same developer as in the 8-bit Stage 1, now drawn in HD for the Stage 2 HUD: same glasses,
 * curls, mustache, vest and tie — plus a headset, and a coffee that finally stays in the mug.
 */
export function drawPilotPortrait(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  ringColor: string,
  surprised: boolean,
  time: number,
): void {
  const u = r / 24;
  ctx.save();
  ctx.fillStyle = COLORS.white;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fill();
  ctx.clip();

  ctx.fillStyle = '#DCEEFF';
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  // Shoulders: white collar, mustard sweater vest, red tie.
  ctx.fillStyle = DEV.vest;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 27 * u, 20 * u, 12 * u, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = DEV.shirt;
  ctx.beginPath();
  ctx.moveTo(cx - 6 * u, cy + 13 * u);
  ctx.lineTo(cx + 6 * u, cy + 13 * u);
  ctx.lineTo(cx, cy + 21 * u);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = DEV.tie;
  ctx.fillRect(cx - 1.6 * u, cy + 15 * u, 3.2 * u, 10 * u);

  // Head, ears and curly hair.
  ctx.fillStyle = DEV.skin;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 1 * u, 11 * u, 13 * u, 0, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx - 11 * u, cy + 1 * u, 2.6 * u, 0, TAU);
  ctx.arc(cx + 11 * u, cy + 1 * u, 2.6 * u, 0, TAU);
  ctx.fill();
  ctx.fillStyle = DEV.hair;
  for (const [dx, dy, rr] of [
    [-9, -9, 6],
    [-3, -13, 6.5],
    [4, -12.5, 6.5],
    [10, -8, 5.5],
    [-12, -3, 4],
    [12, -2, 4],
  ] as const) {
    ctx.beginPath();
    ctx.arc(cx + dx * u, cy + dy * u, rr * u, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = DEV.hairLight;
  ctx.beginPath();
  ctx.arc(cx - 2 * u, cy - 15 * u, 2 * u, 0, TAU);
  ctx.arc(cx + 6 * u, cy - 14 * u, 1.8 * u, 0, TAU);
  ctx.fill();

  // Headset.
  ctx.strokeStyle = '#26262B';
  ctx.lineWidth = 2.4 * u;
  ctx.beginPath();
  ctx.arc(cx, cy - 1 * u, 14 * u, Math.PI * 1.08, Math.PI * 1.92);
  ctx.stroke();
  ctx.fillStyle = '#26262B';
  ctx.fillRect(cx - 15.5 * u, cy - 3 * u, 4.5 * u, 8 * u);
  ctx.fillRect(cx + 11 * u, cy - 3 * u, 4.5 * u, 8 * u);
  ctx.lineWidth = 1.6 * u;
  ctx.beginPath();
  ctx.moveTo(cx - 13 * u, cy + 4 * u);
  ctx.quadraticCurveTo(cx - 12 * u, cy + 11 * u, cx - 5 * u, cy + 10 * u);
  ctx.stroke();

  // Big round glasses.
  for (const dx of [-5, 5]) {
    ctx.fillStyle = DEV.lens;
    ctx.beginPath();
    ctx.arc(cx + dx * u, cy - 1 * u, 4.4 * u, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = DEV.glasses;
    ctx.lineWidth = 1.6 * u;
    ctx.stroke();
    ctx.fillStyle = DEV.glasses;
    ctx.beginPath();
    ctx.arc(cx + dx * u, cy - 0.5 * u, (surprised ? 1.7 : 1.2) * u, 0, TAU);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(cx - 0.8 * u, cy - 1.5 * u);
  ctx.lineTo(cx + 0.8 * u, cy - 1.5 * u);
  ctx.stroke();

  // Mustache and mouth.
  ctx.fillStyle = DEV.mustache;
  ctx.beginPath();
  ctx.ellipse(cx - 2.6 * u, cy + 6 * u, 3.4 * u, 1.6 * u, -0.2, 0, TAU);
  ctx.ellipse(cx + 2.6 * u, cy + 6 * u, 3.4 * u, 1.6 * u, 0.2, 0, TAU);
  ctx.fill();
  ctx.fillStyle = DEV.mouth;
  ctx.beginPath();
  if (surprised) {
    ctx.ellipse(cx, cy + 9.5 * u, 1.8 * u, 2.2 * u, 0, 0, TAU);
  } else {
    ctx.arc(cx, cy + 8 * u, 3 * u, 0.15 * Math.PI, 0.85 * Math.PI);
  }
  ctx.fill();

  // His coffee, perfectly steady now.
  const mx = cx + 13 * u;
  const my = cy + 13 * u;
  ctx.fillStyle = DEV.mug;
  ctx.fillRect(mx - 3.5 * u, my - 4 * u, 7 * u, 8 * u);
  ctx.strokeStyle = DEV.mug;
  ctx.lineWidth = 1.5 * u;
  ctx.beginPath();
  ctx.arc(mx + 4 * u, my, 2.2 * u, -Math.PI / 2, Math.PI / 2);
  ctx.stroke();
  ctx.fillStyle = '#5A3418';
  ctx.fillRect(mx - 3.5 * u, my - 4 * u, 7 * u, 1.6 * u);
  ctx.strokeStyle = `rgba(160, 160, 170, ${0.5 + 0.3 * Math.sin(time * 3)})`;
  ctx.lineWidth = 1 * u;
  ctx.beginPath();
  ctx.moveTo(mx, my - 6 * u);
  ctx.quadraticCurveTo(mx + 2 * u, my - 8.5 * u, mx, my - 11 * u);
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = ringColor;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.stroke();
}
