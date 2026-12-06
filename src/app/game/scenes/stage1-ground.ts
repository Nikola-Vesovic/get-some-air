import { formatScore } from '../../graphics/dot-font';
import { HAPTICS, vibrate } from '../audio/haptics';
import { CONFIG } from '../config';
import { Gesture, KeyAction } from '../engine/input';
import {
  approach,
  clamp,
  easeInOutCubic,
  easeOutBack,
  formatClock,
  invLerp,
  lerp,
  pick,
  rand,
  randInt,
} from '../engine/math';
import { createCanvas } from '../engine/sprite-cache';
import { KodeeCameo, preloadKodee } from '../kodee';
import {
  DeveloperPose,
  drawDeveloper,
  drawGiantBug,
  drawMergeConflict,
  drawNullHole,
  drawSpaghetti,
  sprites,
} from '../retro/actors';
import { Corridor, CorridorFrame, LANE_W } from '../retro/corridor';
import { drawPixelText, measurePixelText, PixelBuffer, PX, RETRO } from '../retro/pixel';
import { RunSession } from '../session';
import { GameContext, Scene } from './scene';
import { TakeoffScene } from './takeoff';

const S1 = CONFIG.stage1;
const TL = CONFIG.timeline;
/** Depth of the dark corridor end before the exit doors come into view. */
const CORRIDOR_END = 80;

const TUT = S1.tutorial;

type ObstacleKind =
  | 'bug'
  | 'tests'
  | 'merge'
  | 'legacy'
  | 'null'
  | 'spaghetti'
  | 'boilerplate'
  | 'meeting';
type Verb = 'tap' | 'swipe' | 'jump';

interface KindSpec {
  sign: readonly string[];
  verb: Verb;
  /** Taps needed to clear it (0 = can't be smashed). */
  hp: number;
  jumpable: boolean;
  lanes: 1 | 2;
  /** Height in world units; the sign hangs just above it. */
  height: number;
}

/** The old way of working, one obstacle at a time. Stage 2 reuses these names for its epics. */
const KINDS: Record<ObstacleKind, KindSpec> = {
  bug: { sign: ['BUG'], verb: 'tap', hp: 1, jumpable: true, lanes: 1, height: 70 },
  legacy: { sign: ['LEGACY', 'CODE'], verb: 'swipe', hp: 0, jumpable: false, lanes: 1, height: 150 },
  merge: { sign: ['MERGE', 'CONFLICT'], verb: 'swipe', hp: 0, jumpable: false, lanes: 2, height: 225 },
  boilerplate: { sign: ['BOILER-', 'PLATE'], verb: 'tap', hp: 2, jumpable: true, lanes: 1, height: 72 },
  null: { sign: ['NULL'], verb: 'jump', hp: 0, jumpable: true, lanes: 1, height: 12 },
  tests: { sign: ['MANUAL', 'TESTS'], verb: 'tap', hp: 2, jumpable: true, lanes: 1, height: 74 },
  meeting: { sign: ['MEETING'], verb: 'swipe', hp: 0, jumpable: false, lanes: 1, height: 165 },
  spaghetti: { sign: ['SPAGHETTI', 'CODE'], verb: 'jump', hp: 0, jumpable: true, lanes: 2, height: 40 },
};

const ALL_KINDS = Object.keys(KINDS) as ObstacleKind[];
/** Kinds the tutorial doesn't teach show up first in the mixed part, straight down your lane. */
const LATE_KINDS: readonly ObstacleKind[] = ['boilerplate', 'meeting'];

interface TutorialStep {
  verb: Verb;
  kinds: readonly [ObstacleKind, ObstacleKind];
  title: string;
  what: string;
  why: string;
}

/** One lesson per action, each followed by two slow practice obstacles. Meetings are never taught. */
const TUTORIAL: readonly TutorialStep[] = [
  {
    verb: 'tap',
    kinds: ['bug', 'tests'],
    title: 'TAP = SMASH',
    what: 'BUGS + MANUAL TESTS',
    why: '+100 POINTS PER SMASH!',
  },
  {
    verb: 'swipe',
    kinds: ['merge', 'legacy'],
    title: 'SWIPE ← → = DODGE',
    what: 'MERGE CONFLICTS + LEGACY CODE',
    why: 'TOO BIG TO SMASH. CHANGE LANES!',
  },
  {
    verb: 'jump',
    kinds: ['null', 'spaghetti'],
    title: 'SWIPE ↑ = JUMP',
    what: 'NULLS + SPAGHETTI CODE',
    why: 'JUMP RIGHT OVER THEM!',
  },
];
/** When everything comes together and the speed starts climbing. */
const MIX_START = TUT.start + TUTORIAL.length * TUT.stepSeconds;
const MIX_BANNER_SECONDS = 1.6;

/** Sign colour = what to do: amber tap, red swipe, blue jump. */
const VERB_COLOR: Record<Verb, string> = { tap: RETRO.amber, swipe: RETRO.red, jump: '#4F8FD1' };
const HINTS: Record<Verb, string> = { tap: 'TAP TO SMASH!', swipe: 'SWIPE ← → DODGE', jump: 'SWIPE ↑ JUMP' };
const DEBRIS: Record<ObstacleKind, readonly string[]> = {
  bug: ['#2E1C12', '#7A4A28', '#9BC45A'],
  legacy: ['#B07A45', '#7C522B', '#4A3221'],
  boilerplate: ['#C59A62', '#9A733F', '#E2C98A'],
  tests: ['#F3F0E4', '#BFDCB5', '#FFFFFF'],
  merge: ['#8C949A'],
  null: ['#0E0B09'],
  meeting: ['#F3F0E4'],
  spaghetti: ['#C0392B'],
};
/** When the letters of RUN are typed on the boot screen. */
const TYPE_AT = [0.55, 0.75, 0.95];
const BOOT = { border: '#7B71D6', screen: '#3A31A6', text: '#A69DF5' };

