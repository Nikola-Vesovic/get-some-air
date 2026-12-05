import { SoundEngine } from '../audio/sound-engine';
import { Gesture, Input, KeyAction } from '../engine/input';
import { Particles } from '../engine/particles';
import { SpriteCache } from '../engine/sprite-cache';
import { View } from '../engine/view';
import { RunSession } from '../session';

export interface DebugFlags {
  enabled: boolean;
  god: boolean;
}

/** What the engine exposes to scenes. */
export interface GameContext {
  readonly view: View;
  readonly input: Input;
  readonly audio: SoundEngine;
  readonly particles: Particles;
  readonly sprites: SpriteCache;
  readonly debug: DebugFlags;
  goTo(scene: Scene): void;
  /** Freezes the simulation for a few milliseconds of real time (impact feel). */
  hitStop(seconds: number): void;
  shake(intensity: number): void;
  notifyTakeoff(session: RunSession): void;
  finishRun(session: RunSession): void;
}

export interface Scene {
  readonly id: 'menu' | 'ground' | 'takeoff' | 'air';
  /** Colour used for the area outside the portrait play area. */
  readonly backdrop: string;
  enter?(): void;
  exit?(): void;
  update(dt: number): void;
  render(ctx: CanvasRenderingContext2D): void;
  onGesture?(gesture: Gesture): void;
  onKey?(action: KeyAction, down: boolean): void;
  /** Snapshot for automated playtests (only exposed with ?debug=1). */
  debugState?(): Record<string, unknown>;
}
