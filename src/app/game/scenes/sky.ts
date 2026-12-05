import { COLORS } from '../../graphics/palette';
import { CONFIG } from '../config';
import { clamp, rand, randInt } from '../engine/math';
import { SpriteCache } from '../engine/sprite-cache';
import { View } from '../engine/view';

const LANES = CONFIG.stage2.lanes;
const LANE_WIDTH = CONFIG.stage2.laneWidth;
const LANE_MARGIN = (CONFIG.world.width - LANES * LANE_WIDTH) / 2;

export function laneCenter(lane: number): number {
  return LANE_MARGIN + LANE_WIDTH / 2 + lane * LANE_WIDTH;
}

export function nearestLane(x: number): number {
  return clamp(Math.round((x - LANE_MARGIN - LANE_WIDTH / 2) / LANE_WIDTH), 0, LANES - 1);
}

export const SKY_MIN_X = laneCenter(0);
export const SKY_MAX_X = laneCenter(LANES - 1);

interface Cloud {
  x: number;
  y: number;
  scale: number;
  parallax: number;
  variant: number;
  layer: 0 | 1;
  alpha: number;
}

/** Bright daylight sky shared by the takeoff and Stage 2, so cloud positions carry over. */
export class Sky {
  /** 0 = still the dark ground palette, 1 = full daylight. */
  brightness = 1;
  private clouds: Cloud[] = [];

  constructor(
    private readonly sprites: SpriteCache,
    private readonly view: View,
  ) {
    for (let i = 0; i < 9; i++) {
      this.clouds.push(this.createCloud(rand(-100, view.height), i < 6 ? 0 : 1));
    }
  }

  update(dt: number, scrollSpeed: number): void {
    for (const cloud of this.clouds) {
      cloud.y += scrollSpeed * cloud.parallax * dt;
      if (cloud.y > this.view.height + 120) {
        Object.assign(cloud, this.createCloud(-200 - rand(0, 200), cloud.layer));
      }
    }
  }

  renderBackground(ctx: CanvasRenderingContext2D): void {
    const { width, height } = this.view;
    const g = ctx.createLinearGradient(0, 0, 0, height);
    g.addColorStop(0, COLORS.skyTop);
    g.addColorStop(0.55, '#CFE8FF');
    g.addColorStop(1, COLORS.skyBottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
    if (this.brightness < 1) {
      ctx.globalAlpha = 1 - this.brightness;
      ctx.fillStyle = COLORS.charcoal;
      ctx.fillRect(0, 0, width, height);
      ctx.globalAlpha = 1;
    }
  }

  renderClouds(ctx: CanvasRenderingContext2D, layer: 0 | 1, alpha = 1): void {
    for (const cloud of this.clouds) {
      if (cloud.layer !== layer) {
        continue;
      }
      const sprite = this.sprites.cloud(cloud.variant);
      ctx.globalAlpha = cloud.alpha * alpha * this.brightness;
      const w = sprite.width * cloud.scale;
      const h = sprite.height * cloud.scale;
      ctx.drawImage(sprite, cloud.x - w / 2, cloud.y - h / 2, w, h);
    }
    ctx.globalAlpha = 1;
  }

  /** Dotted worktree lane guides; occupied lanes get a soft highlight band. */
  renderLanes(ctx: CanvasRenderingContext2D, occupied: ReadonlySet<number>, offset: number): void {
    const { height } = this.view;
    for (const lane of occupied) {
      const x = laneCenter(lane);
      const g = ctx.createLinearGradient(0, height * 0.35, 0, height);
      g.addColorStop(0, 'rgba(25, 25, 28, 0)');
      g.addColorStop(1, 'rgba(25, 25, 28, 0.06)');
      ctx.fillStyle = g;
      ctx.fillRect(x - LANE_WIDTH / 2 + 4, 0, LANE_WIDTH - 8, height);
    }
    ctx.fillStyle = 'rgba(25, 25, 28, 0.16)';
    const spacing = 22;
    const start = (offset % spacing) - spacing;
    const dots = new Path2D();
    for (let i = 0; i <= LANES; i++) {
      const x = LANE_MARGIN + i * LANE_WIDTH;
      for (let y = start; y < height; y += spacing) {
        dots.moveTo(x + 1.8, y);
        dots.arc(x, y, 1.8, 0, Math.PI * 2);
      }
    }
    ctx.fill(dots);
  }

  private createCloud(y: number, layer: 0 | 1): Cloud {
    return {
      x: rand(-40, this.view.width + 40),
      y,
      scale: layer === 0 ? rand(0.55, 0.95) : rand(0.9, 1.3),
      parallax: layer === 0 ? rand(0.35, 0.55) : rand(1.15, 1.4),
      variant: randInt(0, 5),
      layer,
      alpha: layer === 0 ? rand(0.65, 0.95) : rand(0.35, 0.5),
    };
  }
}
