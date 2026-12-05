import { AIRLINES, getAirline } from '../../../shared/airlines';
import type { Airline } from '../../../shared/airlines';
import type { PilotRef } from '../../../shared/protocol';
import {
  WORDMARK_ASPECT,
  drawAirWordmark,
  drawAirlineBadge,
  roundRectPath,
  withAlpha,
} from '../graphics/brand';
import { drawDotText, measureDotText } from '../graphics/dot-font';
import { monoFont } from '../graphics/palette';

export interface AirspaceStats {
  pilots: number;
  flights: number;
}

export interface TvAirspaceOptions {
  /** Polled every frame for the dot-matrix counters. */
  stats: () => AirspaceStats;
  demoEnabled: boolean;
}

interface Point {
  x: number;
  y: number;
}

/** A takeoff streak along a cubic Bézier whose control points are fractions of the canvas size. */
interface Flyby {
  readonly path: readonly [Point, Point, Point, Point];
  readonly airline: Airline;
  readonly nickname: string | null;
  readonly start: number;
  readonly duration: number;
}

interface Blip {
  readonly angle: number;
  readonly distance: number;
  readonly airline: Airline;
  readonly nickname: string;
  readonly start: number;
}

interface ContextRing {
  readonly start: number;
  readonly duration: number;
  readonly color: string;
  readonly reach: number;
}

interface Patrol {
  readonly cx: number;
  readonly cy: number;
  readonly ax: number;
  readonly ay: number;
  readonly fx: number;
  readonly fy: number;
  readonly phaseX: number;
  readonly phaseY: number;
  readonly color: string;
}

interface Confetto {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  flip: number;
  flipSpeed: number;
  age: number;
  readonly life: number;
  readonly w: number;
  readonly h: number;
  readonly color: string;
}

interface DotLabel {
  readonly canvas: HTMLCanvasElement;
  readonly width: number;
  readonly height: number;
}

const TAU = Math.PI * 2;
const MAX_DPR = 2;
const DEMO_IDLE_MS = 20_000;
const SWEEP_PERIOD_MS = 6500;
const CONTEXT_RING_EVERY_MS = 5200;
const BLIP_LIFE_S = 6;
const TRAIL = 0.3;
const MAX_FLYBYS = 6;
const MAX_BLIPS = 8;
const MAX_CONFETTI = 700;
const GOLD = '#FBBF24';
const CONFETTI_COLORS = [GOLD, '#F59E0B', '#FDE68A', '#FCD34D', '#FFFFFF'];
const PATROL_COLORS = ['#22D3EE', '#A78BFA', '#818CF8', '#F0ABFC', '#67E8F9', '#C4B5FD', '#E0E7FF'];
/** The jet followed by a V of four wingmen: lag along the path, offset across it (px at scale 1). */
const FORMATION = [
  { lag: 0, offset: 0 },
  { lag: 0.03, offset: -24 },
  { lag: 0.03, offset: 24 },
  { lag: 0.06, offset: -46 },
  { lag: 0.06, offset: 46 },
] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

/** Jets accelerate as they climb out. */
function flightEase(t: number): number {
  return t * (0.4 + 0.6 * t);
}

function bezier(a: number, b: number, c: number, d: number, t: number): number {
  const m = 1 - t;
  return m * m * m * a + 3 * m * m * t * b + 3 * m * t * t * c + t * t * t * d;
}

function bezierSlope(a: number, b: number, c: number, d: number, t: number): number {
  const m = 1 - t;
  return 3 * m * m * (b - a) + 6 * m * t * (c - b) + 3 * t * t * (d - c);
}

/** Point on the curve at `t`, shifted `offset` px along its normal. Writes into `out`. */
function pointOn(
  xs: readonly number[],
  ys: readonly number[],
  t: number,
  offset: number,
  out: Point,
): Point {
  out.x = bezier(xs[0], xs[1], xs[2], xs[3], t);
  out.y = bezier(ys[0], ys[1], ys[2], ys[3], t);
  if (offset !== 0) {
    const dx = bezierSlope(xs[0], xs[1], xs[2], xs[3], t);
    const dy = bezierSlope(ys[0], ys[1], ys[2], ys[3], t);
    const length = Math.hypot(dx, dy) || 1;
    out.x -= (dy / length) * offset;
    out.y += (dx / length) * offset;
  }
  return out;
}

function createCanvas(width: number, height: number, resolution: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(width * resolution));
  canvas.height = Math.max(1, Math.ceil(height * resolution));
  return canvas;
}

