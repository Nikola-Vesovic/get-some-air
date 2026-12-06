import { Airline } from '../../../shared/airlines';
import { shadeColor, withAlpha } from '../graphics/brand';
import { COLORS, monoFont } from '../graphics/palette';
import { drawAgentLogo } from './agent-logos';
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

// Dot-matrix targets: the 37 Air wordmark dots re-form into these at takeoff
// (29 for the lead craft + 8 forming the ring of Junie's badge).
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

export const CRAFT_DOT_COUNT = countDots(CRAFT_PATTERN);
export const WINGMAN_DOT_COUNT = 8;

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

/** Ring of dots around the wingman badge (radius matches the badge of a 34 px wingman). */
export function wingmanDotTargets(cx: number, cy: number, pitch = 8) {
  const radius = pitch * 1.85;
  return Array.from({ length: WINGMAN_DOT_COUNT }, (_, i) => {
    const a = -Math.PI / 2 + (i / WINGMAN_DOT_COUNT) * TAU;
    return { x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius };
  });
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

/** Small agent drone: the agent's logo on a dark badge with stub wings (name underneath only if `label`). */
export function drawWingman(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  agent: AgentProfile,
  options: { alpha?: number; label?: boolean; tilt?: number } = {},
): void {
  const s = size / 2;
  const r = s * 0.88;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = options.alpha ?? 1;

  // Wings and engine glow tilt with the craft; the badge stays upright so the logo reads.
  ctx.save();
  ctx.rotate(options.tilt ?? 0);
  const glow = ctx.createRadialGradient(0, r * 0.9, 0, 0, r * 0.9, s * 0.95);
  glow.addColorStop(0, withAlpha(agent.color, 0.75));
  glow.addColorStop(1, withAlpha(agent.color, 0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.ellipse(0, r * 1.05, s * 0.5, s * 0.95, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = withAlpha('#FFFFFF', 0.85);
  ctx.beginPath();
  ctx.moveTo(-s * 0.16, r * 0.85);
  ctx.lineTo(0, r * 1.45);
  ctx.lineTo(s * 0.16, r * 0.85);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = shadeColor(agent.color, -0.45);
  ctx.beginPath();
  ctx.moveTo(-s * 0.35, -s * 0.15);
  ctx.lineTo(-s * 1.22, s * 0.62);
  ctx.lineTo(-s * 1.1, s * 0.74);
  ctx.lineTo(0, s * 0.45);
  ctx.lineTo(s * 1.1, s * 0.74);
  ctx.lineTo(s * 1.22, s * 0.62);
  ctx.lineTo(s * 0.35, -s * 0.15);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = agent.color;
  ctx.fillRect(-s * 1.22, s * 0.56, s * 0.22, s * 0.12);
  ctx.fillRect(s, s * 0.56, s * 0.22, s * 0.12);
  ctx.restore();

  ctx.fillStyle = COLORS.ink;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = agent.color;
  ctx.lineWidth = Math.max(2, s * 0.15);
  ctx.stroke();
  if (!drawAgentLogo(ctx, agent.id, 0, 0, r * 1.34)) {
    ctx.fillStyle = agent.color;
    ctx.font = monoFont(Math.round(r), 800);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(agent.name.charAt(0), 0, 1);
  }

  if (options.label === true) {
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