interface Obstacle {
  kind: ObstacleKind;
  lanes: number[];
  z: number;
  spawnZ: number;
  /** A practice obstacle: comes slowly and gets an on-floor hint. */
  tutorial: boolean;
  hp: number;
  flash: number;
  resolved: boolean;
  wave: number;
  phase: number;
}

/** A retro particle, in buffer pixels. */
interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
  size: number;
}

interface Popup {
  text: string;
  x: number;
  y: number;
  life: number;
  color: string;
  cell: number;
}

interface PlacedSign {
  obstacle: Obstacle;
  spec: KindSpec;
  x: number;
  /** Where the obstacle touches the floor (hints sit just in front of it). */
  floor: { x: number; y: number };
  /** Where the sign would hang without stacking (just above the obstacle). */
  anchor: number;
  bottom: number;
  cell: number;
  w: number;
  h: number;
  alpha: number;
}

/**
 * 0–32 s, "the old way": an 80s office drawn in real low-resolution pixels. A coffee-carrying
 * developer runs from a giant bug, handling every obstacle by hand, until the exit doors with
 * the Air sign open onto the takeoff. It opens with a short tutorial (smash, dodge, jump), then
 * mixes everything at a rising speed.
 */
export class Stage1Ground implements Scene {
  readonly id = 'ground';
  readonly backdrop = RETRO.void;
  private readonly buffer = new PixelBuffer();
  private readonly leapBuffer = new PixelBuffer(true);
  private readonly corridor = new Corridor(this.buffer);
  private readonly kodee = new KodeeCameo({
    pose: 'waving',
    lines: ["THAT'S THE DRIVE", 'TO DEVELOP!'],
    duration: S1.kodeeSeconds,
    cardSize: 150,
    fontSize: 24,
    layout: (view) => ({
      cardY: Math.max(view.safeTop + 150, view.height * 0.17),
      bubbleBelow: false,
    }),
  });
  private obstacles: Obstacle[] = [];
  private bits: Bit[] = [];
  private popups: Popup[] = [];
  private distance = 0;
  private baseSpeed: number = TUT.speed;
  private speed: number = TUT.speed;
  private lane = 1;
  private laneX = 0;
  private jumpTime = -1;
  private invulnerable = 0;
  private stumbleTime = 0;
  private swingTime = 0;
  private lookBack = 0;
  private coffeeGone = 0;
  private runPhase = 0;
  private pressure = 0.2;
  private nextEvent: number = MIX_START + 0.5;
  private tutorialSpawned = 0;
  private wave = 0;
  private lastKind: ObstacleKind | null = null;
  private readonly introduced = new Set<ObstacleKind>();
  private typed = 0;
  private runwayStarted = false;
  private tookOff = false;
  private scanlines: { height: number; path: Path2D } | null = null;

  constructor(
    private readonly game: GameContext,
    private readonly session: RunSession,
  ) {
    preloadKodee();
  }

  private get horizonY(): number {
    return this.game.view.height * 0.3;
  }

  private get baseY(): number {
    return this.game.view.height * 0.78;
  }

  private get runway(): boolean {
    return this.session.elapsed >= TL.runwayStart;
  }

  enter(): void {
    this.game.audio.playMusic('ground');
  }

  private frame(): CorridorFrame {
    const t = this.session.elapsed;
    const approachDoors = invLerp(TL.runwayStart - 1, TL.takeoffAt, t);
    return {
      width: this.game.view.width,
      height: this.game.view.height,
      horizonY: this.horizonY,
      baseY: this.baseY,
      distance: this.distance,
      zEnd: lerp(CORRIDOR_END, 0.7, approachDoors * approachDoors),
      runway: invLerp(TL.runwayStart - 0.6, TL.runwayStart, t),
      time: t,
    };
  }

  private jumpFraction(): number {
    if (this.jumpTime < 0) {
      return 0;
    }
    return Math.sin(Math.PI * clamp(this.jumpTime / S1.jumpDuration, 0, 1));
  }

  private runnerScreen(): { x: number; y: number } {
    return {
      x: this.game.view.width / 2 + this.laneX * LANE_W,
      y: this.baseY - this.jumpFraction() * S1.jumpHeight,
    };
  }

