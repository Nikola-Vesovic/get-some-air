import { wordmarkDots, Dot } from '../../graphics/brand';
import { PixelBuffer, PX, RETRO } from './pixel';

/** Perspective constants shared by everything on the Stage 1 floor. */
export const DEPTH = 6;
export const LANE_W = 160;
export const WALL_X = 1.9;
/** Ceiling height in world units (logical units at depth scale 1). */
export const CEILING = 825;

const TILE_DEPTH = 3.2;
const CEILING_TILE = 2.4;
const LIGHT_SPACING = 7.5;
const LIGHT_LENGTH = 1.6;
const FEATURE_SPACING = 17;

export interface CorridorFrame {
  width: number;
  height: number;
  horizonY: number;
  baseY: number;
  /** World distance travelled so far (patterns scroll with it). */
  distance: number;
  /** Depth of the far wall: the dark corridor end, or the doors during the runway. */
  zEnd: number;
  /** 0 → normal office, 1 → runway markings and the exit doors. */
  runway: number;
  time: number;
  /** The LED dots of the Air sign (switched off once they fly away at takeoff). */
  signLit?: boolean;
}

export interface Projection {
  x: number;
  y: number;
  s: number;
}

export function shadeFor(z: number): 0 | 1 | 2 | 3 {
  return z < 14 ? 0 : z < 28 ? 1 : z < 46 ? 2 : 3;
}

function frac(value: number): number {
  return value - Math.floor(value);
}

/** Pseudo-3D 80s office corridor, drawn like the arcade racers of the time: rows for the floor
 * and ceiling, columns for the walls, all straight into a low-resolution pixel buffer. */
export class Corridor {
  constructor(private readonly buffer: PixelBuffer) {}

  project(frame: CorridorFrame, lx: number, z: number, height = 0): Projection {
    const s = DEPTH / (DEPTH + z);
    const camH = frame.baseY - frame.horizonY;
    return {
      x: frame.width / 2 + lx * LANE_W * s,
      y: frame.horizonY + (camH - height) * s,
      s,
    };
  }

  render(frame: CorridorFrame): void {
    this.renderCeiling(frame);
    this.renderFloor(frame);
    this.renderWalls(frame);
    this.renderFarWall(frame);
  }

  /** The 37 LED dots of the Air sign above the exit doors, in logical screen coordinates. */
  signDots(frame: CorridorFrame): Dot[] {
    const sign = this.signGeometry(frame);
    return wordmarkDots(sign.cx, sign.cy, sign.dotHeight);
  }

  private signGeometry(frame: CorridorFrame): { cx: number; cy: number; dotHeight: number; s: number } {
    const p = this.project(frame, 0, frame.zEnd, 690);
    return { cx: p.x, cy: p.y, dotHeight: 150 * p.s, s: p.s };
  }

  private renderCeiling(frame: CorridorFrame): void {
    const buf = this.buffer;
    const cx = frame.width / 2 / PX;
    const camH = frame.baseY - frame.horizonY;
    const rise = CEILING - camH;
    const sEnd = DEPTH / (DEPTH + frame.zEnd);
    const rows = Math.ceil(frame.horizonY / PX);
    for (let j = 0; j < rows; j++) {
      const y = (j + 0.5) * PX;
      const s = (frame.horizonY - y) / rise;
      if (s <= sEnd) {
        continue;
      }
      const z = DEPTH / s - DEPTH;
      const u = frame.distance + z;
      const shade = shadeFor(z);
      const unit = (LANE_W * s) / PX;
      const half = WALL_X * unit;
      const rowSpan = (DEPTH * PX) / (s * s * rise);
      const gridRow = z < 18 && frac(u / CEILING_TILE) < Math.min(0.5, rowSpan / CEILING_TILE);
      buf.span(cx - half, cx + half, j, gridRow ? RETRO.ceilingLine : RETRO.ceiling[shade]);
      if (z < 30) {
        for (const lx of [-1.2, -0.6, 0.6, 1.2]) {
          buf.rect(cx + lx * unit, j, 1, 1, RETRO.ceilingLine);
        }
      }
      const index = Math.floor(u / LIGHT_SPACING);
      const local = u - index * LIGHT_SPACING;
      if (local < LIGHT_LENGTH) {
        const edge = local < 0.18 || local > LIGHT_LENGTH - 0.18;
        const flickering = ((index % 6) + 6) % 6 === 4;
        const off = flickering && Math.sin(frame.time * 31 + index) > 0.55;
        const color = edge ? RETRO.lightFrame : off ? RETRO.lightOff : RETRO.light;
        buf.span(cx - 0.55 * unit, cx + 0.55 * unit, j, color);
      }
    }
  }