function paintSweep(ctx: CanvasRenderingContext2D, r: number): void {
  const span = 1.15;
  const supportsConic = typeof ctx.createConicGradient === 'function';
  if (supportsConic) {
    const gradient = ctx.createConicGradient(-span, r, r);
    const edge = span / TAU;
    gradient.addColorStop(0, 'rgba(34, 211, 238, 0)');
    gradient.addColorStop(edge * 0.6, 'rgba(34, 211, 238, 0.05)');
    gradient.addColorStop(edge, 'rgba(103, 232, 249, 0.3)');
    gradient.addColorStop(1, 'rgba(34, 211, 238, 0)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(r, r);
    ctx.arc(r, r, r, -span, 0);
    ctx.closePath();
    ctx.fill();
  } else {
    const steps = 48;
    for (let i = 0; i < steps; i++) {
      ctx.fillStyle = `rgba(56, 220, 245, ${0.3 * ((i + 1) / steps) ** 2.2})`;
      ctx.beginPath();
      ctx.moveTo(r, r);
      ctx.arc(r, r, r, -span + (span * i) / steps, -span + (span * (i + 1)) / steps);
      ctx.closePath();
      ctx.fill();
    }
  }
  const leadingEdge = ctx.createLinearGradient(r, r, 2 * r, r);
  leadingEdge.addColorStop(0, 'rgba(165, 243, 252, 0.1)');
  leadingEdge.addColorStop(1, 'rgba(165, 243, 252, 0.75)');
  ctx.strokeStyle = leadingEdge;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(r, r);
  ctx.lineTo(2 * r, r);
  ctx.stroke();
}

/**
 * "Live Belgrade airspace": an animated radar sky for the booth TV. Plain canvas, own rAF loop;
 * the host component feeds it events and calls destroy() when done.
 */
export class TvAirspace {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly options: TvAirspaceOptions;
  private readonly resizeObserver: ResizeObserver;
  private readonly patrols: Patrol[];
  private readonly glowSprites = new Map<string, HTMLCanvasElement>();
  private readonly dotLabels = new Map<string, DotLabel>();
  private readonly scratch: Point = { x: 0, y: 0 };

  private width = 0;
  private height = 0;
  private dpr = 1;
  private scale = 1;
  private radarX = 0;
  private radarY = 0;
  private radarR = 0;
  private needsResize = true;
  private layersDirty = true;
  private running = false;
  private rafId = 0;
  private lastFrame = 0;
  private sweepAngle = 0;

  private background: HTMLCanvasElement | null = null;
  private grid: HTMLCanvasElement | null = null;
  private sweep: HTMLCanvasElement | null = null;

  private flybys: Flyby[] = [];
  private blips: Blip[] = [];
  private rings: ContextRing[] = [];
  private confetti: Confetto[] = [];

  private demoEnabled: boolean;
  private lastLiveEventAt = Number.NEGATIVE_INFINITY;
  private nextDemoAt = 0;
  private nextContextRingAt = 0;

  constructor(canvas: HTMLCanvasElement, options: TvAirspaceOptions) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Canvas 2D is not available.');
    }
    this.canvas = canvas;
    this.ctx = ctx;
    this.options = options;
    this.demoEnabled = options.demoEnabled;
    this.resizeObserver = new ResizeObserver(() => {
      this.needsResize = true;
    });
    this.patrols = PATROL_COLORS.map((color) => ({
      cx: rand(0.3, 0.7),
      cy: rand(0.38, 0.72),
      ax: rand(0.12, 0.3),
      ay: rand(0.1, 0.24),
      fx: rand(0.07, 0.15) * (Math.random() < 0.5 ? -1 : 1),
      fy: rand(0.07, 0.15),
      phaseX: rand(0, TAU),
      phaseY: rand(0, TAU),
      color,
    }));
  }

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.resizeObserver.observe(this.canvas);
    // Canvas text in the static layers uses JetBrains Mono; repaint once the web font is ready.
    void document.fonts.ready.then(() => {
      this.layersDirty = true;
    });
    this.lastFrame = performance.now();
    this.nextDemoAt = this.lastFrame + 2500;
    this.nextContextRingAt = this.lastFrame + 600;
    this.rafId = requestAnimationFrame(this.frame);
  }

  destroy(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.flybys = [];
    this.blips = [];
    this.rings = [];
    this.confetti = [];
    this.glowSprites.clear();
    this.dotLabels.clear();
    this.background = this.grid = this.sweep = null;
  }

  setDemoEnabled(enabled: boolean): void {
    this.demoEnabled = enabled;
    if (enabled) {
      this.nextDemoAt = Math.min(this.nextDemoAt, performance.now() + 1500);
    }
  }

  /** Any real player activity pauses demo flights for a while. */
  noteLiveEvent(): void {
    this.lastLiveEventAt = performance.now();
  }

  takeoff(pilot: PilotRef): void {
    this.noteLiveEvent();
    const now = performance.now();
    const airline = getAirline(pilot.airline);
    this.spawnFlyby(airline, pilot.nickname, now);
    this.rings.push({
      start: now,
      duration: 2400,
      color: airline.color,
      reach: 0.8,
    });
  }

  checkIn(pilot: PilotRef): void {
    this.noteLiveEvent();
    this.blips.push({
      angle: rand(0, TAU),
      distance: rand(0.25, 0.7),
      airline: getAirline(pilot.airline),
      nickname: pilot.nickname,
      start: performance.now(),
    });
    if (this.blips.length > MAX_BLIPS) {
      this.blips.shift();
    }
  }

  /** Gold confetti for a podium finish; bigger for #1. */
  celebrate(rank: number): void {
    const { width: w, height: h } = this;
    const count = rank === 1 ? 170 : rank === 2 ? 130 : 100;
    this.burst(w * 0.5, h * 0.8, count);
    if (rank === 1) {
      this.burst(w * 0.18, h * 0.86, 70);
      this.burst(w * 0.82, h * 0.86, 70);
    }
    this.rings.push({
      start: performance.now(),
      duration: 2600,
      color: GOLD,
      reach: 1.1,
    });
  }

  private readonly frame = (now: number): void => {
    if (!this.running) {
      return;
    }
    this.rafId = requestAnimationFrame(this.frame);
    if (this.needsResize) {
      this.resize();
    }
    if (this.width < 2 || this.height < 2) {
      return;
    }
    if (this.layersDirty) {
      this.buildLayers();
    }
    const dt = clamp((now - this.lastFrame) / 1000, 0, 0.05);
    this.lastFrame = now;
    this.update(now, dt);
    this.draw(now);
  };

  private resize(): void {
    this.needsResize = false;
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    if (width === this.width && height === this.height && dpr === this.dpr) {
      return;
    }
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    this.scale = clamp(Math.min(width, height) / 900, 0.55, 2.4);
    this.radarX = width * 0.5;
    this.radarY = height * 0.56;
    this.radarR = Math.min(width * 0.42, height * 0.38);
    this.canvas.width = Math.max(1, Math.round(width * dpr));
    this.canvas.height = Math.max(1, Math.round(height * dpr));
    this.dotLabels.clear();
    this.layersDirty = true;
  }

  private buildLayers(): void {
    this.layersDirty = false;
    const { width: w, height: h } = this;
    // Smooth gradients don't need full device resolution.
    this.background = this.paintLayer(w, h, Math.min(1, this.dpr), (ctx) =>
      this.paintBackground(ctx, w, h),
    );
    this.grid = this.paintLayer(w, h, this.dpr, (ctx) => this.paintGrid(ctx, w, h));
    const r = this.radarR;
    this.sweep = this.paintLayer(r * 2, r * 2, 1, (ctx) => paintSweep(ctx, r));
  }

  private paintLayer(
    width: number,
    height: number,
    resolution: number,
    paint: (ctx: CanvasRenderingContext2D) => void,
  ): HTMLCanvasElement {
    const canvas = createCanvas(width, height, resolution);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.scale(canvas.width / width, canvas.height / height);
      paint(ctx);
    }
    return canvas;
  }

  private paintBackground(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#0B0B12');
    sky.addColorStop(0.5, '#110F2C');
    sky.addColorStop(1, '#1D1343');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    const horizon = ctx.createRadialGradient(w * 0.5, h * 1.1, 0, w * 0.5, h * 1.1, h * 0.8);
    horizon.addColorStop(0, 'rgba(124, 58, 237, 0.38)');
    horizon.addColorStop(1, 'rgba(124, 58, 237, 0)');
    ctx.fillStyle = horizon;
    ctx.fillRect(0, 0, w, h);
  }

  private paintGrid(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const s = this.scale;
    const { radarX: cx, radarY: cy, radarR: r } = this;

    const step = Math.max(14, 24 * s);
    const dots = new Path2D();
    for (let x = step / 2; x < w; x += step) {
      for (let y = step / 2; y < h; y += step) {
        dots.rect(x, y, 1.2, 1.2);
      }
    }
    ctx.fillStyle = 'rgba(199, 210, 254, 0.08)';
    ctx.fill(dots);

    const disc = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    disc.addColorStop(0, 'rgba(34, 211, 238, 0.07)');
    disc.addColorStop(1, 'rgba(139, 92, 246, 0.03)');
    ctx.fillStyle = disc;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.fill();

    ctx.lineWidth = 1;
    for (let i = 1; i <= 4; i++) {
      ctx.strokeStyle = i === 4 ? 'rgba(167, 139, 250, 0.5)' : 'rgba(167, 139, 250, 0.22)';
      ctx.beginPath();
      ctx.arc(cx, cy, (r * i) / 4, 0, TAU);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(167, 139, 250, 0.18)';
    ctx.beginPath();
    ctx.moveTo(cx - r, cy);
    ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx, cy + r);
    ctx.stroke();
    ctx.setLineDash([2 * s, 7 * s]);
    ctx.beginPath();
    for (const angle of [Math.PI / 4, (3 * Math.PI) / 4]) {
      ctx.moveTo(cx - Math.cos(angle) * r, cy - Math.sin(angle) * r);
      ctx.lineTo(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Compass ticks and bearings, 000 at the top.
    ctx.strokeStyle = 'rgba(196, 181, 253, 0.55)';
    ctx.beginPath();
    for (let deg = 0; deg < 360; deg += 5) {
      const angle = (deg * Math.PI) / 180 - Math.PI / 2;
      const inner = r - (deg % 30 === 0 ? 12 : 5) * s;
      ctx.moveTo(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
      ctx.lineTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
    }
    ctx.stroke();
    ctx.font = monoFont(11 * s, 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(196, 181, 253, 0.6)';
    for (let deg = 0; deg < 360; deg += 30) {
      const angle = (deg * Math.PI) / 180 - Math.PI / 2;
      const distance = r + 17 * s;
      ctx.fillText(
        String(deg).padStart(3, '0'),
        cx + Math.cos(angle) * distance,
        cy + Math.sin(angle) * distance,
      );
    }
    ctx.font = monoFont(10 * s, 700);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(196, 181, 253, 0.45)';
    for (let i = 1; i <= 4; i++) {
      ctx.fillText(i === 4 ? '40NM' : `${i * 10}`, cx + (r * i) / 4 - 4 * s, cy - 4 * s);
    }

    ctx.fillStyle = 'rgba(103, 232, 249, 0.9)';
    ctx.fillRect(cx - 3 * s, cy - 3 * s, 6 * s, 6 * s);
    ctx.font = monoFont(12 * s, 800);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(224, 231, 255, 0.8)';
    ctx.fillText('BEG', cx + 8 * s, cy + 6 * s);

    const vignette = ctx.createRadialGradient(
      w / 2,
      h / 2,
      Math.min(w, h) * 0.35,
      w / 2,
      h / 2,
      Math.hypot(w, h) * 0.62,
    );
    vignette.addColorStop(0, 'rgba(5, 5, 10, 0)');
    vignette.addColorStop(1, 'rgba(5, 5, 10, 0.72)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);
  }

  private glowSprite(color: string): HTMLCanvasElement {
    let sprite = this.glowSprites.get(color);
    if (!sprite) {
      sprite = createCanvas(64, 64, 1);
      const ctx = sprite.getContext('2d');
      if (ctx) {
        const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
        gradient.addColorStop(0, withAlpha(color, 1));
        gradient.addColorStop(0.2, withAlpha(color, 0.5));
        gradient.addColorStop(0.5, withAlpha(color, 0.14));
        gradient.addColorStop(1, withAlpha(color, 0));
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, 64, 64);
      }
      this.glowSprites.set(color, sprite);
    }
    return sprite;
  }

  /** Additive soft glow; callers set globalCompositeOperation = 'lighter'. */
  private glow(x: number, y: number, w: number, h: number, color: string, alpha: number): void {
    if (alpha <= 0.002) {
      return;
    }
    this.ctx.globalAlpha = Math.min(1, alpha);
    this.ctx.drawImage(this.glowSprite(color), x - w / 2, y - h / 2, w, h);
  }

  private dotLabel(text: string, pitch: number, color: string, unlitColor?: string): DotLabel {
    const key = `${text}|${pitch.toFixed(2)}|${color}|${unlitColor ?? ''}`;
    let label = this.dotLabels.get(key);
    if (!label) {
      if (this.dotLabels.size > 48) {
        this.dotLabels.clear();
      }
      const width = measureDotText(text, pitch);
      const height = pitch * 7;
      const canvas = createCanvas(width, height, this.dpr);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.scale(this.dpr, this.dpr);
        drawDotText(ctx, text, 0, 0, { pitch, color, unlitColor });
      }
      label = { canvas, width, height };
      this.dotLabels.set(key, label);
    }
    return label;
  }

  private spawnFlyby(airline: Airline, nickname: string | null, now: number): void {
    const leftToRight = Math.random() < 0.65;
    const x = (value: number) => (leftToRight ? value : 1 - value);
    this.flybys.push({
      path: [
        { x: x(rand(-0.12, 0.12)), y: rand(1.05, 1.15) },
        { x: x(rand(0.15, 0.4)), y: rand(0.55, 0.85) },
        { x: x(rand(0.55, 0.8)), y: rand(0.15, 0.45) },
        { x: x(rand(1.15, 1.3)), y: rand(-0.25, 0.05) },
      ],
      airline,
      nickname,
      start: now,
      duration: nickname ? 4600 : 5400,
    });
    if (this.flybys.length > MAX_FLYBYS) {
      this.flybys.shift();
    }
  }

  private burst(x: number, y: number, count: number): void {
    const s = this.scale;
    for (let i = 0; i < count && this.confetti.length < MAX_CONFETTI; i++) {
      const angle = rand(-Math.PI * 0.92, -Math.PI * 0.08);
      const speed = rand(280, 860) * s;
      this.confetti.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        angle: rand(0, TAU),
        spin: rand(-8, 8),
        flip: rand(0, TAU),
        flipSpeed: rand(5, 14),
        age: 0,
        life: rand(2.2, 3.6),
        w: rand(6, 11) * s,
        h: rand(3, 6) * s,
        color: pick(CONFETTI_COLORS),
      });
    }
  }

  private update(now: number, dt: number): void {
    this.sweepAngle = ((now % SWEEP_PERIOD_MS) / SWEEP_PERIOD_MS) * TAU;

    if (now >= this.nextContextRingAt) {
      this.rings.push({
        start: now,
        duration: 4200,
        color: '#22D3EE',
        reach: 1.08,
      });
      this.nextContextRingAt = now + CONTEXT_RING_EVERY_MS;
    }

    if (this.demoEnabled && now - this.lastLiveEventAt >= DEMO_IDLE_MS && now >= this.nextDemoAt) {
      this.spawnFlyby(pick(AIRLINES), null, now);
      this.nextDemoAt = now + rand(8000, 12_000);
    }

    this.flybys = this.flybys.filter((f) => now - f.start < f.duration * (1 + TRAIL));
    this.blips = this.blips.filter((b) => now - b.start < BLIP_LIFE_S * 1000);
    this.rings = this.rings.filter((r) => now - r.start < r.duration);

    const gravity = 900 * this.scale;
    for (const p of this.confetti) {
      p.vy += gravity * dt;
      p.vx *= 1 - 1.1 * dt;
      p.vy *= 1 - 0.5 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;
      p.flip += p.flipSpeed * dt;
      p.age += dt;
    }
    this.confetti = this.confetti.filter((p) => p.age < p.life && p.y < this.height + 40);
  }

  private draw(now: number): void {
    const { ctx, width: w, height: h, dpr } = this;
    const t = now / 1000;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    if (this.background) {
      ctx.drawImage(this.background, 0, 0, w, h);
    }

    ctx.globalCompositeOperation = 'lighter';
    this.drawAurora(t);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    if (this.grid) {
      ctx.drawImage(this.grid, 0, 0, w, h);
    }

    ctx.globalCompositeOperation = 'lighter';
    this.drawContextRings(now);
    this.drawSweep();
    this.drawPatrols(t);
    this.drawBlips(now);
    this.drawFlybys(now);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    this.drawConfetti();
    this.drawHud(now);
  }

  private drawAurora(t: number): void {
    const { width: w, height: h } = this;
    const blobs: [string, number, number, number, number, number][] = [
      [
        '#7C3AED',
        0.3 + 0.12 * Math.sin(t * 0.05),
        0.24 + 0.06 * Math.sin(t * 0.07 + 1),
        1.2,
        0.75,
        0.34,
      ],
      [
        '#4F46E5',
        0.76 + 0.1 * Math.sin(t * 0.04 + 2),
        0.42 + 0.08 * Math.cos(t * 0.05),
        1.05,
        0.85,
        0.3,
      ],
      [
        '#06B6D4',
        0.55 + 0.2 * Math.sin(t * 0.03 + 4),
        0.14 + 0.05 * Math.sin(t * 0.09),
        0.95,
        0.34,
        0.15 + 0.06 * Math.sin(t * 0.21),
      ],
      ['#C026D3', 0.16 + 0.08 * Math.sin(t * 0.06 + 3), 0.88, 0.85, 0.5, 0.13],
    ];
    for (const [color, x, y, sw, sh, alpha] of blobs) {
      this.glow(x * w, y * h, sw * w, sh * h, color, alpha);
    }
  }

  private drawContextRings(now: number): void {
    const { ctx, scale: s, radarX: cx, radarY: cy, radarR: r } = this;
    for (const ring of this.rings) {
      const p = (now - ring.start) / ring.duration;
      const radius = r * ring.reach * (0.04 + 0.96 * easeOutCubic(p));
      const fade = (1 - p) ** 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, TAU);
      ctx.strokeStyle = withAlpha(ring.color, 0.14 * fade);
      ctx.lineWidth = 10 * s;
      ctx.globalAlpha = 1;
      ctx.stroke();
      ctx.strokeStyle = withAlpha(ring.color, 0.7 * fade);
      ctx.lineWidth = 1.6 * s;
      ctx.stroke();
    }
  }

  private drawSweep(): void {
    if (!this.sweep) {
      return;
    }
    const { ctx, radarX: cx, radarY: cy, radarR: r } = this;
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.translate(cx, cy);
    ctx.rotate(this.sweepAngle);
    ctx.drawImage(this.sweep, -r, -r, r * 2, r * 2);
    ctx.restore();
  }

  /** Brightness boost for things the radar sweep has just passed over. */
  private sweepBoost(x: number, y: number): number {
    const angle = Math.atan2(y - this.radarY, x - this.radarX);
    const behind = (((this.sweepAngle - angle) % TAU) + TAU) % TAU;
    return Math.max(0, 1 - behind / 1.4);
  }

  private drawPatrols(t: number): void {
    const { ctx, width: w, height: h, scale: s } = this;
    const trailDots = 16;
    for (const patrol of this.patrols) {
      const at = (time: number, out: Point) => {
        out.x = (patrol.cx + patrol.ax * Math.sin(patrol.fx * time + patrol.phaseX)) * w;
        out.y = (patrol.cy + patrol.ay * Math.sin(patrol.fy * time + patrol.phaseY)) * h;
        return out;
      };
      const head = at(t, { x: 0, y: 0 });
      const brightness = 0.45 + 0.55 * this.sweepBoost(head.x, head.y);
      ctx.fillStyle = patrol.color;
      for (let k = trailDots; k >= 1; k--) {
        const point = at(t - k * 0.32, this.scratch);
        const life = 1 - k / (trailDots + 1);
        ctx.globalAlpha = 0.55 * brightness * life ** 1.6;
        ctx.beginPath();
        ctx.arc(point.x, point.y, (0.7 + 1.5 * life) * s, 0, TAU);
        ctx.fill();
      }
      const ahead = at(t + 0.2, this.scratch);
      const heading = Math.atan2(ahead.y - head.y, ahead.x - head.x);
      this.glow(head.x, head.y, 34 * s, 34 * s, patrol.color, 0.55 * brightness);
      ctx.globalAlpha = Math.min(1, 0.5 + brightness);
      ctx.fillStyle = patrol.color;
      ctx.beginPath();
      for (const [dx, dy] of [
        [6, 0],
        [-4, -5],
        [-4, 5],
      ]) {
        const x = head.x + (Math.cos(heading) * dx - Math.sin(heading) * dy) * s;
        const y = head.y + (Math.sin(heading) * dx + Math.cos(heading) * dy) * s;
        ctx.moveTo(x + 2.1 * s, y);
        ctx.arc(x, y, 2.1 * s, 0, TAU);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private drawBlips(now: number): void {
    const { ctx, scale: s } = this;
    for (const blip of this.blips) {
      const age = (now - blip.start) / 1000;
      const x = this.radarX + Math.cos(blip.angle) * blip.distance * this.radarR;
      const y = this.radarY + Math.sin(blip.angle) * blip.distance * this.radarR;
      const fade = clamp(Math.min(age / 0.3, (BLIP_LIFE_S - age) / 1.2), 0, 1);
      const color = blip.airline.color;

      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5 * s;
      for (let k = 0; k < 2; k++) {
        const p = (age - k * 0.7) / 1.6;
        if (p < 0 || p > 1) {
          continue;
        }
        ctx.globalAlpha = (1 - p) * 0.8;
        ctx.beginPath();
        ctx.arc(x, y, (6 + 36 * easeOutCubic(p)) * s, 0, TAU);
        ctx.stroke();
      }
      this.glow(x, y, 44 * s, 44 * s, color, 0.75 * fade);

      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = fade;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, 4.5 * s, 0, TAU);
      ctx.fill();

      const suffix = ' CHECKED IN';
      ctx.font = monoFont(15 * s, 800);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const nameWidth = ctx.measureText(blip.nickname).width;
      const total = nameWidth + ctx.measureText(suffix).width;
      let labelX = x + 16 * s;
      if (labelX + total > this.width - 12 * s) {
        labelX = x - 16 * s - total;
      }
      ctx.fillStyle = 'rgba(11, 11, 18, 0.6)';
      roundRectPath(ctx, labelX - 7 * s, y - 13 * s, total + 14 * s, 26 * s, 7 * s);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(blip.nickname, labelX, y);
      ctx.fillStyle = 'rgba(196, 181, 253, 0.95)';
      ctx.fillText(suffix, labelX + nameWidth, y);
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 1;
  }

  private drawFlybys(now: number): void {
    const { ctx, width: w, height: h, scale: s } = this;
    const point = this.scratch;
    for (const flyby of this.flybys) {
      const u = (now - flyby.start) / flyby.duration;
      if (u < 0) {
        continue;
      }
      const head = flightEase(Math.min(u, 1));
      const tail = flightEase(clamp(u - TRAIL, 0, 1));
      const xs = flyby.path.map((p) => p.x * w);
      const ys = flyby.path.map((p) => p.y * h);
      const color = flyby.airline.color;
      const intensity = flyby.nickname ? 1 : 0.7;

      ctx.globalCompositeOperation = 'lighter';
      for (const member of FORMATION) {
        const end = head - member.lag;
        if (end <= 0) {
          continue;
        }
        const weight = member.lag === 0 ? 1 : 0.55;
        this.strokeContrail(
          xs,
          ys,
          Math.max(0, tail - member.lag),
          end,
          member.offset * s,
          color,
          weight * intensity,
        );
      }
      if (u >= 1) {
        continue;
      }

      for (const member of FORMATION.slice(1)) {
        const at = head - member.lag;
        if (at <= 0) {
          continue;
        }
        pointOn(xs, ys, at, member.offset * s, point);
        this.glow(point.x, point.y, 30 * s, 30 * s, color, 0.9 * intensity);
        ctx.globalAlpha = intensity;
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(point.x, point.y, 2.6 * s, 0, TAU);
        ctx.fill();
      }

      pointOn(xs, ys, head, 0, point);
      const jetX = point.x;
      const jetY = point.y;
      const angle = Math.atan2(
        bezierSlope(ys[0], ys[1], ys[2], ys[3], head),
        bezierSlope(xs[0], xs[1], xs[2], xs[3], head),
      );
      this.glow(
        jetX - Math.cos(angle) * 12 * s,
        jetY - Math.sin(angle) * 12 * s,
        90 * s,
        90 * s,
        color,
        intensity,
      );
      ctx.globalCompositeOperation = 'source-over';
      this.drawJet(jetX, jetY, angle, color, intensity);
      this.drawFlybyLabel(flyby, jetX, jetY, clamp(Math.min(u / 0.08, (1 - u) / 0.12), 0, 1));
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 1;
  }

  private strokeContrail(
    xs: readonly number[],
    ys: readonly number[],
    from: number,
    to: number,
    offset: number,
    color: string,
    strength: number,
  ): void {
    const { ctx, scale: s } = this;
    const point = this.scratch;
    const steps = 22;
    ctx.beginPath();
    pointOn(xs, ys, from, offset, point);
    const startX = point.x;
    const startY = point.y;
    ctx.moveTo(startX, startY);
    for (let i = 1; i <= steps; i++) {
      pointOn(xs, ys, from + ((to - from) * i) / steps, offset, point);
      ctx.lineTo(point.x, point.y);
    }
    const glow = ctx.createLinearGradient(startX, startY, point.x, point.y);
    glow.addColorStop(0, withAlpha(color, 0));
    glow.addColorStop(1, withAlpha(color, 0.3 * strength));
    ctx.globalAlpha = 1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = glow;
    ctx.lineWidth = 11 * s * Math.sqrt(strength);
    ctx.stroke();
    const core = ctx.createLinearGradient(startX, startY, point.x, point.y);
    core.addColorStop(0, 'rgba(255, 255, 255, 0)');
    core.addColorStop(1, `rgba(255, 255, 255, ${0.85 * strength})`);
    ctx.strokeStyle = core;
    ctx.lineWidth = 2.2 * s * Math.sqrt(strength);
    ctx.stroke();
  }

  /** Geometric arrow craft: accent-coloured edge around a light body, nose along +x. */
  private drawJet(x: number, y: number, angle: number, color: string, alpha: number): void {
    const ctx = this.ctx;
    const size = this.scale * 1.25;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(size, size);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(24, 0);
    ctx.lineTo(-14, 17);
    ctx.lineTo(-6, 0);
    ctx.lineTo(-14, -17);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#F5F5FA';
    ctx.beginPath();
    ctx.moveTo(18, 0);
    ctx.lineTo(-10, 12);
    ctx.lineTo(-3.5, 0);
    ctx.lineTo(-10, -12);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(12, 0);
    ctx.lineTo(-1, 3.2);
    ctx.lineTo(-1, -3.2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawFlybyLabel(flyby: Flyby, x: number, y: number, alpha: number): void {
    if (alpha <= 0) {
      return;
    }
    const { ctx, scale: s } = this;
    const left = x + 26 * s;
    const top = y + 22 * s;
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    if (!flyby.nickname) {
      ctx.font = monoFont(13 * s, 800);
      ctx.fillStyle = 'rgba(196, 181, 253, 0.85)';
      ctx.fillText('DEMO FLIGHT', left, top);
      ctx.globalAlpha = 1;
      return;
    }
    const badge = 22 * s;
    ctx.font = monoFont(16 * s, 800);
    const textWidth = ctx.measureText(flyby.nickname).width;
    ctx.fillStyle = 'rgba(11, 11, 18, 0.65)';
    roundRectPath(
      ctx,
      left - 5 * s,
      top - badge / 2 - 5 * s,
      badge + textWidth + 18 * s,
      badge + 10 * s,
      8 * s,
    );
    ctx.fill();
    drawAirlineBadge(ctx, flyby.airline, left, top - badge / 2, badge);
    ctx.globalAlpha = alpha;
    ctx.font = monoFont(16 * s, 800);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(flyby.nickname, left + badge + 8 * s, top + 1 * s);
    ctx.globalAlpha = 1;
  }

  private drawConfetti(): void {
    const { ctx, dpr } = this;
    for (const p of this.confetti) {
      const cos = Math.cos(p.angle);
      const sin = Math.sin(p.angle);
      const flip = Math.cos(p.flip);
      ctx.globalAlpha = 1 - (p.age / p.life) ** 4;
      ctx.fillStyle = p.color;
      ctx.setTransform(
        dpr * cos,
        dpr * sin,
        -dpr * sin * flip,
        dpr * cos * flip,
        dpr * p.x,
        dpr * p.y,
      );
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
  }

  private drawHud(now: number): void {
    const { ctx, width: w, height: h, scale: s } = this;
    const margin = 26 * s;
    const pitch = clamp(w / 250, 2.2, 7);

    const pulse = 0.55 + 0.45 * Math.sin(now / 280);
    const dotX = margin + pitch * 1.2;
    const dotY = margin + pitch * 3.5;
    ctx.globalCompositeOperation = 'lighter';
    this.glow(dotX, dotY, pitch * 10, pitch * 10, '#EF4444', 0.6 * pulse);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.6 + 0.4 * pulse;
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.arc(dotX, dotY, pitch * 1.2, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;

    const title = this.dotLabel('LIVE BELGRADE AIRSPACE', pitch, '#F5F3FF');
    const titleX = margin + pitch * 4;
    ctx.drawImage(
      title.canvas,
      titleX,
      margin,
      title.canvas.width / this.dpr,
      title.canvas.height / this.dpr,
    );
    ctx.font = monoFont(Math.max(11, pitch * 2.6), 700);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(196, 181, 253, 0.75)';
    ctx.fillText(
      'BEG  44°49′N 20°28′E  ·  JETBRAINS AIR SQUADRON COMMAND',
      titleX,
      margin + title.height + pitch * 2,
    );

    const stats = this.options.stats();
    const counterPitch = pitch * 0.62;
    const pad = (n: number) => String(Math.max(0, Math.floor(n))).padStart(3, '0');
    const lines = [`PILOTS ${pad(stats.pilots)}`, `FLIGHTS ${pad(stats.flights)}`];
    lines.forEach((text, index) => {
      const label = this.dotLabel(text, counterPitch, '#A5F3FC', 'rgba(255, 255, 255, 0.07)');
      ctx.drawImage(
        label.canvas,
        w - margin - label.width,
        margin + index * (label.height + counterPitch * 3),
        label.canvas.width / this.dpr,
        label.canvas.height / this.dpr,
      );
    });

    const markHeight = 44 * s;
    const markWidth = markHeight * WORDMARK_ASPECT;
    ctx.globalAlpha = 0.92;
    drawAirWordmark(
      ctx,
      w - margin - markWidth / 2,
      h - margin - markHeight / 2,
      markHeight,
      '#F5F5FA',
    );
    ctx.globalAlpha = 1;
  }
}
