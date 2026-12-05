import { roundRectPath } from '../graphics/brand';
import { COLORS, monoFont } from '../graphics/palette';
import { createCanvas } from './engine/sprite-cache';
import { clamp, easeOutBack, easeOutCubic, invLerp } from './engine/math';
import { View } from './engine/view';

/**
 * Kodee is the official Kotlin mascot (© JetBrains). The artwork is drawn exactly as shipped in
 * the Kotlin brand kit: never recoloured, pixelated or stretched, and always on a white card,
 * as the mascot guidelines ask (no busy or low-contrast backgrounds).
 */
export type KodeePose = 'waving' | 'jumping';

export const KODEE_PURPLE = '#7F52FF';

const SOURCES: Record<KodeePose, string> = {
  waving: 'kodee/kodee-waving.svg',
  jumping: 'kodee/kodee-jumping.svg',
};

const images = new Map<KodeePose, HTMLImageElement>();
const loaded = new Set<KodeePose>();
const rasters = new Map<string, HTMLCanvasElement>();

/** Starts loading the artwork early so it is ready when Kodee shows up. */
export function preloadKodee(): void {
  for (const pose of Object.keys(SOURCES) as KodeePose[]) {
    if (images.has(pose)) {
      continue;
    }
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => loaded.add(pose);
    img.src = SOURCES[pose];
    images.set(pose, img);
  }
}

/** The artwork rasterised once at the exact device-pixel size, so it stays sharp. */
function raster(pose: KodeePose, sizePx: number): HTMLCanvasElement | null {
  const img = images.get(pose);
  if (!img || !loaded.has(pose)) {
    return null;
  }
  const size = Math.max(8, Math.round(sizePx));
  const key = `${pose}:${size}`;
  let canvas = rasters.get(key);
  if (!canvas) {
    canvas = createCanvas(size, size);
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, size, size);
    rasters.set(key, canvas);
  }
  return canvas;
}

export interface KodeeCameoOptions {
  pose: KodeePose;
  lines: readonly string[];
  /** A word drawn in Kodee purple, e.g. "AIR!". */
  highlight?: string;
  duration: number;
  cardSize: number;
  fontSize: number;
  /** Where the card and bubble go for the current screen; side -1 = left edge, 1 = right edge. */
  layout(view: View, side: -1 | 1): { cardY: number; bubbleBelow: boolean };
}

/** A short appearance: the card slides in from a screen edge, the speech bubble pops, then both leave. */
export class KodeeCameo {
  private age = -1;
  private side: -1 | 1 = 1;

  constructor(private readonly options: KodeeCameoOptions) {}

  get active(): boolean {
    return this.age >= 0 && this.age < this.options.duration;
  }

  get started(): boolean {
    return this.age >= 0;
  }

  start(side: -1 | 1): void {
    this.age = 0;
    this.side = side;
  }

  update(dt: number): void {
    if (this.age >= 0) {
      this.age += dt;
    }
  }

  render(ctx: CanvasRenderingContext2D, view: View): void {
    if (!this.active) {
      return;
    }
    const { duration, cardSize, pose } = this.options;
    const age = this.age;
    const slideIn = easeOutBack(clamp(age / 0.42, 0, 1));
    const slideOut = easeOutCubic(invLerp(duration - 0.35, duration, age));
    const reveal = slideIn * (1 - slideOut);
    const { cardY, bubbleBelow } = this.options.layout(view, this.side);
    const margin = 14;
    const restX = this.side < 0 ? margin : view.width - margin - cardSize;
    const hiddenX = this.side < 0 ? -cardSize - 30 : view.width + 30;
    const cardX = hiddenX + (restX - hiddenX) * reveal;
    const bob = Math.sin(age * 7) * 3;

    ctx.save();
    ctx.fillStyle = 'rgba(25, 25, 28, 0.22)';
    roundRectPath(ctx, cardX + 4, cardY + 6, cardSize, cardSize, 22);
    ctx.fill();
    ctx.fillStyle = COLORS.white;
    roundRectPath(ctx, cardX, cardY, cardSize, cardSize, 22);
    ctx.fill();
    ctx.strokeStyle = KODEE_PURPLE;
    ctx.lineWidth = 3;
    ctx.stroke();
    const art = raster(pose, cardSize * 1.08 * view.scale * view.dpr);
    if (art) {
      ctx.save();
      roundRectPath(ctx, cardX, cardY, cardSize, cardSize, 22);
      ctx.clip();
      const size = cardSize * 1.08;
      ctx.drawImage(art, cardX + (cardSize - size) / 2, cardY + (cardSize - size) / 2 + bob, size, size);
      ctx.restore();
    }
    ctx.restore();

    const pop = easeOutBack(invLerp(0.2, 0.5, age)) * (1 - slideOut);
    if (pop > 0.01) {
      this.renderBubble(ctx, view, cardX, cardY, bubbleBelow, pop);
    }
  }

  private renderBubble(
    ctx: CanvasRenderingContext2D,
    view: View,
    cardX: number,
    cardY: number,
    below: boolean,
    pop: number,
  ): void {
    const { lines, highlight, fontSize, cardSize } = this.options;
    ctx.save();
    ctx.font = monoFont(fontSize, 800);
    const lineHeight = fontSize * 1.22;
    const textW = Math.max(...lines.map((line) => ctx.measureText(line).width));
    const padX = 18;
    const padY = 14;
    const w = textW + padX * 2;
    const h = lines.length * lineHeight + padY * 2 - (lineHeight - fontSize);
    const gap = 16;
    let x = this.side < 0 ? cardX + cardSize + gap : cardX - gap - w;
    x = clamp(x, 8, view.width - 8 - w);
    const y = below ? cardY + cardSize - h * 0.55 : cardY + cardSize * 0.08;
    const tailX = this.side < 0 ? x : x + w;
    const tailY = y + Math.min(h * 0.62, 44);

    ctx.translate(tailX, tailY);
    ctx.scale(pop, pop);
    ctx.translate(-tailX, -tailY);

    ctx.fillStyle = COLORS.white;
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    roundRectPath(ctx, x, y, w, h, 18);
    ctx.fill();
    ctx.stroke();
    const dir = this.side < 0 ? -1 : 1;
    ctx.beginPath();
    ctx.moveTo(tailX, tailY - 12);
    ctx.lineTo(tailX + dir * 20, tailY + 4);
    ctx.lineTo(tailX, tailY + 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(tailX - 2, tailY - 10, 4, 20);

    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    lines.forEach((line, i) => {
      const lineW = ctx.measureText(line).width;
      let cursor = x + (w - lineW) / 2;
      const ly = y + padY + i * lineHeight;
      const at = highlight ? line.indexOf(highlight) : -1;
      const parts =
        at >= 0
          ? [line.slice(0, at), line.slice(at, at + highlight!.length), line.slice(at + highlight!.length)]
          : [line, '', ''];
      parts.forEach((part, p) => {
        if (!part) {
          return;
        }
        ctx.fillStyle = p === 1 ? KODEE_PURPLE : COLORS.ink;
        ctx.fillText(part, cursor, ly);
        cursor += ctx.measureText(part).width;
      });
    });
    ctx.restore();
  }
}
