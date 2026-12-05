import { getAirline } from '../../../shared/airlines';
import { drawAirlineBadge, drawAirWordmark, withAlpha } from '../graphics/brand';
import { drawDotText, formatScore, measureDotText } from '../graphics/dot-font';
import { MONO_FONT, monoFont } from '../graphics/palette';
import { CONFIG } from './config';
import { AGENTS } from './craft';
import { formatClock, TAU } from './engine/math';
import { createCanvas } from './engine/sprite-cache';
import { RunSummary } from './session';

const W = 1080;
const H = 1350;

/** Unit for the "coffee spilled" stat (Stage 1 stumbles): "1 CUP", "3 CUPS", "0 — STEADY HANDS". */
export function coffeeUnit(cups: number): string {
  return cups === 0 ? '— STEADY HANDS' : cups === 1 ? 'CUP' : 'CUPS';
}

/** Renders the 1080×1350 shareable flight card. Waits for JetBrains Mono when possible. */
export async function renderFlightCard(summary: RunSummary): Promise<HTMLCanvasElement> {
  try {
    await Promise.race([
      Promise.all([
        document.fonts.load(`800 96px ${MONO_FONT}`),
        document.fonts.load(`700 32px ${MONO_FONT}`),
      ]),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]);
  } catch {
    // Fall back to the system monospace font.
  }
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d')!;
  const airline = getAirline(summary.airline);

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#07070C');
  bg.addColorStop(0.55, '#14113A');
  bg.addColorStop(1, '#1D1650');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const blobs: Array<[number, number, number, string]> = [
    [180, 260, 520, 'rgba(139, 92, 246, 0.30)'],
    [920, 420, 480, 'rgba(34, 211, 238, 0.20)'],
    [560, 1180, 620, 'rgba(16, 185, 129, 0.16)'],
    [960, 1100, 360, withAlpha(airline.color, 0.22)],
  ];
  for (const [x, y, r, color] of blobs) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
  for (let y = 18; y < H; y += 36) {
    for (let x = 18; x < W; x += 36) {
      ctx.beginPath();
      ctx.arc(x, y, 2, 0, TAU);
      ctx.fill();
    }
  }

  const left = 80;
  drawAirWordmark(ctx, left + 62, 110, 64, '#FFFFFF');
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  ctx.font = monoFont(28, 800);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.fillText('GROUND TO AIR', W - left, 96);
  ctx.font = monoFont(22, 700);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.fillText('SQUADRON COMMAND', W - left, 130);

  ctx.textAlign = 'left';
  ctx.font = monoFont(92, 800);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText("WE'RE UP IN", left, 270);
  ctx.fillText('THE AIR NOW!', left, 370);
  ctx.fillStyle = airline.color;
  for (let i = 0; i < 9; i++) {
    ctx.beginPath();
    ctx.arc(left + 228 + i * 24, 428, 7, 0, TAU);
    ctx.fill();
  }

  drawAirlineBadge(ctx, airline, left, 480, 128);
  ctx.font = monoFont(68, 800);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(summary.nickname, left + 160, 520, W - left * 2 - 160);
  ctx.font = monoFont(36, 700);
  ctx.fillStyle = '#67E8F9';
  ctx.fillText(`${summary.archetype} · ${airline.name}`, left + 160, 584, W - left * 2 - 160);

  ctx.font = monoFont(26, 700);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
  ctx.fillText('SCORE', left, 690);
  const scoreText = formatScore(summary.score);
  const pitch = Math.min(16, (W - left * 2) / (measureDotText(scoreText, 1) + 1));
  drawDotText(ctx, scoreText, left, 716, { pitch, color: '#FFFFFF', unlitColor: 'rgba(255,255,255,0.06)' });

  const shipped = summary.status === 'shipped';
  const clock = `${formatClock(summary.flightSeconds)} / ${formatClock(CONFIG.timeline.maxSeconds)}`;
  ctx.font = monoFont(38, 800);
  ctx.fillStyle = shipped ? '#34D399' : '#F87171';
  ctx.fillText(`${shipped ? 'SHIPPED!' : 'EMERGENCY LANDING'} · ${clock}`, left, 880);

  // Short stats three to a row, the two wider ones below.
  const statRows: Array<Array<[string, string]>> = [
    [
      ['FEATURES SHIPPED', String(summary.featuresShipped)],
      ['DELEGATIONS', String(summary.delegations)],
      ['REVIEW ACCURACY', summary.reviewAccuracy === null ? '—' : `${summary.reviewAccuracy}%`],
    ],
    [
      ['PARALLEL AGENT PEAK', `${summary.agentPeak}/${AGENTS.length} WORKSPACES`],
      ['COFFEE SPILLED', `${summary.stumbles} ${coffeeUnit(summary.stumbles)}`],
    ],
  ];
  statRows.forEach((row, r) => {
    const columnWidth = (W - left * 2) / row.length;
    row.forEach(([label, value], c) => {
      const x = left + c * columnWidth;
      const y = 960 + r * 120;
      ctx.font = monoFont(24, 700);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.fillText(label, x, y, columnWidth - 16);
      ctx.font = monoFont(46, 800);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(value, x, y + 48, columnWidth - 16);
    });
  });

  ctx.textAlign = 'center';
  ctx.font = monoFont(54, 800);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText("You're still the pilot.", W / 2, 1218);
  ctx.font = monoFont(26, 700);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
  ctx.fillText('get some air. · jetbrains.com/air', W / 2, 1290);
  ctx.strokeStyle = withAlpha(airline.color, 0.9);
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, W - 10, H - 10);
  return canvas;
}

export function canvasToFile(canvas: HTMLCanvasElement, name: string): Promise<File | null> {
  return new Promise((resolve) =>
    canvas.toBlob((blob) => resolve(blob ? new File([blob], name, { type: 'image/png' }) : null), 'image/png'),
  );
}