  update(dt: number): void {
    const session = this.session;
    session.elapsed += dt;
    const t = session.elapsed;

    const targetSpeed =
      t < MIX_START ? TUT.speed : lerp(S1.speedStart, S1.speedEnd, invLerp(MIX_START, TL.runwayStart, t));
    this.baseSpeed = approach(this.baseSpeed, targetSpeed, 3, dt);
    this.speed = this.baseSpeed;
    if (this.runway) {
      this.speed *= 1 + invLerp(TL.runwayStart, TL.takeoffAt, t) * 0.9;
      this.lane = 1;
      if (!this.runwayStarted) {
        this.runwayStarted = true;
        this.lookBack = 1.1;
        this.pressure = Math.max(this.pressure, 0.8);
        this.game.audio.takeoffRiser(TL.takeoffAt - TL.runwayStart);
        this.game.audio.sfx('roar');
      }
    }
    while (this.typed < TYPE_AT.length && t >= TYPE_AT[this.typed]) {
      this.typed++;
      this.game.audio.sfx('typeKey');
    }

    this.distance += this.speed * dt;
    this.laneX = approach(this.laneX, this.lane - 1, 16, dt);
    if (this.jumpTime >= 0) {
      this.jumpTime += dt;
      if (this.jumpTime >= S1.jumpDuration) {
        this.jumpTime = -1;
      }
    }
    this.invulnerable -= dt;
    this.stumbleTime -= dt;
    this.swingTime -= dt;
    this.lookBack -= dt;
    this.coffeeGone -= dt;
    this.runPhase += dt * (9 + this.speed * 0.3);

    this.spawn(t);
    for (const o of this.obstacles) {
      o.z -= this.speed * dt;
      o.flash -= dt;
      if (!o.resolved && o.z <= 0) {
        this.resolve(o);
      }
    }
    this.obstacles = this.obstacles.filter((o) => o.z > -4 && o.hp > 0);
    this.updateBits(dt);
    this.popups = this.popups.filter((p) => (p.life -= dt) > 0);

    const base = this.runway ? 0.95 : lerp(0.2, 0.55, invLerp(MIX_START, TL.runwayStart, t));
    this.pressure =
      this.pressure > base
        ? approach(this.pressure, base, 0.5, dt)
        : approach(this.pressure, base, 2.5, dt);
    this.game.audio.setIntensity(invLerp(S1.titleUntil, TL.runwayStart, t));

    if (!this.kodee.started && t >= S1.kodeeAt) {
      this.kodee.start(this.lane === 2 ? -1 : 1);
      this.game.audio.sfx('kodee');
    }
    this.kodee.update(dt);

    if (t >= TL.takeoffAt && !this.tookOff) {
      this.takeoff();
    }
  }

  private spawn(t: number): void {
    if (t < MIX_START) {
      this.spawnTutorial(t);
      return;
    }
    if (t < this.nextEvent || t >= S1.spawnStopAt) {
      return;
    }
    const fresh = LATE_KINDS.find((kind) => !this.introduced.has(kind));
    const pool = ALL_KINDS.filter((kind) => kind !== this.lastKind);
    const kind = fresh ?? pick(pool);
    const spec = KINDS[kind];
    this.introduced.add(kind);
    this.lastKind = kind;
    this.wave++;

    // A newly introduced obstacle always comes down the player's lane, so it gets noticed.
    const lane = fresh ? this.lane : randInt(0, 2);
    this.addObstacle(kind, this.lanesFor(kind, lane), S1.spawnZ, false);
    if (!fresh && spec.lanes === 1 && t >= MIX_START + S1.pairAfter && Math.random() < S1.pairChance) {
      const partners = ALL_KINDS.filter(
        (k) => KINDS[k].lanes === 1 && (KINDS[k].hp > 0 || KINDS[k].jumpable),
      );
      const other = pick([0, 1, 2].filter((l) => l !== lane));
      this.addObstacle(pick(partners), [other], S1.spawnZ, false);
    }
    const gap = lerp(S1.gapStart, S1.gapEnd, invLerp(MIX_START, S1.spawnStopAt, t)) * rand(0.88, 1.12);
    this.nextEvent = t + gap + (spec.verb === 'swipe' ? 0.2 : 0);
  }

  /** Two practice obstacles per lesson, one after the other, always down the player's lane. */
  private spawnTutorial(t: number): void {
    while (this.tutorialSpawned < TUTORIAL.length * 2) {
      const step = Math.floor(this.tutorialSpawned / 2);
      const second = this.tutorialSpawned % 2 === 1;
      const at = TUT.start + step * TUT.stepSeconds + (second ? TUT.secondAt : TUT.firstAt);
      if (t < at) {
        return;
      }
      this.tutorialSpawned++;
      const kind = TUTORIAL[step].kinds[second ? 1 : 0];
      this.introduced.add(kind);
      this.lastKind = kind;
      // Skipped ahead (debug): don't dump several practice obstacles at once.
      if (t - at < 0.5) {
        this.wave++;
        this.addObstacle(kind, this.lanesFor(kind, this.lane), TUT.spawnZ, true);
      }
    }
  }

  /** A two-lane obstacle always covers the given lane plus a neighbour. */
  private lanesFor(kind: ObstacleKind, lane: number): number[] {
    if (KINDS[kind].lanes === 1) {
      return [lane];
    }
    if (lane === 0) {
      return [0, 1];
    }
    if (lane === 2) {
      return [1, 2];
    }
    return Math.random() < 0.5 ? [0, 1] : [1, 2];
  }

  private addObstacle(kind: ObstacleKind, lanes: number[], z: number, tutorial: boolean): void {
    this.obstacles.push({
      kind,
      lanes,
      z,
      spawnZ: z,
      tutorial,
      hp: Math.max(1, KINDS[kind].hp),
      flash: 0,
      resolved: false,
      wave: this.wave,
      phase: rand(0, 6.28),
    });
  }

  private resolve(o: Obstacle): void {
    o.resolved = true;
    const spec = KINDS[o.kind];
    const inLane = o.lanes.includes(this.lane);
    const airborne = this.jumpFraction() > 0.35;
    if (inLane && !(spec.jumpable && airborne)) {
      if (this.invulnerable <= 0) {
        this.stumble();
      }
      return;
    }
    if (inLane || spec.lanes === 2 || spec.verb === 'swipe') {
      const points = this.session.addPoints(S1.points.pass, this.session.momentum);
      this.session.addMomentum(S1.momentum.perPass);
      const p = this.runnerScreen();
      this.popup(`+${points}`, p.x, p.y - 150, RETRO.cream, 3);
    }
  }

