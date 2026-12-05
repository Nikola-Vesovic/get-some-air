import { glyphRows } from '../../graphics/dot-font';
import { createCanvas } from '../engine/sprite-cache';

/** Logical units per retro pixel: Stage 1 is drawn at 1/PX resolution and scaled up with hard edges. */
export const PX = 4;

/** A muted, warm 80s-office palette — no glow, no neon. */
export const RETRO = {
  void: '#120D0A',
  ink: '#1E1914',
  cream: '#F6EFD8',
  creamShade: '#D9CFB2',
  amber: '#F2B33D',
  red: '#D9483B',
  coffee: '#5A3418',
  coffeeLight: '#8A5528',
  crema: '#C08850',
  floorA: ['#CDBB93', '#B9A781', '#A2916F', '#87785C'],
  floorB: ['#A98E63', '#987F58', '#826D4C', '#6B5A3F'],
  gutter: ['#7E6648', '#715B40', '#634F38', '#54432F'],
  ceiling: ['#D9D2BF', '#C9C1AC', '#B6AE99', '#9F9884'],
  ceilingLine: '#ABA28B',
  light: '#FFF6DA',
  lightOff: '#CFC7B0',
  lightFrame: '#BDB39A',
  paint: ['#D8C9A6', '#C8B994', '#B5A682', '#9C8E6E'],
  crown: '#E8DDC2',
  wood: ['#7A5534', '#6E4C2E', '#614228', '#523822'],
  groove: '#553A22',
  rail: '#4E3420',
  baseboard: '#3E2A1B',
  door: '#5C3D24',
  doorFrame: '#3B2616',
  doorWindow: '#9FB4C2',
  knob: '#D6B656',
  backWall: '#2A1E15',
  ledPanel: '#17110D',
  led: '#FFB238',
  ledOff: '#3A2614',
} as const;

/** Single-character palette for text-grid pixel art ("." is transparent). */
export const SPRITE_PALETTE: Record<string, string> = {
  k: '#1E1914',
  w: '#F4F0E4',
  W: '#FFFFFF',
  g: '#B9BCBE',
  G: '#8A9095',
  d: '#5E656B',
  b: '#7C522B',
  B: '#B07A45',
  n: '#4A3221',
  c: '#C59A62',
  C: '#9A733F',
  t: '#E2C98A',
  p: '#F3F0E4',
  q: '#BFDCB5',
  s: '#CFC9B6',
  r: '#C0392B',
  R: '#E0685A',
  u: '#2E86C1',
  y: '#F1C40F',
  e: '#27AE60',
  o: '#E07A3F',
  v: '#3F7D3A',
  V: '#6BA34F',
  m: '#B5603A',
  M: '#8E4628',
  z: '#1F3B25',
  Z: '#7CD992',
  x: '#D8CDB4',
  X: '#B5A98E',
  a: '#8EC9E6',
  A: '#5FA3C7',
  f: '#3D5A73',
  F: '#2C4255',
  h: '#4A2A16',
  H: '#7A4A28',
  j: '#24160E',
  l: '#A9A391',
};

/** Turns rows of palette characters into a 1:1 sprite canvas. */
export function compileSprite(rows: readonly string[], palette = SPRITE_PALETTE): HTMLCanvasElement {
  const width = Math.max(...rows.map((row) => row.length));
  const canvas = createCanvas(width, rows.length);
  const ctx = canvas.getContext('2d')!;
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const color = palette[row[x]];
      if (color) {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  });
  return canvas;
}

/**
 * The low-resolution canvas Stage 1 is painted into. All coordinates here are retro pixels, and
 * everything is snapped to whole pixels so shapes keep hard edges when scaled up to the screen.
 */
export class PixelBuffer {
  readonly canvas = createCanvas(1, 1);
  readonly ctx: CanvasRenderingContext2D;
  width = 1;
  height = 1;

  constructor(transparent = false) {
    this.ctx = this.canvas.getContext('2d', { alpha: transparent })!;
  }

  clear(): void {
    this.ctx.clearRect(0, 0, this.width, this.height);
  }

  /** Matches the buffer to the logical play area. */
  fit(logicalWidth: number, logicalHeight: number): void {
    const width = Math.ceil(logicalWidth / PX);
    const height = Math.ceil(logicalHeight / PX);
    if (width === this.width && height === this.height) {
      return;
    }
    this.width = width;
    this.height = height;
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx.imageSmoothingEnabled = false;
  }

