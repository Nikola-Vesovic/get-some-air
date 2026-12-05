import { withAlpha } from '../../graphics/brand';
import { rand } from './math';

/** Pre-renders expensive soft shapes once, so frames only need cheap drawImage calls. */
export class SpriteCache {
  private readonly cache = new Map<string, HTMLCanvasElement>();

  /** A soft radial glow, `radius` logical units, drawn centred with drawGlow(). */
  glow(color: string, radius: number): HTMLCanvasElement {
    const key = `glow:${color}:${radius}`;
    return this.memo(key, () => {
      const size = Math.ceil(radius * 2);
      const canvas = createCanvas(size, size);
      const ctx = canvas.getContext('2d')!;
      const g = ctx.createRadialGradient(radius, radius, 0, radius, radius, radius);
      g.addColorStop(0, withAlpha(color, 0.95));
      g.addColorStop(0.25, withAlpha(color, 0.45));
      g.addColorStop(0.6, withAlpha(color, 0.12));
      g.addColorStop(1, withAlpha(color, 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
      return canvas;
    });
  }

  drawGlow(
    ctx: CanvasRenderingContext2D,
    color: string,
    x: number,
    y: number,
    radius: number,
    alpha = 1,
  ): void {
    const sprite = this.glow(color, 64);
    ctx.globalAlpha = alpha;
    ctx.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2);
    ctx.globalAlpha = 1;
  }

  /** Soft white cumulus cloud made of overlapping puffs. Variants are randomised once. */
  cloud(variant: number): HTMLCanvasElement {
    return this.memo(`cloud:${variant}`, () => {
      const w = 360;
      const h = 230;
      const canvas = createCanvas(w, h);
      const ctx = canvas.getContext('2d')!;
      const puffs = 7 + (variant % 3);
      for (let i = 0; i < puffs; i++) {
        const r = rand(40, 66);
        const px = rand(r, w - r);
        const py = rand(r, h - r * 1.4);
        const shade = ctx.createRadialGradient(px, py + r * 0.35, 0, px, py + r * 0.35, r);
        shade.addColorStop(0, 'rgba(176, 205, 235, 0.45)');
        shade.addColorStop(1, 'rgba(176, 205, 235, 0)');
        ctx.fillStyle = shade;
        ctx.fillRect(px - r, py - r * 0.65, r * 2, r * 2);
        const g = ctx.createRadialGradient(px, py, 0, px, py, r);
        g.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
        g.addColorStop(0.55, 'rgba(255, 255, 255, 0.75)');
        g.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(px - r, py - r, r * 2, r * 2);
      }
      return canvas;
    });
  }

  /** Dark, swirling haze used for "Context Fog" in the sky. */
  fog(variant: number): HTMLCanvasElement {
    return this.memo(`fog:${variant}`, () => {
      const w = 300;
      const h = 190;
      const canvas = createCanvas(w, h);
      const ctx = canvas.getContext('2d')!;
      for (let i = 0; i < 9; i++) {
        const r = rand(40, 72);
        const px = rand(r, w - r);
        const py = rand(r, h - r);
        const g = ctx.createRadialGradient(px, py, 0, px, py, r);
        g.addColorStop(0, 'rgba(46, 42, 66, 0.9)');
        g.addColorStop(0.6, 'rgba(58, 52, 84, 0.55)');
        g.addColorStop(1, 'rgba(58, 52, 84, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(px - r, py - r, r * 2, r * 2);
      }
      return canvas;
    });
  }

  private memo(key: string, create: () => HTMLCanvasElement): HTMLCanvasElement {
    let sprite = this.cache.get(key);
    if (!sprite) {
      sprite = create();
      this.cache.set(key, sprite);
    }
    return sprite;
  }
}

export function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}
