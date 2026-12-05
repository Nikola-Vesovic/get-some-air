import { SoundEngine } from './audio/sound-engine';
import { Input, KeyAction } from './engine/input';
import { approach, rand } from './engine/math';
import { Particles } from './engine/particles';
import { SpriteCache } from './engine/sprite-cache';
import { View } from './engine/view';
import { MenuBackdrop } from './scenes/menu-backdrop';
import { DebugFlags, GameContext, Scene } from './scenes/scene';
import { Stage1Ground } from './scenes/stage1-ground';
import { Challenge, Pilot, RunSession, RunSummary } from './session';
import { monoFont } from '../graphics/palette';

export interface EngineCallbacks {
  onTakeoff(pilot: Pilot): void;
  onRunFinished(summary: RunSummary): void;
}

export interface EngineOptions {
  debug: boolean;
  god: boolean;
  /** Simulation speed multiplier (debug / automated testing). */
  timeScale: number;
}

const MAX_STEP = 1 / 60;

export class GameEngine implements GameContext {
  readonly view: View;
  readonly input: Input;
  readonly audio = new SoundEngine();
  readonly particles = new Particles();
  readonly sprites = new SpriteCache();
  readonly debug: DebugFlags;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly resizeObserver: ResizeObserver;
  private scene: Scene;
  private session: RunSession | null = null;
  private raf = 0;
  private last = 0;
  private paused = false;
  private hidden = false;
  private hitStopLeft = 0;
  private shakeAmount = 0;
  private fps = 60;
  private destroyed = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly callbacks: EngineCallbacks,
    private readonly options: EngineOptions,
  ) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Canvas 2D is not supported in this browser.');
    }
    this.ctx = ctx;
    this.view = new View(canvas);
    this.debug = { enabled: options.debug, god: options.god };
    this.input = new Input(canvas, this.view, options.debug);
    this.input.onGesture = (gesture) => {
      if (!this.paused) {
        this.scene.onGesture?.(gesture);
      }
    };
    this.input.onKey = (action, down) => this.handleKey(action, down);
    this.scene = new MenuBackdrop(this);
    this.resizeObserver = new ResizeObserver(() => this.view.resize());
    this.resizeObserver.observe(canvas);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    if (options.debug) {
      // Read-only hook for automated playtests (only with ?debug=1).
      (window as unknown as { g2a?: object }).g2a = {
        scene: () => this.scene.id,
        elapsed: () => this.session?.elapsed ?? 0,
        stability: () => this.session?.stability ?? 0,
        score: () => this.session?.score ?? 0,
        state: () => this.scene.debugState?.() ?? null,
        audio: () => this.audio.debugState(),
        toCss: (x: number, y: number) => ({
          x: this.view.offsetX + x * this.view.scale,
          y: this.view.offsetY + y * this.view.scale,
        }),
      };
    }
  }

  start(): void {
    this.view.resize();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.input.destroy();
    this.resizeObserver.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.audio.stopMusic();
    this.audio.setHum(false);
  }

  startRun(pilot: Pilot, challenge: Challenge | null): void {
    this.audio.unlock();
    this.session = new RunSession(pilot, challenge);
    this.session.godMode = this.debug.god;
    this.particles.clear();
    this.goTo(new Stage1Ground(this, this.session));
  }

  /** Paused by the player (pause button) or while the phone is held sideways. */
  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.audio.suspend();
    } else if (!this.hidden) {
      this.audio.resume();
    }
  }

  goTo(scene: Scene): void {
    this.scene.exit?.();
    this.scene = scene;
    scene.enter?.();
  }

  hitStop(seconds: number): void {
    this.hitStopLeft = Math.max(this.hitStopLeft, seconds);
  }

  shake(intensity: number): void {
    this.shakeAmount = Math.max(this.shakeAmount, intensity);
  }

  notifyTakeoff(session: RunSession): void {
    this.callbacks.onTakeoff(session.pilot);
  }

  finishRun(session: RunSession): void {
    this.audio.setHum(false);
    const summary = session.summary();
    this.session = null;
    this.particles.clear();
    this.goTo(new MenuBackdrop(this));
    this.audio.playMusic('menu');
    this.callbacks.onRunFinished(summary);
  }

  private handleKey(action: KeyAction, down: boolean): void {
    if (this.paused && down) {
      return;
    }
    if (down && action === 'debugGod') {
      this.debug.god = !this.debug.god;
      if (this.session) {
        this.session.godMode = this.debug.god;
      }
    }
    this.scene.onKey?.(action, down);
  }

  private readonly onVisibilityChange = (): void => {
    this.hidden = document.hidden;
    if (this.hidden) {
      this.audio.suspend();
    } else if (!this.paused) {
      this.audio.resume();
      this.last = performance.now();
    }
  };

  private readonly frame = (now: number): void => {
    if (this.destroyed) {
      return;
    }
    this.raf = requestAnimationFrame(this.frame);
    const raw = Math.max(0, Math.min((now - this.last) / 1000, 0.25));
    this.last = now;
    let dt = Math.min(raw, 0.05) * this.options.timeScale;
    if (this.paused || this.hidden) {
      dt = 0;
    }
    if (this.hitStopLeft > 0) {
      this.hitStopLeft -= raw;
      dt = 0;
    }
    if (raw > 0) {
      this.fps = approach(this.fps, 1 / raw, 4, raw);
    }
    const steps = Math.max(1, Math.ceil(dt / MAX_STEP));
    for (let i = 0; i < steps; i++) {
      this.scene.update(dt / steps);
      this.particles.update(dt / steps);
    }
    this.shakeAmount = approach(this.shakeAmount, 0, 9, raw);
    this.render();
  };

  private render(): void {
    const ctx = this.ctx;
    const view = this.view;
    view.beginFrame(ctx, this.scene.backdrop);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, view.width, view.height);
    ctx.clip();
    if (this.shakeAmount > 0.3) {
      ctx.translate(rand(-1, 1) * this.shakeAmount, rand(-1, 1) * this.shakeAmount);
    }
    this.scene.render(ctx);
    ctx.restore();
    if (this.debug.enabled) {
      ctx.font = monoFont(12, 700);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillRect(view.width - 128, view.height - 26, 120, 20);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(
        `${this.fps.toFixed(0)} fps${this.debug.god ? ' · god' : ''}`,
        view.width - 14,
        view.height - 9,
      );
    }
  }
}
