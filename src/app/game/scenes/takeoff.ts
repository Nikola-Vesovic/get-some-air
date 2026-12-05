import { Airline, getAirline } from '../../../../shared/airlines';
import { Dot, wordmarkDots } from '../../graphics/brand';
import { COLORS, monoFont } from '../../graphics/palette';
import { CONFIG } from '../config';
import { AGENTS, CRAFT_DOT_COUNT, craftDotTargets, drawLeadCraft, drawWingman, wingmanDotTargets } from '../craft';
import {
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  invLerp,
  lerp,
  rand,
  TAU,
} from '../engine/math';
import { createCanvas } from '../engine/sprite-cache';
import { RunSession } from '../session';
import { GameContext, Scene } from './scene';
import { laneCenter, Sky } from './sky';
import { Stage2Air } from './stage2-air';

/** One LED dot of the Air sign: sign → giant AIR logo → part of the squadron. */
interface FlyingDot {
  x: number;
  y: number;
  r: number;
  sx: number;
  sy: number;
  r0: number;
  wx: number;
  wy: number;
  wr: number;
  tx: number;
  ty: number;
  r1: number;
  bulge: number;
  delay: number;
  spin: number;
}

/** A piece of the 8-bit office, breaking away. */
interface Shard {
  sx: number;
  sy: number;
  size: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  spin: number;
  delay: number;
}

const TL = CONFIG.timeline;
const DURATION = TL.stage2Start - TL.takeoffAt;
const WORD_LINES = [
  ["WE'RE", 'UP', 'IN'],
  ['THE', 'AIR', 'NOW!'],
];
/** When the dots lock into the giant AIR logo (the big beat: flash, chord drop, new music). */
const LOCK_AT = 1.0;
/** When the logo's dots peel off to become the squadron. */
const SWIRL_AT = 1.85;
const HEADLINE_AT = 2.2;
/** Pixel size of the new sky while it "remasters" from chunky 8-bit into HD. */
const MOSAIC_STEPS = [14, 10, 7, 5, 3, 2];
const SHARD_COLS = 9;

/**
 * 26.5–30.0 s, the remaster. The 8-bit office shatters into pixel tiles, the LED dots of the Air
 * sign fly up and lock into a giant glowing AIR logo, the sky resolves from chunky pixels into
 * HD, and the logo's dots swirl down into the lead craft and Junie.
 */
export class TakeoffScene implements Scene {
  readonly id = 'takeoff';
  private tau = 0;
  private readonly sky: Sky;
  private readonly dots: FlyingDot[] = [];
  private readonly shards: Shard[] = [];
  private readonly airline: Airline;
  private readonly leadX: number;
  private readonly leadY: number;
  private readonly wingX: number;
  private readonly wingY: number;
  private readonly logo: { x: number; y: number; height: number };
  private remastered = false;
  private locked = false;
  private mosaic: HTMLCanvasElement | null = null;

