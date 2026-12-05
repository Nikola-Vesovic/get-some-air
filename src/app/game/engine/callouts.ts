import { monoFont } from '../../graphics/palette';
import { easeOutBack, invLerp } from './math';

interface Callout {
  text: string;
  x: number;
  y: number;
  color: string;
  outline: string;
  size: number;
  life: number;
  maxLife: number;
  rise: number;
}

export interface CalloutOptions {
  color?: string;
  outline?: string;
  size?: number;
  duration?: number;
  rise?: number;
}

/** Short pop-in texts ("CLEAN MERGE +1000") that scale in, float and fade out. */
export class Callouts {
  private items: Callout[] = [];

  add(text: string, x: number, y: number, options: CalloutOptions = {}): void {
    const duration = options.duration ?? 1.1;
    this.items.push({
      text,
      x,
      y,
      color: options.color ?? '#FFFFFF',
      outline: options.outline ?? 'rgba(0, 0, 0, 0.55)',
      size: options.size ?? 30,
      life: duration,
      maxLife: duration,
      rise: options.rise ?? 40,
    });
    if (this.items.length > 8) {
      this.items.shift();
    }
  }

  update(dt: number): void {
    this.items = this.items.filter((c) => (c.life -= dt) > 0);
  }

  clear(): void {
    this.items = [];
  }

  render(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const c of this.items) {
      const age = c.maxLife - c.life;
      const pop = easeOutBack(invLerp(0, 0.18, age));
      const fade = invLerp(0, 0.25, c.life);
      ctx.globalAlpha = fade;
      ctx.font = monoFont(c.size * (0.6 + 0.4 * pop), 800);
      const y = c.y - c.rise * (age / c.maxLife);
      ctx.lineWidth = Math.max(3, c.size * 0.16);
      ctx.strokeStyle = c.outline;
      ctx.strokeText(c.text, c.x, y);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, c.x, y);
    }
    ctx.restore();
  }
}