  /** Every hit: he trips, the coffee goes flying and the bug gets closer. */
  private stumble(): void {
    const session = this.session;
    session.stumbles++;
    session.addMomentum(S1.momentum.perStumble);
    this.pressure = Math.min(1, this.pressure + 0.22);
    this.invulnerable = S1.stumbleInvulnerable;
    this.stumbleTime = 0.5;
    this.lookBack = 0.9;
    this.coffeeGone = 1.3;
    this.game.shake(9);
    this.game.audio.sfx('splash');
    if (this.pressure > 0.65) {
      this.game.audio.sfx('roar');
    }
    vibrate(HAPTICS.stumble);
    const r = this.runnerScreen();
    const mx = (r.x - 52) / PX;
    const my = (r.y - 104) / PX;
    for (let i = 0; i < 24; i++) {
      this.bits.push({
        x: mx + rand(-1, 1),
        y: my,
        vx: rand(-60, 35),
        vy: rand(-110, -30),
        life: rand(0.5, 0.95),
        color: pick([RETRO.coffee, RETRO.coffeeLight, RETRO.crema]),
        size: Math.random() < 0.35 ? 2 : 1,
      });
    }
    this.popup('SPLASH!', r.x - 30, r.y - 200, RETRO.crema, 4.2);
  }

  private bash(): void {
    if (this.runway || this.session.elapsed < S1.introSeconds) {
      return;
    }
    this.swingTime = 0.2;
    const target = this.obstacles
      .filter(
        (o) =>
          KINDS[o.kind].hp > 0 &&
          !o.resolved &&
          o.lanes.includes(this.lane) &&
          o.z > 0.2 &&
          o.z < S1.bashRange,
      )
      .sort((a, b) => a.z - b.z)[0];
    if (!target) {
      this.game.audio.sfx('whiff');
      return;
    }
    target.hp--;
    target.flash = 0.14;
    const frame = this.frame();
    const p = this.corridor.project(frame, target.lanes[0] - 1, target.z, KINDS[target.kind].height * 0.5);
    if (target.hp > 0) {
      this.game.audio.sfx('crateHit');
      this.debris(target.kind, p.x / PX, p.y / PX, 6, p.s);
      return;
    }
    const session = this.session;
    session.cratesSmashed++;
    const points = session.addPoints(S1.points.smash, session.momentum);
    session.addMomentum(S1.momentum.perSmash);
    this.debris(target.kind, p.x / PX, p.y / PX, 20, p.s);
    if (target.kind === 'bug') {
      this.game.audio.sfx('squash');
      this.popup('SQUASH!', p.x, p.y - 46, RETRO.cream, 3.6);
    } else {
      this.game.audio.sfx('crateShatter');
    }
    this.popup(`+${points}`, p.x, p.y - 10, RETRO.amber, 3);
  }

  private debris(kind: ObstacleKind, x: number, y: number, count: number, s: number): void {
    const spread = 40 + 60 * s;
    for (let i = 0; i < count; i++) {
      this.bits.push({
        x: x + rand(-2, 2),
        y: y + rand(-2, 2),
        vx: rand(-spread, spread),
        vy: rand(-spread * 1.4, -spread * 0.2),
        life: rand(0.35, 0.7),
        color: pick(DEBRIS[kind]),
        size: Math.random() < 0.4 + s * 0.4 ? 2 : 1,
      });
    }
  }

  private updateBits(dt: number): void {
    for (const b of this.bits) {
      b.vy += 320 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
    }
    this.bits = this.bits.filter((b) => b.life > 0);
  }

  private popup(text: string, x: number, y: number, color: string, cell: number): void {
    this.popups.push({ text, x, y, life: 0.9, color, cell });
    if (this.popups.length > 6) {
      this.popups.shift();
    }
  }

  private moveLane(delta: number): void {
    if (this.runway) {
      return;
    }
    const next = clamp(this.lane + delta, 0, 2);
    if (next !== this.lane) {
      this.lane = next;
      this.game.audio.sfx('swipe');
    }
  }

  private jump(): void {
    if (this.runway || this.jumpTime >= 0) {
      return;
    }
    this.jumpTime = 0;
    this.game.audio.sfx('jump');
  }

  onGesture(gesture: Gesture): void {
    if (gesture.type === 'swipe') {
      if (gesture.dir === 'left') {
        this.moveLane(-1);
      } else if (gesture.dir === 'right') {
        this.moveLane(1);
      } else if (gesture.dir === 'up') {
        this.jump();
      }
    } else if (gesture.type === 'tap') {
      this.bash();
    }
  }

  onKey(action: KeyAction, down: boolean): void {
    if (!down) {
      return;
    }
    switch (action) {
      case 'left':
        this.moveLane(-1);
        break;
      case 'right':
        this.moveLane(1);
        break;
      case 'up':
        this.jump();
        break;
      case 'smash':
        this.bash();
        break;
      case 'debugTakeoff':
      case 'debugStage2':
        this.session.elapsed = Math.max(this.session.elapsed, TL.runwayStart - 0.2);
        this.obstacles = [];
        break;
      case 'debugSkip':
        this.session.elapsed = Math.min(this.session.elapsed + 10, TL.runwayStart - 0.2);
        break;
      default:
        break;
    }
  }

  private takeoff(): void {
    this.tookOff = true;
    const { width, height } = this.game.view;
    const frame = this.frame();
    this.paintWorld({ ...frame, signLit: false });
    const snapshot = createCanvas(width, height);
    this.buffer.blit(snapshot.getContext('2d')!);
    const dots = this.corridor.signDots(frame);
    const impact = {
      x: width / 2,
      y: dots.reduce((sum, dot) => sum + dot.y, 0) / dots.length,
    };
    this.game.audio.stopMusic();
    this.game.hitStop(0.045);
    vibrate(HAPTICS.takeoff);
    this.game.notifyTakeoff(this.session);
    this.session.launchBonus =
      Math.round((this.session.momentum * S1.launchBonusPerMomentum) / 10) * 10;
    this.session.score += this.session.launchBonus;
    this.game.goTo(new TakeoffScene(this.game, this.session, snapshot, dots, impact, this.baseY));
  }

