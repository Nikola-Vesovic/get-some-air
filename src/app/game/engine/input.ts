import { CONFIG } from '../config';
import { View } from './view';

export type SwipeDirection = 'left' | 'right' | 'up' | 'down';

export type Gesture =
  | { type: 'swipe'; dir: SwipeDirection }
  | { type: 'tap'; x: number; y: number }
  | { type: 'drag'; dx: number; dy: number }
  | { type: 'hover'; x: number; y: number };

export type KeyAction =
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'smash'
  | 'delegate'
  | 'debugTakeoff'
  | 'debugStage2'
  | 'debugSprint'
  | 'debugCrash'
  | 'debugGod'
  | 'debugSkip';

const KEY_MAP: Record<string, KeyAction> = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  Space: 'smash',
  KeyE: 'delegate',
};

const DEBUG_KEY_MAP: Record<string, KeyAction> = {
  KeyT: 'debugTakeoff',
  Digit2: 'debugStage2',
  KeyP: 'debugSprint',
  KeyK: 'debugCrash',
  KeyG: 'debugGod',
  KeyN: 'debugSkip',
};

interface PointerTrack {
  id: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  startTime: number;
  swiped: boolean;
  maxDistance: number;
}

/**
 * Turns raw pointer and keyboard events into game gestures. A touch shorter than
 * CONFIG.input.tapMaxMs that moves less than tapMaxMovePx is a tap; anything else is a
 * drag, and a fast drag past swipeMinPx also emits a single swipe.
 */
export class Input {
  onGesture: (gesture: Gesture) => void = () => undefined;
  onKey: (action: KeyAction, down: boolean) => void = () => undefined;
  readonly held = new Set<KeyAction>();
  private track: PointerTrack | null = null;
  private readonly cleanup: Array<() => void> = [];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly view: View,
    private readonly debug: boolean,
  ) {
    this.listen(canvas, 'pointerdown', (e) => this.onPointerDown(e as PointerEvent));
    this.listen(canvas, 'pointermove', (e) => this.onPointerMove(e as PointerEvent));
    this.listen(canvas, 'pointerup', (e) => this.onPointerUp(e as PointerEvent));
    this.listen(canvas, 'pointercancel', () => (this.track = null));
    this.listen(canvas, 'contextmenu', (e) => e.preventDefault());
    this.listen(window, 'keydown', (e) => this.onKeyDown(e as KeyboardEvent));
    this.listen(window, 'keyup', (e) => this.onKeyUp(e as KeyboardEvent));
    this.listen(window, 'blur', () => this.held.clear());
  }

  destroy(): void {
    this.cleanup.forEach((fn) => fn());
    this.cleanup.length = 0;
  }

  private listen(target: EventTarget, type: string, handler: (e: Event) => void): void {
    target.addEventListener(type, handler, { passive: false });
    this.cleanup.push(() => target.removeEventListener(type, handler));
  }

  private onPointerDown(e: PointerEvent): void {
    if (this.track && this.track.id !== e.pointerId) {
      return;
    }
    e.preventDefault();
    this.canvas.setPointerCapture?.(e.pointerId);
    this.track = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      startTime: performance.now(),
      swiped: false,
      maxDistance: 0,
    };
  }

  private onPointerMove(e: PointerEvent): void {
    const track = this.track;
    if (!track || track.id !== e.pointerId) {
      if (e.pointerType === 'mouse' && e.buttons === 0) {
        const p = this.view.toLogical(e.clientX, e.clientY);
        this.onGesture({ type: 'hover', x: p.x, y: p.y });
      }
      return;
    }
    e.preventDefault();
    const dx = e.clientX - track.lastX;
    const dy = e.clientY - track.lastY;
    track.lastX = e.clientX;
    track.lastY = e.clientY;
    const totalX = e.clientX - track.startX;
    const totalY = e.clientY - track.startY;
    track.maxDistance = Math.max(track.maxDistance, Math.hypot(totalX, totalY));
    if (dx !== 0 || dy !== 0) {
      this.onGesture({
        type: 'drag',
        dx: this.view.cssToLogical(dx),
        dy: this.view.cssToLogical(dy),
      });
    }
    if (!track.swiped && Math.hypot(totalX, totalY) >= CONFIG.input.swipeMinPx) {
      track.swiped = true;
      this.onGesture({ type: 'swipe', dir: directionOf(totalX, totalY) });
    }
  }

  private onPointerUp(e: PointerEvent): void {
    const track = this.track;
    if (!track || track.id !== e.pointerId) {
      return;
    }
    e.preventDefault();
    this.track = null;
    const totalX = e.clientX - track.startX;
    const totalY = e.clientY - track.startY;
    const distance = Math.max(track.maxDistance, Math.hypot(totalX, totalY));
    const duration = performance.now() - track.startTime;
    if (duration <= CONFIG.input.tapMaxMs && distance < CONFIG.input.tapMaxMovePx) {
      const p = this.view.toLogical(e.clientX, e.clientY);
      this.onGesture({ type: 'tap', x: p.x, y: p.y });
    } else if (!track.swiped && distance >= CONFIG.input.swipeMinPx) {
      this.onGesture({ type: 'swipe', dir: directionOf(totalX, totalY) });
    }
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (e.target instanceof HTMLInputElement) {
      return;
    }
    const action = KEY_MAP[e.code] ?? (this.debug ? DEBUG_KEY_MAP[e.code] : undefined);
    if (!action) {
      return;
    }
    e.preventDefault();
    if (e.repeat) {
      return;
    }
    this.held.add(action);
    this.onKey(action, true);
  }

  private onKeyUp(e: KeyboardEvent): void {
    const action = KEY_MAP[e.code] ?? (this.debug ? DEBUG_KEY_MAP[e.code] : undefined);
    if (action) {
      this.held.delete(action);
      this.onKey(action, false);
    }
  }
}

function directionOf(dx: number, dy: number): SwipeDirection {
  if (Math.abs(dx) > Math.abs(dy)) {
    return dx < 0 ? 'left' : 'right';
  }
  return dy < 0 ? 'up' : 'down';
}
