import { TAU, rand } from '../engine/math';
import { GameContext, Scene } from './scene';

interface Spark {
  x: number;
  y: number;
  r: number;
  phase: number;
  speed: number;
}

/** Calm dark-aurora backdrop behind the start screen and the Flight Log. */
export class MenuBackdrop implements Scene {
  readonly id = 'menu';
  readonly backdrop = '#0B0B12';
  private time = 0;
  private readonly sparks: Spark[] = [];

  constructor(private readonly game: GameContext) {
    for (let i = 0; i < 70; i++) {
      this.sparks.push({
        x: rand(0, game.view.width),
        y: rand(0, game.view.height),
        r: rand(0.8, 2.2),
        phase: rand(0, TAU),
        speed: rand(6, 22),
      });
    }
  }

  update(dt: number): void {
    this.time += dt;
    const { height } = this.game.view;
    for (const s of this.sparks) {
      s.y -= s.speed * dt;
      if (s.y < -5) {
        s.y = height + 5;
      }
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    const { width, height } = this.game.view;
    const t = this.time;
    const bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, '#07070C');
    bg.addColorStop(0.6, '#12102E');
    bg.addColorStop(1, '#1B1446');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const bands: Array<[string, number, number, number]> = [
      ['rgba(139, 92, 246, 0.22)', 0.28, 0.35, 0],
      ['rgba(34, 211, 238, 0.16)', 0.42, 0.5, 2.1],
      ['rgba(16, 185, 129, 0.12)', 0.58, 0.42, 4.2],
    ];
    for (const [color, yFrac, speed, phase] of bands) {
      const baseY = height * yFrac;
      const g = ctx.createLinearGradient(0, baseY - 140, 0, baseY + 160);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.5, color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, height);
      for (let x = 0; x <= width; x += 20) {
        const y =
          baseY +
          Math.sin(x * 0.011 + t * speed + phase) * 42 +
          Math.sin(x * 0.023 - t * speed * 0.7 + phase) * 22;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(width, height);
      ctx.closePath();
      ctx.fill();
    }
    for (const s of this.sparks) {
      ctx.globalAlpha = 0.35 + 0.35 * Math.sin(t * 2 + s.phase);
      ctx.fillStyle = '#C4B5FD';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
}
