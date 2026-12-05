import { pick, rand, TAU } from './math';

export type ParticleShape = 'dot' | 'square' | 'spark';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  drag: number;
  gravity: number;
  shape: ParticleShape;
  additive: boolean;
  rotation: number;
  spin: number;
}

export interface BurstOptions {
  count: number;
  color: string | readonly string[];
  speed: [number, number];
  size: [number, number];
  life: [number, number];
  shape?: ParticleShape;
  additive?: boolean;
  gravity?: number;
  drag?: number;
  /** Centre direction in radians (default: all directions). */
  angle?: number;
  /** Angular spread in radians around `angle` (default TAU). */
  spread?: number;
  /** Extra velocity added to every particle (e.g. world scroll). */
  vx?: number;
  vy?: number;
}

export class Particles {
  private items: Particle[] = [];

  constructor(private readonly max = 520) {}

  get count(): number {
    return this.items.length;
  }

  burst(x: number, y: number, options: BurstOptions): void {
    const spread = options.spread ?? TAU;
    const angle = options.angle ?? 0;
    for (let i = 0; i < options.count; i++) {
      if (this.items.length >= this.max) {
        this.items.shift();
      }
      const a = angle + (Math.random() - 0.5) * spread;
      const speed = rand(options.speed[0], options.speed[1]);
      const life = rand(options.life[0], options.life[1]);
      this.items.push({
        x,
        y,
        vx: Math.cos(a) * speed + (options.vx ?? 0),
        vy: Math.sin(a) * speed + (options.vy ?? 0),
        life,
        maxLife: life,
        size: rand(options.size[0], options.size[1]),
        color: typeof options.color === 'string' ? options.color : pick(options.color),
        drag: options.drag ?? 2,
        gravity: options.gravity ?? 0,
        shape: options.shape ?? 'dot',
        additive: options.additive ?? false,
        rotation: rand(0, TAU),
        spin: rand(-8, 8),
      });
    }
  }

  /** Moves every particle vertically, e.g. to keep debris attached to a scrolling world. */
  shift(dy: number): void {
    for (const p of this.items) {
      p.y += dy;
    }
  }

  update(dt: number): void {
    let write = 0;
    for (let i = 0; i < this.items.length; i++) {
      const p = this.items[i];
      p.life -= dt;
      if (p.life <= 0) {
        continue;
      }
      const damping = Math.exp(-p.drag * dt);
      p.vx *= damping;
      p.vy = p.vy * damping + p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += p.spin * dt;
      this.items[write++] = p;
    }
    this.items.length = write;
  }

  clear(): void {
    this.items.length = 0;
  }

  render(ctx: CanvasRenderingContext2D): void {
    if (this.items.length === 0) {
      return;
    }
    ctx.save();
    for (const additive of [false, true]) {
      ctx.globalCompositeOperation = additive ? 'lighter' : 'source-over';
      for (const p of this.items) {
        if (p.additive !== additive) {
          continue;
        }
        const t = p.life / p.maxLife;
        ctx.globalAlpha = Math.min(1, t * 1.6);
        ctx.fillStyle = p.color;
        if (p.shape === 'dot') {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * t), 0, TAU);
          ctx.fill();
        } else if (p.shape === 'square') {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
          ctx.restore();
        } else {
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.size * 0.35;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }
}
