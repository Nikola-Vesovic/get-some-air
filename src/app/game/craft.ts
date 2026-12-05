import { Airline } from '../../../shared/airlines';
import { shadeColor, withAlpha } from '../graphics/brand';
import { COLORS, monoFont } from '../graphics/palette';
import { TAU } from './engine/math';

export interface AgentProfile {
  id: string;
  name: string;
  color: string;
}

// Wingmen join in this order: Junie at takeoff, the rest from agent pods in Stage 2.
// Names are kept in one place so they can be changed easily.
export const AGENTS: readonly AgentProfile[] = [
  { id: 'junie', name: 'JUNIE', color: '#10B981' },
  { id: 'claude', name: 'CLAUDE', color: '#F97316' },
  { id: 'codex', name: 'CODEX', color: '#6366F1' },
  { id: 'copilot', name: 'COPILOT', color: '#EC4899' },
];

// Dot-matrix silhouettes: the 37 Air wordmark dots re-form into these at takeoff (29 + 8).
const CRAFT_PATTERN = [
  '...#...',
  '..###..',
  '..###..',
  '.#####.',
  '#######',
  '..###..',
  '.#####.',
  '.#...#.',
];
const WINGMAN_PATTERN = ['..#..', '.###.', '##.##'];

export const CRAFT_DOT_COUNT = countDots(CRAFT_PATTERN);
export const WINGMAN_DOT_COUNT = countDots(WINGMAN_PATTERN);

function countDots(pattern: readonly string[]): number {
  return pattern.join('').split('').filter((c) => c === '#').length;
}

function patternPoints(
  pattern: readonly string[],
  cx: number,
  cy: number,
  pitch: number,
): Array<{ x: number; y: number }> {
  const rows = pattern.length;
  const cols = pattern[0].length;
  const points: Array<{ x: number; y: number }> = [];
  pattern.forEach((row, r) => {
    for (let c = 0; c < cols; c++) {
      if (row[c] === '#') {
        points.push({
          x: cx + (c - (cols - 1) / 2) * pitch,
          y: cy + (r - (rows - 1) / 2) * pitch,
        });
      }
    }
  });
  return points;
}

export function craftDotTargets(cx: number, cy: number, pitch = 9.5) {
  return patternPoints(CRAFT_PATTERN, cx, cy, pitch);
}

export function wingmanDotTargets(cx: number, cy: number, pitch = 8) {
  return patternPoints(WINGMAN_PATTERN, cx, cy, pitch);
}

/** Near-black geometric lead craft pointing up, with the airline's accent colour. */
export function drawLeadCraft(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  airline: Airline,
  options: { tilt?: number; alpha?: number; flash?: number; time?: number } = {},
): void {
  const s = size / 2;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(options.tilt ?? 0);
  ctx.globalAlpha = options.alpha ?? 1;

  const flame = 0.75 + 0.25 * Math.sin((options.time ?? 0) * 40);
  ctx.fillStyle = withAlpha(airline.color, 0.85);
  ctx.beginPath();
  ctx.moveTo(-s * 0.14, s * 0.62);
  ctx.lineTo(0, s * (0.95 + 0.25 * flame));
  ctx.lineTo(s * 0.14, s * 0.62);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = COLORS.ink;
  const body = new Path2D();
  body.moveTo(0, -s);
  body.lineTo(s * 0.2, -s * 0.45);
  body.lineTo(s * 0.22, -s * 0.05);
  body.lineTo(s, s * 0.42);
  body.lineTo(s, s * 0.56);
  body.lineTo(s * 0.24, s * 0.4);
  body.lineTo(s * 0.2, s * 0.6);
  body.lineTo(s * 0.46, s * 0.78);
  body.lineTo(s * 0.46, s * 0.88);
  body.lineTo(0, s * 0.74);
  body.lineTo(-s * 0.46, s * 0.88);
  body.lineTo(-s * 0.46, s * 0.78);
  body.lineTo(-s * 0.2, s * 0.6);
  body.lineTo(-s * 0.24, s * 0.4);
  body.lineTo(-s, s * 0.56);
  body.lineTo(-s, s * 0.42);
  body.lineTo(-s * 0.22, -s * 0.05);
  body.lineTo(-s * 0.2, -s * 0.45);
  body.closePath();
  ctx.fill(body);

  // Airline stripe along the spine and insignia squares on the wing tips.
  ctx.fillStyle = airline.color;
  ctx.fillRect(-s * 0.05, -s * 0.55, s * 0.1, s * 1.1);
  ctx.fillRect(-s * 0.9, s * 0.4, s * 0.2, s * 0.13);
  ctx.fillRect(s * 0.7, s * 0.4, s * 0.2, s * 0.13);

  ctx.fillStyle = '#7DD3FC';
  ctx.beginPath();
  ctx.ellipse(0, -s * 0.42, s * 0.09, s * 0.2, 0, 0, TAU);
  ctx.fill();

  if (options.flash && options.flash > 0) {
    ctx.globalAlpha = (options.alpha ?? 1) * Math.min(1, options.flash);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill(body);
  }
  ctx.restore();
}

/** Small agent drone in its colour, with a mini name badge underneath. */
export function drawWingman(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  agent: AgentProfile,
  options: { alpha?: number; label?: boolean; tilt?: number } = {},
): void {
  const s = size / 2;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = options.alpha ?? 1;
  ctx.rotate(options.tilt ?? 0);
  ctx.fillStyle = shadeColor(agent.color, -0.45);
  ctx.beginPath();
  ctx.moveTo(0, -s);
  ctx.lineTo(s, s * 0.7);
  ctx.lineTo(0, s * 0.35);
  ctx.lineTo(-s, s * 0.7);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = agent.color;
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.7);
  ctx.lineTo(s * 0.66, s * 0.5);
  ctx.lineTo(0, s * 0.22);
  ctx.lineTo(-s * 0.66, s * 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.rotate(-(options.tilt ?? 0));
  if (options.label !== false) {
    ctx.font = monoFont(10, 800);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(agent.name).width + 8;
    ctx.fillStyle = withAlpha(COLORS.ink, 0.78);
    ctx.fillRect(-w / 2, s + 6, w, 14);
    ctx.fillStyle = agent.color;
    ctx.fillText(agent.name, 0, s + 13.5);
  }
  ctx.restore();
}