  rect(x: number, y: number, w: number, h: number, color: string): void {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const x1 = Math.round(x + w);
    const y1 = Math.round(y + h);
    if (x1 <= x0 || y1 <= y0) {
      return;
    }
    this.ctx.fillStyle = color;
    this.ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  }

  /** A one-row span between two x positions (used by the scanline renderer). */
  span(x0: number, x1: number, y: number, color: string): void {
    const a = Math.max(0, Math.round(x0));
    const b = Math.min(this.width, Math.round(x1));
    if (b > a) {
      this.ctx.fillStyle = color;
      this.ctx.fillRect(a, y, b - a, 1);
    }
  }

  /** A one-column span between two y positions (used by the wall renderer). */
  column(x: number, y0: number, y1: number, color: string): void {
    const a = Math.max(0, Math.round(y0));
    const b = Math.min(this.height, Math.round(y1));
    if (b > a) {
      this.ctx.fillStyle = color;
      this.ctx.fillRect(x, a, 1, b - a);
    }
  }

  /** A thick pixel line (square brush stamped along the line). */
  line(x0: number, y0: number, x1: number, y1: number, size: number, color: string): void {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    const s = Math.max(1, Math.round(size));
    const half = (s - 1) / 2;
    this.ctx.fillStyle = color;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      this.ctx.fillRect(
        Math.round(x0 + (x1 - x0) * t - half),
        Math.round(y0 + (y1 - y0) * t - half),
        s,
        s,
      );
    }
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, color: string): void {
    const rows = Math.max(0, Math.round(ry));
    this.ctx.fillStyle = color;
    for (let dy = -rows; dy <= rows; dy++) {
      const half = rx * Math.sqrt(Math.max(0, 1 - (dy / (ry + 0.5)) ** 2));
      const a = Math.round(cx - half);
      const b = Math.round(cx + half);
      if (b > a) {
        this.ctx.fillRect(a, Math.round(cy + dy), b - a, 1);
      }
    }
  }

  /** Draws a sprite scaled by `scale` (nearest neighbour), anchored at its bottom centre. */
  sprite(sprite: HTMLCanvasElement, cx: number, bottom: number, scale: number, flip = false): void {
    const w = Math.max(1, Math.round(sprite.width * scale));
    const h = Math.max(1, Math.round(sprite.height * scale));
    const x = Math.round(cx - w / 2);
    const y = Math.round(bottom - h);
    if (flip) {
      this.ctx.save();
      this.ctx.translate(x + w, y);
      this.ctx.scale(-1, 1);
      this.ctx.drawImage(sprite, 0, 0, w, h);
      this.ctx.restore();
      return;
    }
    this.ctx.drawImage(sprite, x, y, w, h);
  }

  /** Scales the buffer up onto the screen (logical units) with nearest-neighbour sampling. */
  blit(ctx: CanvasRenderingContext2D): void {
    const smoothing = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.canvas, 0, 0, this.width * PX, this.height * PX);
    ctx.imageSmoothingEnabled = smoothing;
  }
}

export interface PixelTextOptions {
  align?: 'left' | 'center' | 'right';
  /** Hard drop shadow one cell down-right. */
  shadow?: string;
  /** Vertical squash for floor decals (1 = normal). */
  squash?: number;
}

export function measurePixelText(text: string, cell: number): number {
  return text.length === 0 ? 0 : (text.length * 6 - 1) * cell;
}

/**
 * Blocky 5×7 text drawn as solid cells, crisp at any size. Horizontal runs are merged into one
 * rectangle and slightly overdrawn so no hairline seams appear between cells.
 */
export function drawPixelText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  cell: number,
  color: string,
  options: PixelTextOptions = {},
): void {
  const { align = 'left', shadow, squash = 1 } = options;
  const width = measurePixelText(text, cell);
  const left = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x;
  const rowH = cell * squash;
  const path = new Path2D();
  for (let i = 0; i < text.length; i++) {
    const rows = glyphRows(text[i]);
    const gx = left + i * 6 * cell;
    for (let row = 0; row < 7; row++) {
      const mask = rows[row];
      let col = 0;
      while (col < 5) {
        if (!((mask >> (4 - col)) & 1)) {
          col++;
          continue;
        }
        const start = col;
        while (col < 5 && (mask >> (4 - col)) & 1) {
          col++;
        }
        path.rect(gx + start * cell, y + row * rowH, (col - start) * cell + 0.35, rowH + 0.35);
      }
    }
  }
  if (shadow) {
    ctx.save();
    ctx.translate(cell, cell * squash);
    ctx.fillStyle = shadow;
    ctx.fill(path);
    ctx.restore();
  }
  ctx.fillStyle = color;
  ctx.fill(path);
}