  /** The lesson currently running (null outside the tutorial). */
  private tutorialStep(t: number): number | null {
    if (t < TUT.start || t >= MIX_START) {
      return null;
    }
    return Math.floor((t - TUT.start) / TUT.stepSeconds);
  }

  private phase(t: number): string {
    if (t < S1.introSeconds) {
      return 'boot';
    }
    if (t < TUT.start) {
      return 'title';
    }
    const step = this.tutorialStep(t);
    if (step !== null) {
      return `tutorial-${TUTORIAL[step].verb}`;
    }
    return this.runway ? 'runway' : 'mixed';
  }

  debugState(): Record<string, unknown> {
    const t = this.session.elapsed;
    return {
      phase: this.phase(t),
      speed: Math.round(this.speed * 10) / 10,
      lane: this.lane,
      kodee: this.kodee.active,
      obstacles: this.obstacles
        .filter((o) => !o.resolved)
        .map((o) => ({ kind: o.kind, lanes: o.lanes, z: Math.round(o.z * 10) / 10, hp: o.hp })),
    };
  }

  // ───────────────────────────────── rendering ─────────────────────────────────

  render(ctx: CanvasRenderingContext2D): void {
    const frame = this.frame();
    this.paintWorld(frame);
    this.buffer.blit(ctx);
    this.renderScanlines(ctx);
    this.renderSigns(ctx, frame);
    this.renderPopups(ctx);
    this.kodee.render(ctx, this.game.view);
    this.renderTutorial(ctx);
    this.renderHud(ctx);
    this.renderIntro(ctx);
  }

  /** Paints the whole pixel world into the low-resolution buffer. */
  private paintWorld(frame: CorridorFrame): void {
    const { width, height } = this.game.view;
    this.buffer.fit(width, height);
    this.corridor.render(frame);
    const items: Array<{ z: number; draw: () => void }> = [];
    for (const o of this.obstacles) {
      if (o.z < frame.zEnd - 0.3) {
        items.push({ z: o.z, draw: () => this.drawObstacle(frame, o) });
      }
    }
    items.push({ z: 0.05, draw: () => this.drawRunner(frame) });
    items.sort((a, b) => b.z - a.z);
    for (const item of items) {
      item.draw();
    }
    const top = height - (70 + this.pressure * 210);
    drawGiantBug(this.buffer, width / 2 / PX, top / PX, (width * 0.8) / PX, this.session.elapsed);
    for (const b of this.bits) {
      this.buffer.rect(b.x, b.y, b.size, b.size, b.color);
    }
  }

  private drawObstacle(frame: CorridorFrame, o: Obstacle): void {
    const t = this.session.elapsed;
    const lx0 = Math.min(...o.lanes) - 1;
    const lx1 = Math.max(...o.lanes) - 1;
    const center = (lx0 + lx1) / 2;
    const jitter = o.flash > 0 ? (Math.floor(o.flash * 60) % 2 ? 0.05 : -0.05) : 0;
    const wiggle = o.kind === 'bug' ? Math.sin(t * 3 + o.phase) * 0.12 : 0;
    const z = Math.max(o.z, -2.5);
    const p = this.corridor.project(frame, center + jitter + wiggle, z);
    const x = p.x / PX;
    const y = p.y / PX;
    const unit = (LANE_W * p.s) / PX;
    const art = sprites();
    if (o.kind !== 'null' && o.kind !== 'spaghetti') {
      const span = o.kind === 'merge' ? 1.9 : 0.95;
      this.buffer.ellipse(x, y, (span * unit) / 2, Math.max(1, unit * 0.06), '#4A3A28');
    }
    switch (o.kind) {
      case 'bug': {
        const sprite = art.bug[Math.floor(t * 10 + o.phase) % 2];
        this.buffer.sprite(sprite, x, y, (0.7 * unit) / sprite.width);
        break;
      }
      case 'legacy':
        this.buffer.sprite(art.legacy, x, y, (0.92 * unit) / art.legacy.width);
        break;
      case 'tests':
        this.buffer.sprite(art.tests, x, y, (0.95 * unit) / art.tests.width);
        break;
      case 'boilerplate':
        this.buffer.sprite(art.boilerplate, x, y, (1.0 * unit) / art.boilerplate.width);
        break;
      case 'meeting':
        this.buffer.sprite(art.meeting, x, y, (0.95 * unit) / art.meeting.width);
        break;
      case 'merge':
        drawMergeConflict(this.buffer, x, y, 1.85 * unit, (KINDS.merge.height * p.s) / PX, t);
        break;
      case 'null': {
        const corner = (dx: number, dz: number) => {
          const q = this.corridor.project(frame, center + dx, z + dz);
          return { x: q.x / PX, y: q.y / PX };
        };
        drawNullHole(this.buffer, corner(-0.42, 0), corner(0.42, 0), corner(-0.42, 1.5), corner(0.42, 1.5));
        break;
      }
      case 'spaghetti': {
        const a = this.corridor.project(frame, lx0 - 0.45, z);
        const b = this.corridor.project(frame, lx1 + 0.45, z);
        drawSpaghetti(this.buffer, a.x / PX, b.x / PX, a.y / PX, p.s * 2.6, t);
        break;
      }
    }
  }