  constructor(
    private readonly game: GameContext,
    private readonly session: RunSession,
    private readonly snapshot: HTMLCanvasElement,
    signDots: Dot[],
    private readonly impact: { x: number; y: number },
    groundY: number,
  ) {
    const { width, height } = game.view;
    this.airline = getAirline(session.pilot.airline);
    this.sky = new Sky(game.sprites, game.view);
    this.sky.brightness = 0;
    this.leadX = width / 2;
    this.leadY = height * 0.8;
    this.wingX = laneCenter(1);
    this.wingY = this.leadY + 36;
    this.logo = { x: width / 2, y: height * 0.42, height: 190 };
    void groundY;

    // Dot k of the sign becomes dot k of the giant logo, so the AIR shape is kept in flight.
    const logoDots = wordmarkDots(this.logo.x, this.logo.y, this.logo.height);
    const craftTargets = craftDotTargets(this.leadX, this.leadY).sort((a, b) => a.x - b.x);
    const wingTargets = wingmanDotTargets(this.wingX, this.wingY).sort((a, b) => a.x - b.x);
    const order = signDots.map((_, i) => i).sort((a, b) => logoDots[a].x - logoDots[b].x);
    order.forEach((k, rank) => {
      const sign = signDots[k];
      const big = logoDots[k];
      const wing = rank < wingTargets.length;
      const target = wing ? wingTargets[rank] : craftTargets[Math.min(rank - wingTargets.length, CRAFT_DOT_COUNT - 1)];
      this.dots.push({
        x: sign.x,
        y: sign.y,
        r: sign.r,
        sx: sign.x,
        sy: sign.y,
        r0: Math.max(2, sign.r),
        wx: big.x,
        wy: big.y,
        wr: big.r,
        tx: target.x,
        ty: target.y,
        r1: wing ? 3.2 : 3.8,
        bulge: rand(-90, 90),
        delay: rand(0, 0.18),
        spin: Math.random() < 0.5 ? -1 : 1,
      });
    });

    const size = width / SHARD_COLS;
    const rows = Math.ceil(height / size);
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < SHARD_COLS; col++) {
        const cx = (col + 0.5) * size;
        const cy = (row + 0.5) * size;
        const dx = cx - impact.x;
        const dy = cy - impact.y;
        const dist = Math.hypot(dx, dy) || 1;
        const push = rand(260, 620);
        this.shards.push({
          sx: col * size,
          sy: row * size,
          size,
          x: cx,
          y: cy,
          vx: (dx / dist) * push + rand(-60, 60),
          vy: (dy / dist) * push * 0.6 - rand(80, 260),
          rot: 0,
          spin: rand(-5, 5),
          delay: dist / 2600,
        });
      }
    }
  }

  get backdrop(): string {
    return this.sky.brightness < 0.5 ? '#0E0B14' : COLORS.skyBottom;
  }

  enter(): void {
    const { width, height } = this.game.view;
    // The giant bug is blown away with the old world.
    for (let i = 0; i < 7; i++) {
      this.game.particles.burst((i + 0.5) * (width / 7), height - 60, {
        count: 7,
        color: ['#2E1C12', '#5C3A22', '#7A4A28', '#1A100A'],
        speed: [260, 620],
        size: [8, 20],
        life: [0.6, 1.1],
        shape: 'square',
        angle: -Math.PI / 2,
        spread: 2.4,
        gravity: 900,
        drag: 1,
      });
    }
  }

  update(dt: number): void {
    this.tau += dt;
    this.session.elapsed = TL.takeoffAt + this.tau;
    const tau = this.tau;
    this.sky.brightness = easeOutCubic(invLerp(LOCK_AT, LOCK_AT + 0.9, tau));
    this.sky.update(dt, 300 * invLerp(LOCK_AT, SWIRL_AT, tau));

    if (!this.remastered && tau >= 0.35) {
      this.remastered = true;
      this.game.audio.sfx('remaster');
    }
    if (!this.locked && tau >= LOCK_AT) {
      this.locked = true;
      this.game.audio.chordDrop();
      this.game.audio.playMusic('air');
      this.game.shake(10);
      for (const d of this.dots) {
        this.game.particles.burst(d.wx, d.wy, {
          count: 2,
          color: ['#FFF6DA', '#FFB238', '#A5F3FC'],
          speed: [120, 420],
          size: [3, 6],
          life: [0.4, 0.9],
          shape: 'spark',
          additive: true,
        });
      }
    }

    for (const shard of this.shards) {
      const t = tau - shard.delay;
      if (t <= 0) {
        continue;
      }
      shard.vy += 1500 * dt;
      shard.x += shard.vx * dt;
      shard.y += shard.vy * dt;
      shard.rot += shard.spin * dt;
    }

    for (const d of this.dots) {
      if (tau < LOCK_AT) {
        const e = easeInOutCubic(invLerp(0.05 + d.delay * 0.5, LOCK_AT - 0.05, tau));
        const bend = Math.sin(e * Math.PI) * d.bulge;
        const dx = d.wx - d.sx;
        const dy = d.wy - d.sy;
        const len = Math.hypot(dx, dy) || 1;
        d.x = lerp(d.sx, d.wx, e) - (dy / len) * bend;
        d.y = lerp(d.sy, d.wy, e) + (dx / len) * bend;
        d.r = lerp(d.r0, d.wr, e);
      } else if (tau < SWIRL_AT) {
        const pulse = 1 + 0.12 * Math.sin((tau - LOCK_AT) * 14 + d.wx * 0.05);
        d.x = d.wx;
        d.y = d.wy;
        d.r = d.wr * pulse;
      } else {
        const e = easeInOutCubic(invLerp(SWIRL_AT + d.delay, SWIRL_AT + 0.7 + d.delay * 0.4, tau));
        const dx = d.tx - d.wx;
        const dy = d.ty - d.wy;
        const len = Math.hypot(dx, dy) || 1;
        const bend = Math.sin(e * Math.PI) * d.bulge * 1.4;
        d.x = lerp(d.wx, d.tx, e) - (dy / len) * bend;
        d.y = lerp(d.wy, d.ty, e) + (dx / len) * bend;
        d.r = lerp(d.wr, d.r1, e);
      }
    }

    if (tau >= DURATION) {
      this.game.goTo(
        new Stage2Air(this.game, this.session, this.sky, { x: this.leadX, y: this.leadY }),
      );
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    const { width, height } = this.game.view;
    const tau = this.tau;
    if (tau >= LOCK_AT) {
      this.renderSky(ctx, tau);
    }
    this.renderRays(ctx, tau);
    this.renderShards(ctx, tau);
    this.renderRings(ctx, tau);
    this.game.particles.render(ctx);
    this.renderCrafts(ctx, tau);
    this.renderDots(ctx, tau);
    this.sky.renderClouds(ctx, 1, invLerp(SWIRL_AT, SWIRL_AT + 0.8, tau));
    this.renderHeadline(ctx, tau);

    const opening = tau < 0.04 ? 0.85 : 0.85 * (1 - easeOutCubic(invLerp(0.04, 0.3, tau)));
    const lock = tau >= LOCK_AT ? 0.7 * (1 - easeOutCubic(invLerp(LOCK_AT, LOCK_AT + 0.45, tau))) : 0;
    const flash = Math.max(opening, lock);
    if (flash > 0) {
      ctx.fillStyle = `rgba(255, 250, 235, ${flash})`;
      ctx.fillRect(0, 0, width, height);
    }
  }

  /** The new world arrives low-res and sharpens step by step: the "remaster". */
  private renderSky(ctx: CanvasRenderingContext2D, tau: number): void {
    const step = Math.floor(invLerp(LOCK_AT, LOCK_AT + 0.75, tau) * MOSAIC_STEPS.length);
    const block = step < MOSAIC_STEPS.length ? MOSAIC_STEPS[step] : 1;
    if (block <= 1) {
      this.sky.renderBackground(ctx);
      this.sky.renderClouds(ctx, 0);
      return;
    }
    const { width, height } = this.game.view;
    const w = Math.ceil(width / block);
    const h = Math.ceil(height / block);
    if (!this.mosaic) {
      this.mosaic = createCanvas(w, h);
    } else if (this.mosaic.width !== w || this.mosaic.height !== h) {
      this.mosaic.width = w;
      this.mosaic.height = h;
    }
    const small = this.mosaic.getContext('2d')!;
    small.setTransform(1 / block, 0, 0, 1 / block, 0, 0);
    this.sky.renderBackground(small);
    this.sky.renderClouds(small, 0);
    const smoothing = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.mosaic, 0, 0, w * block, h * block);
    ctx.imageSmoothingEnabled = smoothing;
  }

  /** Light rays turning behind the logo while it forms, fading as daylight arrives. */
  private renderRays(ctx: CanvasRenderingContext2D, tau: number): void {
    const strength = invLerp(0.1, LOCK_AT, tau) * (1 - invLerp(SWIRL_AT - 0.2, SWIRL_AT + 0.5, tau));
    if (strength <= 0) {
      return;
    }
    const { x, y } = this.logo;
    const reach = this.game.view.height * 1.1;
    const rays = 16;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(x, y);
    ctx.rotate(tau * 0.5);
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * TAU;
      ctx.fillStyle = i % 2 === 0 ? `rgba(255, 178, 56, ${0.16 * strength})` : `rgba(165, 243, 252, ${0.1 * strength})`;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, reach, a, a + TAU / rays / 2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    this.game.sprites.drawGlow(ctx, '#FFB238', x, y, 260 + 40 * Math.sin(tau * 6), 0.55 * strength);
    this.game.sprites.drawGlow(ctx, '#A5F3FC', x, y, 170, 0.45 * strength);
    ctx.restore();
  }

  /** The 8-bit office breaking into tiles and falling away. */
  private renderShards(ctx: CanvasRenderingContext2D, tau: number): void {
    const fade = 1 - invLerp(0.55, 1.35, tau);
    if (fade <= 0) {
      return;
    }
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = fade;
    for (const s of this.shards) {
      const broken = tau > s.delay;
      ctx.save();
      ctx.translate(s.x, s.y);
      if (broken) {
        ctx.rotate(s.rot);
        const shrink = 1 - 0.35 * invLerp(s.delay, s.delay + 1, tau);
        ctx.scale(shrink, shrink);
      }
      ctx.drawImage(this.snapshot, s.sx, s.sy, s.size, s.size, -s.size / 2, -s.size / 2, s.size + 0.5, s.size + 0.5);
      ctx.restore();
    }
    ctx.restore();
  }

  private renderRings(ctx: CanvasRenderingContext2D, tau: number): void {
    const rings: Array<[number, number, number, string]> = [
      [0, this.impact.x, this.impact.y, '255, 236, 190'],
      [LOCK_AT, this.logo.x, this.logo.y, '255, 255, 255'],
      [LOCK_AT + 0.14, this.logo.x, this.logo.y, '165, 243, 252'],
    ];
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [start, x, y, rgb] of rings) {
      const p = invLerp(start, start + 0.8, tau);
      if (p <= 0 || p >= 1) {
        continue;
      }
      ctx.strokeStyle = `rgba(${rgb}, ${1 - p})`;
      ctx.lineWidth = 24 * (1 - p) + 2;
      ctx.beginPath();
      ctx.arc(x, y, easeOutCubic(p) * 900, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }

  private renderDots(ctx: CanvasRenderingContext2D, tau: number): void {
    const fade = 1 - invLerp(SWIRL_AT + 0.75, SWIRL_AT + 1.05, tau);
    if (fade <= 0) {
      return;
    }
    const locked = tau >= LOCK_AT;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // Amber LED glow while flying in; a tight white halo once the logo is locked.
    const glowAlpha = (locked ? 0.55 * (1 - invLerp(SWIRL_AT, SWIRL_AT + 0.5, tau)) : 0.9) * fade;
    if (glowAlpha > 0.02) {
      for (const d of this.dots) {
        const color = locked ? '#FFFFFF' : '#FFB238';
        this.game.sprites.drawGlow(ctx, color, d.x, d.y, d.r * (locked ? 1.9 : 2.6) + 4, glowAlpha);
      }
    }
    ctx.restore();
    // Once locked, the dots are the real Air logo: dark dots, crisp on the bright sky.
    ctx.fillStyle = locked ? COLORS.ink : '#FFD27A';
    ctx.globalAlpha = fade;
    const path = new Path2D();
    for (const d of this.dots) {
      path.moveTo(d.x + d.r, d.y);
      path.arc(d.x, d.y, d.r, 0, TAU);
    }
    ctx.fill(path);
    ctx.globalAlpha = 1;
  }

  private renderCrafts(ctx: CanvasRenderingContext2D, tau: number): void {
    const alpha = invLerp(SWIRL_AT + 0.6, SWIRL_AT + 0.95, tau);
    if (alpha <= 0) {
      return;
    }
    const trail = invLerp(SWIRL_AT + 0.8, DURATION, tau);
    if (trail > 0) {
      for (const [x, y, color] of [
        [this.leadX, this.leadY + 34, this.airline.color],
        [this.wingX, this.wingY + 20, AGENTS[0].color],
      ] as const) {
        const g = ctx.createLinearGradient(0, y, 0, y + 260 * trail);
        g.addColorStop(0, color);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.strokeStyle = g;
        ctx.lineWidth = 6;
        ctx.globalAlpha = 0.8 * alpha;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 260 * trail);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    drawLeadCraft(ctx, this.leadX, this.leadY, 72, this.airline, { alpha, time: tau });
    drawWingman(ctx, this.wingX, this.wingY, 34, AGENTS[0], { alpha });
  }

  private renderHeadline(ctx: CanvasRenderingContext2D, tau: number): void {
    if (tau < HEADLINE_AT - 0.05) {
      return;
    }
    const { width, height } = this.game.view;
    const exit = invLerp(DURATION - 0.38, DURATION, tau);
    ctx.save();
    ctx.font = monoFont(60, 800);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';
    let index = 0;
    WORD_LINES.forEach((words, line) => {
      const gap = 22;
      const widths = words.map((w) => ctx.measureText(w).width);
      const total = widths.reduce((a, b) => a + b, 0) + gap * (words.length - 1);
      let x = (width - total) / 2;
      const y = height * 0.3 + line * 74;
      words.forEach((word, i) => {
        const start = HEADLINE_AT + index * 0.07;
        const p = invLerp(start, start + 0.34, tau);
        const e = easeOutBack(p);
        const offset = (1 - e) * 380 - exit * exit * width * 1.3;
        const alpha = invLerp(start, start + 0.12, tau) * (1 - exit);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(x + offset, y);
        ctx.transform(1, 0, -(1 - Math.min(1, e)) * 0.5, 1, 0, 0);
        ctx.lineWidth = 9;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.strokeText(word, 0, 0);
        ctx.fillStyle = COLORS.ink;
        ctx.fillText(word, 0, 0);
        if (word === 'AIR') {
          ctx.fillStyle = this.airline.color;
          for (let d = 0; d < 7; d++) {
            ctx.beginPath();
            ctx.arc(6 + d * ((widths[i] - 12) / 6), 38, 4, 0, TAU);
            ctx.fill();
          }
        }
        ctx.restore();
        x += widths[i] + gap;
        index++;
      });
    });
    ctx.restore();
  }
}
