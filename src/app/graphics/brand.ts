import { AIR_WORDMARK_DOTS, AIR_WORDMARK_DOT_RADIUS } from '../../../shared/air-wordmark';
import { Airline } from '../../../shared/airlines';
import { monoFont } from './palette';

export interface Dot {
  x: number;
  y: number;
  r: number;
}

const DOT_BOUNDS = (() => {
  const xs = AIR_WORDMARK_DOTS.map((d) => d.x);
  const ys = AIR_WORDMARK_DOTS.map((d) => d.y);
  const minX = Math.min(...xs) - AIR_WORDMARK_DOT_RADIUS;
  const maxX = Math.max(...xs) + AIR_WORDMARK_DOT_RADIUS;
  const minY = Math.min(...ys) - AIR_WORDMARK_DOT_RADIUS;
  const maxY = Math.max(...ys) + AIR_WORDMARK_DOT_RADIUS;
  return { minX, minY, width: maxX - minX, height: maxY - minY };
})();

/** Aspect ratio (width / height) of the dot wordmark's bounding box. */
export const WORDMARK_ASPECT = DOT_BOUNDS.width / DOT_BOUNDS.height;

/** The 37 wordmark dots, scaled so the wordmark is `height` tall and centred on (cx, cy). */
export function wordmarkDots(cx: number, cy: number, height: number): Dot[] {
  const scale = height / DOT_BOUNDS.height;
  const width = DOT_BOUNDS.width * scale;
  return AIR_WORDMARK_DOTS.map((d) => ({
    x: cx - width / 2 + (d.x - DOT_BOUNDS.minX) * scale,
    y: cy - height / 2 + (d.y - DOT_BOUNDS.minY) * scale,
    r: AIR_WORDMARK_DOT_RADIUS * scale,
  }));
}

export function drawAirWordmark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  height: number,
  color: string,
): void {
  const path = new Path2D();
  for (const dot of wordmarkDots(cx, cy, height)) {
    path.moveTo(dot.x + dot.r, dot.y);
    path.arc(dot.x, dot.y, dot.r, 0, Math.PI * 2);
  }
  ctx.fillStyle = color;
  ctx.fill(path);
}

export function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * Draws an airline (JetBrains IDE) badge in the style of JetBrains product icons:
 * a coloured tile with a black square holding the two-letter code and a short bar.
 * (x, y) is the top-left corner.
 */
export function drawAirlineBadge(
  ctx: CanvasRenderingContext2D,
  airline: Airline,
  x: number,
  y: number,
  size: number,
): void {
  ctx.save();
  const gradient = ctx.createLinearGradient(x, y, x + size, y + size);
  gradient.addColorStop(0, airline.color);
  gradient.addColorStop(1, shadeColor(airline.color, -0.35));
  roundRectPath(ctx, x, y, size, size, size * 0.2);
  ctx.fillStyle = gradient;
  ctx.fill();
  const inset = size * 0.16;
  const inner = size - inset * 2;
  ctx.fillStyle = '#000000';
  ctx.fillRect(x + inset, y + inset, inner, inner);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = monoFont(inner * 0.42, 800);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(airline.code, x + inset + inner * 0.1, y + inset + inner * 0.1);
  ctx.fillRect(x + inset + inner * 0.1, y + inset + inner * 0.78, inner * 0.38, inner * 0.07);
  ctx.restore();
}

/** Lightens (amount > 0) or darkens (amount < 0) a #RRGGBB colour. */
export function shadeColor(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const target = amount < 0 ? 0 : 255;
    return Math.round(c + (target - c) * Math.abs(amount));
  });
  return `rgb(${channels[0]}, ${channels[1]}, ${channels[2]})`;
}

export function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