  private renderFloor(frame: CorridorFrame): void {
    const buf = this.buffer;
    const cx = frame.width / 2 / PX;
    const camH = frame.baseY - frame.horizonY;
    const sEnd = DEPTH / (DEPTH + frame.zEnd);
    for (let j = Math.floor(frame.horizonY / PX); j < buf.height; j++) {
      const y = (j + 0.5) * PX;
      const s = (y - frame.horizonY) / camH;
      if (s <= sEnd) {
        continue;
      }
      const z = DEPTH / s - DEPTH;
      const u = frame.distance + z;
      const shade = shadeFor(z);
      const unit = (LANE_W * s) / PX;
      const row = z > 44 ? 0 : Math.floor(u / TILE_DEPTH);
      buf.span(cx - WALL_X * unit, cx - 1.5 * unit, j, RETRO.gutter[shade]);
      buf.span(cx + 1.5 * unit, cx + WALL_X * unit, j, RETRO.gutter[shade]);
      for (let k = 0; k < 3; k++) {
        const color = (row + k) & 1 ? RETRO.floorB[shade] : RETRO.floorA[shade];
        buf.span(cx + (k - 1.5) * unit, cx + (k - 0.5) * unit, j, color);
      }
      if (frame.runway > 0) {
        if (frac(u / 4) < 0.45) {
          buf.span(cx - 0.07 * unit, cx + 0.07 * unit, j, RETRO.cream);
        }
        if (frac(u / 3) < 0.18) {
          const blink = Math.floor(frame.time * 6 - u / 3) & 1;
          const color = blink ? RETRO.amber : '#8A5A1A';
          buf.span(cx - 1.66 * unit, cx - 1.56 * unit, j, color);
          buf.span(cx + 1.56 * unit, cx + 1.66 * unit, j, color);
        }
      }
    }
  }

  private renderWalls(frame: CorridorFrame): void {
    const buf = this.buffer;
    const cx = frame.width / 2;
    const camH = frame.baseY - frame.horizonY;
    const xw = WALL_X * LANE_W;
    const sEnd = DEPTH / (DEPTH + frame.zEnd);
    for (let i = 0; i < buf.width; i++) {
      const dx = (i + 0.5) * PX - cx;
      const side = dx < 0 ? -1 : 1;
      const s = Math.abs(dx) / xw;
      if (s <= sEnd) {
        continue;
      }
      const z = DEPTH / s - DEPTH;
      const u = frame.distance + z;
      const shade = shadeFor(z);
      const yOf = (h: number) => (frame.horizonY + (camH - h) * s) / PX;
      const grooved = z < 25 && frac(u / 1.1) < 0.16;
      buf.column(i, yOf(28), yOf(0), RETRO.baseboard);
      buf.column(i, yOf(330), yOf(28), grooved ? RETRO.groove : RETRO.wood[shade]);
      buf.column(i, yOf(352), yOf(330), RETRO.rail);
      buf.column(i, yOf(800), yOf(352), RETRO.paint[shade]);
      buf.column(i, yOf(CEILING), yOf(800), RETRO.crown);

      // Slim framed pictures only, so nothing on the walls competes with the lanes.
      const block = Math.floor(u / FEATURE_SPACING);
      const local = u - block * FEATURE_SPACING - (side < 0 ? 5 : 13);
      if (local >= 0 && local < 0.75) {
        this.renderPicture(buf, i, local, (block + (side < 0 ? 0 : 1)) % 3, yOf);
      }
    }
  }