  private drawRunner(frame: CorridorFrame): void {
    const t = this.session.elapsed;
    const r = this.runnerScreen();
    const pose: DeveloperPose = {
      phase: this.runPhase,
      jump: this.jumpFraction(),
      swing: this.swingTime > 0 ? 1 - this.swingTime / 0.2 : 0,
      stumble: this.stumbleTime > 0 ? 1 : 0,
      lookBack: this.lookBack > 0,
      hasCoffee: this.coffeeGone <= 0,
      time: t,
    };
    const leap = invLerp(TL.takeoffAt - 0.45, TL.takeoffAt, t);
    if (leap <= 0) {
      this.buffer.ellipse(r.x / PX, this.baseY / PX + 1, 6 * (1 - pose.jump * 0.5), 1.2, '#4A3A28');
      drawDeveloper(this.buffer, r.x / PX, r.y / PX, pose);
      return;
    }
    // The final leap through the exit doors, shrinking into the distance.
    const sprite = this.leapBuffer;
    sprite.fit(48 * PX, 56 * PX);
    sprite.clear();
    drawDeveloper(sprite, 24, 52, { ...pose, jump: 1, lookBack: false });
    const e = easeInOutCubic(leap);
    const door = this.corridor.project(frame, 0, frame.zEnd, 220);
    const x = lerp(r.x, door.x, e) / PX;
    const y = (lerp(this.baseY, door.y, e) - Math.sin(leap * Math.PI) * 90) / PX;
    this.buffer.sprite(sprite.canvas, x, y + 4, lerp(1, 0.3, e));
  }

  private renderScanlines(ctx: CanvasRenderingContext2D): void {
    const { width, height } = this.game.view;
    if (!this.scanlines || this.scanlines.height !== height) {
      const path = new Path2D();
      for (let y = PX - 1; y < height; y += PX) {
        path.rect(0, y, width, 1);
      }
      this.scanlines = { height, path };
    }
    ctx.fillStyle = 'rgba(20, 12, 6, 0.1)';
    ctx.fill(this.scanlines.path);
  }

  /** Big, sharp signs naming each obstacle — readable from the moment it appears. */
  private renderSigns(ctx: CanvasRenderingContext2D, frame: CorridorFrame): void {
    const { width } = this.game.view;
    const placed: PlacedSign[] = [];
    for (const o of this.obstacles) {
      if (o.resolved || o.z < 1.3 || o.z > o.spawnZ || o.z > frame.zEnd) {
        continue;
      }
      const spec = KINDS[o.kind];
      const lx = (Math.min(...o.lanes) + Math.max(...o.lanes)) / 2 - 1;
      const p = this.corridor.project(frame, lx, o.z, spec.height);
      const floor = this.corridor.project(frame, lx, o.z);
      const cell = clamp(0.9 + p.s * 2.9, 1.3, 3.2);
      const lineW = Math.max(...spec.sign.map((line) => measurePixelText(line, cell)));
      const lines = spec.sign.length;
      placed.push({
        obstacle: o,
        spec,
        x: p.x,
        floor: { x: floor.x, y: floor.y },
        anchor: p.y - 8 - cell,
        bottom: p.y - 8 - cell,
        cell,
        w: lineW + cell * 4,
        h: cell * (5.5 + lines * 7 + (lines - 1) * 2),
        alpha:
          clamp(o.tutorial ? invLerp(o.spawnZ, o.spawnZ - 2.5, o.z) : invLerp(o.spawnZ - 4, o.spawnZ - 12, o.z), 0, 1) *
          clamp(invLerp(1.3, 2.6, o.z), 0, 1),
      });
    }
    // Two signs of the same wave sit side by side: push them apart so both stay readable.
    for (const a of placed) {
      for (const b of placed) {
        if (a === b || a.obstacle.wave !== b.obstacle.wave || a.x > b.x) {
          continue;
        }
        const overlap = a.x + a.w / 2 + 8 - (b.x - b.w / 2);
        if (overlap > 0) {
          a.x -= overlap / 2;
          b.x += overlap / 2;
        }
      }
    }
    // Signs further back that would hide behind a nearer one are stacked above it instead.
    const hudBottom = this.game.view.safeTop + 104;
    const byDistance = [...placed].sort((a, b) => a.obstacle.z - b.obstacle.z);
    byDistance.forEach((sign, i) => {
      sign.x = clamp(sign.x, sign.w / 2 + 8, width - sign.w / 2 - 8);
      for (let pass = 0; pass < 3; pass++) {
        const blocker = byDistance
          .slice(0, i)
          .find(
            (near) =>
              Math.abs(near.x - sign.x) < (near.w + sign.w) / 2 + 6 &&
              sign.bottom > near.bottom - near.h - 10 &&
              sign.bottom - sign.h < near.bottom + 6,
          );
        if (!blocker) {
          break;
        }
        sign.bottom = Math.max(hudBottom + sign.h, blocker.bottom - blocker.h - sign.cell * 3);
      }
    });
    for (const sign of [...byDistance].reverse()) {
      this.drawSign(ctx, sign);
    }
    for (const sign of placed) {
      if (sign.obstacle.tutorial) {
        this.drawHint(ctx, sign);
      }
    }
  }

  /** Practice obstacles get a blinking hint on the floor in front of them. */
  private drawHint(ctx: CanvasRenderingContext2D, sign: PlacedSign): void {
    const { width } = this.game.view;
    const verb = sign.spec.verb;
    const text = HINTS[verb];
    const cell = 3;
    const w = Math.min(width - 16, measurePixelText(text, cell) + 20);
    const h = cell * 7 + 14;
    const x = clamp(sign.floor.x - w / 2, 8, width - 8 - w);
    const y = sign.floor.y + 10;
    const fade = sign.alpha * clamp(invLerp(4, 6.5, sign.obstacle.z), 0, 1);
    if (fade <= 0) {
      return;
    }
    ctx.save();
    ctx.globalAlpha = fade * (0.75 + 0.25 * Math.sin(this.session.elapsed * 12));
    ctx.fillStyle = VERB_COLOR[verb];
    ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
    ctx.fillStyle = RETRO.ink;
    ctx.fillRect(x, y, w, h);
    drawPixelText(ctx, text, x + w / 2, y + 7, cell, RETRO.cream, { align: 'center' });
    ctx.restore();
  }

