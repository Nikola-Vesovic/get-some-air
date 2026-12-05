import { CONFIG } from '../config';
import { clamp } from './math';

/**
 * Maps the full-window canvas to a portrait logical play area that is always
 * CONFIG.world.width units wide. On tall phones the logical height grows; on wide
 * screens (desktop, tablets) the 9:16 area is centred and the sides show the backdrop.
 */
export class View {
  readonly width = CONFIG.world.width;
  height: number = CONFIG.world.minHeight;
  scale = 1;
  offsetX = 0;
  offsetY = 0;
  dpr = 1;
  cssWidth = 1;
  cssHeight = 1;
  /** Safe-area insets (notch / home indicator) in logical units. */
  safeTop = 0;
  safeBottom = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {}

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.cssWidth = Math.max(1, rect.width);
    this.cssHeight = Math.max(1, rect.height);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.cssWidth * this.dpr);
    this.canvas.height = Math.round(this.cssHeight * this.dpr);

    const { width, minHeight, maxHeight } = CONFIG.world;
    const aspect = this.cssHeight / this.cssWidth;
    if (aspect >= minHeight / width) {
      this.height = clamp(width * aspect, minHeight, maxHeight);
      this.scale = Math.min(this.cssWidth / width, this.cssHeight / this.height);
    } else {
      this.height = minHeight;
      this.scale = this.cssHeight / minHeight;
    }
    this.offsetX = (this.cssWidth - width * this.scale) / 2;
    this.offsetY = (this.cssHeight - this.height * this.scale) / 2;

    const insets = readSafeAreaInsets();
    this.safeTop = Math.max(0, insets.top - this.offsetY) / this.scale;
    this.safeBottom = Math.max(0, insets.bottom - this.offsetY) / this.scale;
  }

  /** Clears the whole canvas with the backdrop colour and switches to logical coordinates. */
  beginFrame(ctx: CanvasRenderingContext2D, backdrop: string): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = backdrop;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.apply(ctx);
  }

  apply(ctx: CanvasRenderingContext2D): void {
    const s = this.scale * this.dpr;
    ctx.setTransform(s, 0, 0, s, this.offsetX * this.dpr, this.offsetY * this.dpr);
  }

  toLogical(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - this.offsetX) / this.scale,
      y: (clientY - rect.top - this.offsetY) / this.scale,
    };
  }

  cssToLogical(distance: number): number {
    return distance / this.scale;
  }
}

let safeAreaProbe: HTMLDivElement | null = null;

/** Resolves env(safe-area-inset-*) to pixels via a hidden probe element. */
function readSafeAreaInsets(): { top: number; bottom: number } {
  if (!safeAreaProbe) {
    safeAreaProbe = document.createElement('div');
    safeAreaProbe.style.cssText =
      'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
      'padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);';
    document.body.appendChild(safeAreaProbe);
  }
  const styles = getComputedStyle(safeAreaProbe);
  return {
    top: parseFloat(styles.paddingTop) || 0,
    bottom: parseFloat(styles.paddingBottom) || 0,
  };
}