  private renderPicture(
    buf: PixelBuffer,
    column: number,
    d: number,
    kind: number,
    yOf: (h: number) => number,
  ): void {
    if (d < 0.08 || d > 0.67) {
      buf.column(column, yOf(660), yOf(440), RETRO.ink);
      return;
    }
    const palettes = [
      ['#2E3A6E', '#7B4B94', '#E07A3F', '#F2C14E'],
      ['#3F6F8F', '#6FA3BF', '#4E7A4A', '#7FA65A'],
      ['#5A3A5E', '#B0566A', '#E8A87C', '#F4D58D'],
    ];
    const [a, b, c, e] = palettes[kind];
    buf.column(column, yOf(650), yOf(450), a);
    buf.column(column, yOf(560), yOf(520), b);
    buf.column(column, yOf(520), yOf(485), c);
    buf.column(column, yOf(485), yOf(450), e);
  }

  private renderFarWall(frame: CorridorFrame): void {
    const buf = this.buffer;
    const s = DEPTH / (DEPTH + frame.zEnd);
    const camH = frame.baseY - frame.horizonY;
    const toX = (lx: number) => (frame.width / 2 + lx * LANE_W * s) / PX;
    const toY = (h: number) => (frame.horizonY + (camH - h) * s) / PX;
    const left = toX(-WALL_X);
    const right = toX(WALL_X);
    const top = toY(CEILING);
    const bottom = toY(0);
    if (frame.runway <= 0) {
      buf.rect(left, top, right - left, bottom - top, RETRO.backWall);
      return;
    }
    buf.rect(left, top, right - left, bottom - top, RETRO.paint[shadeFor(frame.zEnd)]);
    buf.rect(left, toY(28), right - left, bottom - toY(28), RETRO.baseboard);
    // Double exit doors.
    const d0 = toX(-0.8);
    const d1 = toX(0.8);
    const dTop = toY(540);
    buf.rect(d0 - 1, dTop - 1, d1 - d0 + 2, bottom - dTop + 1, RETRO.doorFrame);
    buf.rect(d0, dTop, d1 - d0, bottom - dTop, '#6E7C86');
    buf.rect((d0 + d1) / 2 - 0.5, dTop, 1, bottom - dTop, RETRO.doorFrame);
    for (const lx of [-0.4, 0.4]) {
      const wx = toX(lx);
      const ww = Math.max(1, (0.32 * LANE_W * s) / PX);
      buf.rect(wx - ww / 2, toY(450), ww, toY(360) - toY(450), RETRO.doorWindow);
      buf.rect(toX(lx - 0.3), toY(250), toX(0.6) - toX(0), Math.max(1, toY(230) - toY(250)), '#C9CED2');
    }
    // LED dot-matrix sign with the Air wordmark.
    const p0 = toX(-0.95);
    const p1 = toX(0.95);
    const pTop = toY(790);
    const pBottom = toY(590);
    buf.rect(p0 - 1, pTop - 1, p1 - p0 + 2, pBottom - pTop + 2, RETRO.ink);
    buf.rect(p0, pTop, p1 - p0, pBottom - pTop, RETRO.ledPanel);
    if (frame.signLit === false) {
      return;
    }
    const ctx = buf.ctx;
    ctx.fillStyle = RETRO.led;
    for (const dot of this.signDots(frame)) {
      const size = Math.max(1, Math.round((dot.r * 2) / PX));
      ctx.fillRect(Math.round(dot.x / PX - size / 2), Math.round(dot.y / PX - size / 2), size, size);
    }
  }
}