  private drawSign(ctx: CanvasRenderingContext2D, sign: PlacedSign): void {
    const { spec, cell, w, h } = sign;
    const left = sign.x - w / 2;
    const top = sign.bottom - h;
    ctx.save();
    ctx.globalAlpha = sign.alpha;
    ctx.fillStyle = RETRO.ink;
    if (sign.anchor - sign.bottom > 4) {
      // Lifted above another sign: a thin line still points at its obstacle.
      ctx.fillRect(sign.x - 1, sign.bottom, 2, sign.anchor - sign.bottom + cell * 2.2);
    }
    ctx.fillRect(sign.x - cell * 0.6, sign.bottom, cell * 1.2, cell * 2.2);
    ctx.fillRect(left - cell * 0.7, top - cell * 0.7, w + cell * 1.4, h + cell * 1.4);
    ctx.fillStyle = RETRO.cream;
    ctx.fillRect(left, top, w, h);
    ctx.fillStyle = VERB_COLOR[spec.verb];
    ctx.fillRect(left, top, w, cell * 1.5);
    spec.sign.forEach((line, i) => {
      drawPixelText(ctx, line, sign.x, top + cell * 3.5 + i * cell * 9, cell, RETRO.ink, { align: 'center' });
    });
    ctx.restore();
  }

  private renderPopups(ctx: CanvasRenderingContext2D): void {
    for (const p of this.popups) {
      const age = 0.9 - p.life;
      const pop = easeOutBack(clamp(age / 0.15, 0, 1));
      ctx.save();
      ctx.globalAlpha = clamp(p.life / 0.25, 0, 1);
      drawPixelText(ctx, p.text, p.x, p.y - 34 * (age / 0.9), p.cell * (0.6 + 0.4 * pop), p.color, {
        align: 'center',
        shadow: RETRO.ink,
      });
      ctx.restore();
    }
  }

  private renderHud(ctx: CanvasRenderingContext2D): void {
    const { width } = this.game.view;
    const t = this.session.elapsed;
    const top = this.game.view.safeTop + 12;
    ctx.fillStyle = 'rgba(30, 25, 20, 0.9)';
    ctx.fillRect(0, 0, width, top + 82);
    ctx.fillStyle = RETRO.ink;
    ctx.fillRect(0, top + 82, width, 4);

    const barX = 20;
    const barW = width - 130;
    const label = this.runway ? 'TAKEOFF!' : `TAKEOFF IN ${formatClock(TL.takeoffAt - t + 0.99)}`;
    drawPixelText(ctx, label, barX, top + 2, 2.6, RETRO.amber);
    ctx.fillStyle = '#3A2E22';
    ctx.fillRect(barX, top + 26, barW, 12);
    const segments = Math.floor((barW - 4) / 9);
    const lit = Math.floor(segments * clamp(t / TL.takeoffAt, 0, 1));
    ctx.fillStyle = RETRO.cream;
    for (let i = 0; i < lit; i++) {
      ctx.fillRect(barX + 2 + i * 9, top + 28, 7, 8);
    }
    drawPixelText(ctx, 'SCORE', barX, top + 54, 2, RETRO.creamShade);
    drawPixelText(ctx, formatScore(this.session.score), barX + 66, top + 50, 3.4, RETRO.cream, {
      shadow: RETRO.ink,
    });
    drawPixelText(ctx, `MOMENTUM x${this.session.momentum.toFixed(1)}`, barX + barW, top + 54, 2, RETRO.amber, {
      align: 'right',
    });
  }

  /** The lesson card over the empty corridor, then the "all together" banner. */
  private renderTutorial(ctx: CanvasRenderingContext2D): void {
    const t = this.session.elapsed;
    const step = this.tutorialStep(t);
    if (step !== null) {
      const local = t - (TUT.start + step * TUT.stepSeconds);
      const alpha =
        clamp(invLerp(0, 0.2, local), 0, 1) * (1 - clamp(invLerp(TUT.cardSeconds - 0.3, TUT.cardSeconds, local), 0, 1));
      if (alpha > 0) {
        this.drawLesson(ctx, TUTORIAL[step], step, local, alpha);
      }
      return;
    }
    const sinceMix = t - MIX_START;
    if (sinceMix >= 0 && sinceMix < MIX_BANNER_SECONDS) {
      const { width, height } = this.game.view;
      const alpha = clamp(invLerp(0, 0.15, sinceMix), 0, 1) * (1 - clamp(invLerp(MIX_BANNER_SECONDS - 0.3, MIX_BANNER_SECONDS, sinceMix), 0, 1));
      const pop = easeOutBack(clamp(sinceMix / 0.3, 0, 1));
      const cy = height * 0.42;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = 'rgba(30, 25, 20, 0.88)';
      ctx.fillRect(0, cy - 26, width, 104);
      drawPixelText(ctx, 'ALL TOGETHER!', width / 2, cy - 4, 5.6 * pop, RETRO.amber, { align: 'center', shadow: RETRO.ink });
      drawPixelText(ctx, 'FASTER AND FASTER...', width / 2, cy + 50, 2.6, RETRO.cream, { align: 'center' });
      ctx.restore();
    }
  }

  private drawLesson(ctx: CanvasRenderingContext2D, lesson: TutorialStep, index: number, local: number, alpha: number): void {
    const { width, height } = this.game.view;
    const color = VERB_COLOR[lesson.verb];
    const w = width - 28;
    const h = 300;
    const left = 14;
    const top = height * 0.36 - h / 2;
    const pop = easeOutBack(clamp(local / 0.3, 0, 1));
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(width / 2, top + h / 2);
    ctx.scale(0.85 + 0.15 * pop, 0.85 + 0.15 * pop);
    ctx.translate(-width / 2, -(top + h / 2));
    ctx.fillStyle = color;
    ctx.fillRect(left - 5, top - 5, w + 10, h + 10);
    ctx.fillStyle = 'rgba(30, 25, 20, 0.96)';
    ctx.fillRect(left, top, w, h);
    const cx = width / 2;
    drawPixelText(ctx, `LESSON ${index + 1}/${TUTORIAL.length}`, cx, top + 18, 2.2, RETRO.creamShade, { align: 'center' });
    drawPixelText(ctx, lesson.title, cx, top + 52, 4.4, color, { align: 'center', shadow: RETRO.ink });
    drawPixelText(ctx, lesson.what, cx, top + 112, 2.4, RETRO.cream, { align: 'center' });
    drawPixelText(ctx, lesson.why, cx, top + 146, lesson.verb === 'tap' ? 3 : 2.4, lesson.verb === 'tap' ? RETRO.amber : RETRO.cream, {
      align: 'center',
    });
    this.drawGesture(ctx, lesson.verb, cx, top + 238, local, color);
    ctx.restore();
  }

  /** A little finger showing the gesture: a tap pulse, a side-to-side swipe or an upward flick. */
  private drawGesture(ctx: CanvasRenderingContext2D, verb: Verb, cx: number, cy: number, local: number, color: string): void {
    const cycle = (local * 1.4) % 1;
    let x = cx;
    let y = cy;
    if (verb === 'swipe') {
      x = cx + Math.sin(local * Math.PI * 1.6) * 90;
      drawPixelText(ctx, '←', cx - 140, cy - 10, 4, color, { align: 'center' });
      drawPixelText(ctx, '→', cx + 140, cy - 10, 4, color, { align: 'center' });
    } else if (verb === 'jump') {
      y = cy + 26 - easeInOutCubic(cycle) * 60;
      drawPixelText(ctx, '↑', cx + 70, cy - 30, 4, color, { align: 'center' });
    } else {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.globalAlpha *= 1 - cycle;
      ctx.lineWidth = 4;
      ctx.strokeRect(cx - 14 - cycle * 30, cy - 14 - cycle * 30, 28 + cycle * 60, 28 + cycle * 60);
      ctx.restore();
    }
    ctx.fillStyle = RETRO.ink;
    ctx.fillRect(x - 15, y - 15, 30, 30);
    ctx.fillStyle = RETRO.cream;
    ctx.fillRect(x - 11, y - 11, 22, 22);
  }

  private renderIntro(ctx: CanvasRenderingContext2D): void {
    const t = this.session.elapsed;
    const { width, height } = this.game.view;
    if (t < S1.introSeconds) {
      this.renderBootScreen(ctx, t);
    }
    const alpha =
      clamp(invLerp(S1.introSeconds, S1.introSeconds + 0.25, t), 0, 1) *
      (1 - clamp(invLerp(S1.titleUntil - 0.4, S1.titleUntil, t), 0, 1));
    if (alpha <= 0) {
      return;
    }
    const cy = height * 0.56;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(30, 25, 20, 0.88)';
    ctx.fillRect(0, cy - 24, width, 122);
    drawPixelText(ctx, 'THE OLD WAY', width / 2, cy, 6.4, RETRO.cream, { align: 'center', shadow: RETRO.ink });
    drawPixelText(ctx, 'SWIPE ← → · SWIPE ↑ JUMP · TAP SMASH', width / 2, cy + 66, 2.3, RETRO.amber, {
      align: 'center',
    });
    ctx.restore();
  }

  /** A home-computer boot screen types RUN, then switches off like an old CRT into the game. */
  private renderBootScreen(ctx: CanvasRenderingContext2D, t: number): void {
    const { width, height } = this.game.view;
    const off = invLerp(S1.introSeconds - 0.35, S1.introSeconds, t);
    const squash = 1 - off * off;
    const cy = height / 2;
    ctx.save();
    ctx.translate(0, cy);
    ctx.scale(1, Math.max(0.004, squash));
    ctx.translate(0, -cy);
    ctx.fillStyle = BOOT.border;
    ctx.fillRect(0, 0, width, height);
    const margin = 26;
    const screenTop = height * 0.16;
    ctx.fillStyle = BOOT.screen;
    ctx.fillRect(margin, screenTop, width - margin * 2, height * 0.68);
    const cell = 3.3;
    drawPixelText(ctx, '**** DEV SYSTEM 1.0 ****', width / 2, screenTop + 34, cell, BOOT.text, { align: 'center' });
    drawPixelText(ctx, '64K RAM · 0 AGENTS', width / 2, screenTop + 74, cell, BOOT.text, { align: 'center' });
    const x = margin + 20;
    drawPixelText(ctx, 'READY.', x, screenTop + 150, cell, BOOT.text);
    const typed = 'RUN'.slice(0, this.typed);
    drawPixelText(ctx, typed, x, screenTop + 186, cell, BOOT.text);
    if (this.typed < 3 || Math.floor(t * 6) % 2 === 0) {
      drawPixelText(ctx, '█', x + typed.length * 6 * cell, screenTop + 186, cell, BOOT.text);
    }
    ctx.restore();
    if (off > 0) {
      ctx.fillStyle = `rgba(255, 252, 240, ${0.9 * (1 - off * 0.6)})`;
      ctx.fillRect(0, cy - 2, width, 4);
    }
  }
}
