import { Airline, getAirline } from '../../../../shared/airlines';
import { roundRectPath, withAlpha } from '../../graphics/brand';
import { drawDotText, formatScore, measureDotText } from '../../graphics/dot-font';
import { COLORS, monoFont } from '../../graphics/palette';
import { HAPTICS, vibrate } from '../audio/haptics';
import { CONFIG, HazardKind } from '../config';
import { drawAgentLogo } from '../agent-logos';
import { AGENTS, AgentProfile, drawLeadCraft, drawWingman } from '../craft';
import { Callouts } from '../engine/callouts';
import { Gesture, KeyAction } from '../engine/input';
import { KodeeCameo } from '../kodee';
import { drawPilotPortrait } from '../pilot-portrait';
import {
  approach,
  clamp,
  easeOutCubic,
  formatClock,
  invLerp,
  lerp,
  pick,
  rand,
  randInt,
  rectsOverlap,
  shuffle,
  TAU,
} from '../engine/math';
import { RunSession } from '../session';
import { GameContext, Scene } from './scene';
import { laneCenter, nearestLane, SKY_MAX_X, SKY_MIN_X, Sky } from './sky';

interface TrailPoint {
  x: number;
  y: number;
}

interface Wingman {
  agent: AgentProfile;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  fireTimer: number;
  trail: TrailPoint[];
  ping: number;
  joinFlash: number;
}

interface Bolt {
  x: number;
  y: number;
  color: string;
}

interface Hazard {
  kind: HazardKind;
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  flash: number;
  phase: number;
  dead: boolean;
}

type LaneColor = 'green' | 'red';

/**
 * A code review takes over the screen on its own: lanes light up green (approve) or red (revert),
 * then the review line sweeps down to the squadron and the lead's lane decides.
 */
interface Review {
  phase: 'warn' | 'sweep' | 'clear';
  /** Seconds spent in the current phase. */
  time: number;
  lanes: LaneColor[];
  text: string;
  risky: boolean;
  lineY: number;
  chosenLane: number | null;
  fx: number;
  first: boolean;
}

interface Epic {
  x: number;
  y: number;
  w: number;
  h: number;
  speed: number;
  label: string;
  release: boolean;
  /** Taps left; every tap cracks it a bit more and the last one breaks it. */
  hp: number;
  maxHp: number;
  /** Seconds left of the squadron's beam after a tap. */
  beam: number;
  /** Crack polylines, relative to the epic's centre; every tap adds a starburst of them. */
  cracks: Array<Array<[number, number]>>;
  passed: boolean;
  dead: boolean;
  spark: number;
}

interface Pickup {
  kind: 'pod' | 'core';
  x: number;
  y: number;
  /** The agent a pod brings in; null for feature cores. */
  agent: AgentProfile | null;
  phase: number;
  dead: boolean;
}

/** Clean-merge shockwave that sweeps up from the lead craft. */
interface Shockwave {
  x: number;
  y: number;
  r: number;
}

interface Banner {
  text: string;
  life: number;
}

const S2 = CONFIG.stage2;
const TL = CONFIG.timeline;
const LEAD_SIZE = 72;
const WINGMAN_SIZE = 34;
const HAZARD_SIZE: Record<HazardKind, [number, number]> = {
  bug: [62, 54],
  lint: [72, 40],
  refactor: [78, 70],
};
/** Deploy-sprint formation slots [dx, dy] behind the lead, left to right, by wingman count. */
const SPRINT_SLOTS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [],
  [[-58, 46]],
  [
    [-58, 46],
    [58, 46],
  ],
  [
    [-58, 46],
    [0, 94],
    [58, 46],
  ],
  [
    [-112, 100],
    [-58, 46],
    [58, 46],
    [112, 100],
  ],
];
const CLEAN_DIFFS = [
  '+ user?.name ?: "guest"',
  '+ tests pass ✓',
  '~ refactor: extract fn',
  '+ null check added',
  '- unused import',
  '+ docs: update README',
  '~ rename: clearer var',
  '+ retry with backoff',
];
const RISKY_DIFFS = [
  'rm -rf /',
  'null.run()',
  'API_KEY leaked',
  '- if (!auth) return',
  'DROP TABLE users;',
  'while (true) {}',
  'catch (e) {}',
  '@Disabled all tests',
];
// Same names as the Stage 1 obstacles: the problems from the ground, now handled by agents.
// The first two epics of a run are always LEGACY CODE, then MANUAL TESTS.
const EPIC_LABELS = [
  'LEGACY CODE',
  'MANUAL TESTS',
  'BOILERPLATE',
  'MERGE CONFLICT',
  'SPAGHETTI CODE',
  'BIG MIGRATION',
  'FLAKY TESTS',
];
// Reviews announce themselves (see renderReviewOverlay), so the act banners skip them and wait
// while one is running.
/**
 * A starburst of jagged crack polylines around a hit point. The release gate gets far longer,
 * branching cracks so that after a few taps they run across the whole gate.
 */
function crackBundle(x: number, y: number, w: number, h: number, big: boolean): Array<Array<[number, number]>> {
  const lines: Array<Array<[number, number]>> = [];
  const branches = big ? randInt(6, 7) : randInt(4, 5);
  const segments = big ? 5 : 3;
  const [minLen, maxLen] = big ? [34, 70] : [12, 26];
  const inside = (px: number, py: number): [number, number] => [
    clamp(px, -w / 2 + 4, w / 2 - 4),
    clamp(py, -h / 2 + 4, h / 2 - 4),
  ];
  for (let b = 0; b < branches; b++) {
    // Big cracks favour the long horizontal axis so they spread across the gate.
    let angle = big
      ? (b % 2 === 0 ? 0 : Math.PI) + rand(-0.9, 0.9)
      : (b / branches) * TAU + rand(-0.4, 0.4);
    let [px, py] = [x, y];
    const line: Array<[number, number]> = [[px, py]];
    for (let k = 0; k < segments; k++) {
      angle += rand(-0.6, 0.6);
      const len = rand(minLen, maxLen) * (1 - k * 0.12);
      [px, py] = inside(px + Math.cos(angle) * len, py + Math.sin(angle) * len);
      line.push([px, py]);
      if (big && k > 0 && Math.random() < 0.5) {
        // A short side branch splitting off.
        const side = angle + (Math.random() < 0.5 ? 1 : -1) * rand(0.7, 1.3);
        const sideLen = rand(20, 40);
        lines.push([[px, py], inside(px + Math.cos(side) * sideLen, py + Math.sin(side) * sideLen)]);
      }
    }
    lines.push(line);
  }
  return lines;
}

const ACT_BANNERS: Array<[number, string]> = [
  [TL.stage2Start + 0.5, 'SQUADRON ONLINE'],
  [S2.epics.firstAt - 0.5, 'TAP EPICS TO BREAK THEM'],
  [S2.peakTrafficAt, 'PEAK TRAFFIC'],
];
const BANNER_SECONDS = 2.2;
const REVIEW_CLEAR_SECONDS = 0.6;
const REVIEW_SECONDS = S2.reviews.warnSeconds + S2.reviews.travelSeconds + REVIEW_CLEAR_SECONDS;
/** A review never starts this close to the deploy sprint. */
const REVIEW_LAST_START = TL.sprintStart - 6;
/** Epics are kept this far ahead of a review, so they are usually delegated before it starts. */
const EPIC_REVIEW_CLEARANCE = 5;
/** Extra room around an epic's drawn box that still counts as tapping it. */
const EPIC_TAP_MARGIN = 22;
const LANE_COLORS: Record<LaneColor, string> = { green: COLORS.emerald, red: COLORS.red };

/** 30 s → up to 100 s: squadron command in bright daylight. */
export class Stage2Air implements Scene {
  readonly id = 'air';
  readonly backdrop = COLORS.skyBottom;
  private readonly airline: Airline;
  private readonly callouts = new Callouts();
  private readonly lead: { x: number; y: number; targetX: number; tilt: number; trail: TrailPoint[] };
  private wingmen: Wingman[] = [];
  private bolts: Bolt[] = [];
  private hazards: Hazard[] = [];
  private review: Review | null = null;
  private epics: Epic[] = [];
  private pickups: Pickup[] = [];
  private shockwaves: Shockwave[] = [];
  private banner: Banner | null = null;
  private readonly reviewTimes: number[] = [...S2.reviews.at];
  private readonly epicTimes: number[] = [];
  private reviewsStarted = 0;
  private nextWave: number = TL.stage2Start + 0.8;
  private nextCore: number = S2.cores.from;
  private podIndex = 0;
  private lastPodAt = Number.NEGATIVE_INFINITY;
  private epicsSpawned = 0;
  private lastEpicLabel = '';
  private bannerIndex = 0;
  private releaseSpawned = false;
  private sprint = false;
  private leadFire = 0;
  private damageFlash = 0;
  private shield = 0;
  private scrollOffset = 0;
  private scrollSpeed: number = S2.scrollSpeed.start;
  private ghostHint = true;
  private ending: { kind: 'shipped' | 'emergency'; time: number } | null = null;
  private fps = 60;
  private readonly kodee = new KodeeCameo({
    pose: 'jumping',
    lines: ['GET SOME AIR!'],
    highlight: 'AIR!',
    duration: S2.kodeeSeconds,
    cardSize: 104,
    fontSize: 26,
    layout: (view) => ({
      cardY: view.height - view.safeBottom - 104 - 18,
      bubbleBelow: false,
    }),
  });

  constructor(
    private readonly game: GameContext,
    private readonly session: RunSession,
    private readonly sky: Sky,
    start: { x: number; y: number },
  ) {
    this.airline = getAirline(session.pilot.airline);
    this.lead = { x: start.x, y: start.y, targetX: start.x, tilt: 0, trail: [] };
    this.addWingman(AGENTS[0], laneCenter(nearestLane(start.x) - 1), start.y + 36, false);
    // Epics are pushed past any review they would run into (or that would start right after them).
    let t = S2.epics.firstAt;
    while (t < TL.sprintStart - 6) {
      const clash = this.reviewTimes.find(
        (r) => t > r - EPIC_REVIEW_CLEARANCE && t < r + REVIEW_SECONDS + 0.5,
      );
      if (clash !== undefined) {
        t = clash + REVIEW_SECONDS + 0.5;
        continue;
      }
      this.epicTimes.push(t);
      t += S2.epics.every;
    }
  }

  private get t(): number {
    return this.session.elapsed;
  }

  private get height(): number {
    return this.game.view.height;
  }

  enter(): void {
    this.game.audio.setHum(true);
  }

  exit(): void {
    this.game.audio.setHum(false);
  }

  update(dt: number): void {
    this.fps = approach(this.fps, dt > 0 ? 1 / dt : 60, 3, dt);
    if (!this.ending) {
      this.session.elapsed += dt;
    }
    const t = this.t;
    if (!this.sprint && t >= TL.sprintStart && !this.ending) {
      this.startSprint();
    }
    const base = lerp(S2.scrollSpeed.start, S2.scrollSpeed.end, invLerp(TL.stage2Start, TL.sprintStart, t));
    this.scrollSpeed = approach(
      this.scrollSpeed,
      base * (this.sprint ? S2.sprintSpeedMultiplier : 1),
      2,
      dt,
    );
    const scroll = this.scrollSpeed * dt;
    this.scrollOffset += scroll;
    this.sky.update(dt, this.scrollSpeed);
    this.game.particles.shift(scroll * 0.6);

    if (!this.ending) {
      this.schedule(t);
      this.cueKodee(t);
    }
    this.kodee.update(dt);
    this.updateLead(dt);
    this.updateFormation(dt);
    this.updateFiring(dt);
    this.updateHazards(dt, scroll);
    this.updateReview(dt);
    this.updateEpics(dt);
    this.updatePickups(dt, scroll);
    this.updateShockwaves(dt);
    this.callouts.update(dt);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.5);
    this.shield = Math.max(0, this.shield - dt * 2);
    if (this.banner) {
      this.banner.life -= dt;
      if (this.banner.life <= 0) {
        this.banner = null;
      }
    }
    if (!this.ending && t >= TL.maxSeconds) {
      this.session.elapsed = TL.maxSeconds;
      this.startEnding('shipped');
    }
    if (this.ending) {
      this.updateEnding(dt);
    }
  }

  // ───────────────────────────── scheduling ─────────────────────────────

  /**
   * Mid-flight, Kodee pops up in a bottom corner (below the squadron, away from the action) and
   * cheers "GET SOME AIR!" at the incoming obstacles — a fresh swarm is sent in right away.
   */
  private cueKodee(t: number): void {
    if (this.kodee.started || t < S2.kodeeAt || t > TL.sprintStart - 4) {
      return;
    }
    if (this.reviewActive()) {
      return;
    }
    this.kodee.start(this.lead.x < this.game.view.width / 2 ? 1 : -1);
    this.game.audio.sfx('kodee');
    this.nextWave = Math.min(this.nextWave, t);
  }

  private reviewActive(): boolean {
    return this.review !== null && this.review.phase !== 'clear';
  }

  /** Something the player is still dealing with: a review waits until these are gone. */
  private reviewBlocked(): boolean {
    return (
      this.epics.some((e) => !e.dead && !e.passed) ||
      this.pickups.some((p) => p.kind === 'pod' && !p.dead && p.y < this.lead.y + 40)
    );
  }

  private schedule(t: number): void {
    const nextReview = this.reviewTimes[0];
    if (!this.review && nextReview !== undefined && t >= nextReview) {
      if (t >= REVIEW_LAST_START) {
        this.reviewTimes.length = 0;
      } else if (!this.reviewBlocked()) {
        this.reviewTimes.shift();
        this.startReview();
      }
    }
    // Due (possibly deferred) or running: nothing new spawns, so the review can start and stay alone.
    const holding = this.review !== null || (nextReview !== undefined && t >= nextReview);
    const reviewSoon = nextReview !== undefined && t >= nextReview - BANNER_SECONDS;
    if (
      this.bannerIndex < ACT_BANNERS.length &&
      t >= ACT_BANNERS[this.bannerIndex][0] &&
      !holding &&
      !reviewSoon
    ) {
      this.showBanner(ACT_BANNERS[this.bannerIndex][1]);
      this.bannerIndex++;
    }
    if (holding) {
      return;
    }
    if (this.epicTimes.length > 0 && t >= this.epicTimes[0]) {
      this.epicTimes.shift();
      this.spawnEpic(false);
    }
    if (!this.releaseSpawned && t >= S2.release.spawnAt) {
      this.releaseSpawned = true;
      this.spawnEpic(true);
    }
    const podDue =
      this.podIndex < S2.pods.at.length
        ? t >= S2.pods.at[this.podIndex] && t >= this.lastPodAt + 3
        : this.wingmen.length < AGENTS.length &&
          t >= this.lastPodAt + S2.pods.retryEvery &&
          !this.pickups.some((p) => p.kind === 'pod');
    if (podDue && t < TL.sprintStart - 2 && !this.podDelaysReview(t, nextReview)) {
      this.podIndex = Math.min(this.podIndex + 1, S2.pods.at.length);
      this.spawnPod();
    }
    if (t >= this.nextCore && t < TL.maxSeconds - 3) {
      this.nextCore = t + S2.cores.every * rand(0.8, 1.2);
      this.spawnCore(laneCenter(randInt(0, S2.lanes - 1)), -40);
    }
    const reviewImminent = nextReview !== undefined && t >= nextReview - 0.6;
    if (t >= this.nextWave && !reviewImminent) {
      this.spawnWave(t);
    }
  }

  private spawnWave(t: number): void {
    const peak = t >= S2.peakTrafficAt;
    const pool: HazardKind[] = ['bug', 'bug', 'lint'];
    if (t >= TL.graceUntil) {
      pool.push('refactor');
    }
    if (peak) {
      pool.push('refactor', 'bug');
    }
    if (this.sprint) {
      pool.splice(0, pool.length, 'bug', 'lint');
    }
    const maxCount = t < TL.graceUntil ? 3 : peak ? 5 : 4;
    const blocked = this.epicLanes();
    const spawnY = -40;
    const interval = lerp(
      S2.waveInterval.start,
      S2.waveInterval.end,
      invLerp(TL.stage2Start, TL.sprintStart, t),
    );
    this.nextWave = t + (this.sprint ? 1.15 : interval) * rand(0.85, 1.15);
    const free = [0, 1, 2, 3, 4].filter((lane) => !blocked.has(lane));
    if (free.length === 0) {
      return;
    }
    // A wave never fills every lane, so there is always a gap to dodge through.
    const room = Math.min(free.length, S2.lanes - 1);
    let lanes: number[];
    let swarmKind: HazardKind | null = null;
    if (Math.random() < 0.55 && room >= 2) {
      const count = Math.min(randInt(2, maxCount), room);
      const start = randInt(0, free.length - count);
      lanes = free.slice(start, start + count);
      swarmKind = pick(pool);
    } else {
      lanes = shuffle([...free]).slice(0, Math.min(randInt(1, maxCount - 1), room));
    }
    for (const lane of lanes) {
      this.hazards.push(
        this.createHazard(swarmKind ?? pick(pool), laneCenter(lane), spawnY - rand(0, 30)),
      );
    }
  }

  /** Lanes covered by an epic in the upper part of the screen, where new things spawn. */
  private epicLanes(): Set<number> {
    const blocked = new Set<number>();
    for (const epic of this.epics) {
      if (epic.dead || epic.release || epic.y >= this.height * 0.45) {
        continue;
      }
      for (let lane = 0; lane < S2.lanes; lane++) {
        if (Math.abs(laneCenter(lane) - epic.x) < epic.w / 2 + 20) {
          blocked.add(lane);
        }
      }
    }
    return blocked;
  }

  /** True if a pod spawned now would still be on its way well after the next review is due. */
  private podDelaysReview(t: number, nextReview: number | undefined): boolean {
    if (nextReview === undefined) {
      return false;
    }
    const arrival = t + (this.lead.y + 90) / Math.max(1, this.scrollSpeed * 0.8);
    return arrival > nextReview + 3;
  }

  private createHazard(kind: HazardKind, x: number, y: number): Hazard {
    const [w, h] = HAZARD_SIZE[kind];
    const hp = S2.hazardHp[kind];
    return { kind, x, y, w, h, hp, maxHp: hp, flash: 0, phase: rand(0, TAU), dead: false };
  }

  private spawnEpic(release: boolean): void {
    const { width } = this.game.view;
    if (release) {
      const h = 150;
      const startY = -h / 2 - 10;
      const arriveY = this.lead.y - h / 2;
      this.epics.push({
        x: width / 2,
        y: startY,
        w: width - 40,
        h,
        speed: (arriveY - startY) / (S2.release.arriveAt - S2.release.spawnAt),
        label: 'PRODUCTION RELEASE GATE',
        release: true,
        hp: S2.release.taps,
        maxHp: S2.release.taps,
        beam: 0,
        cracks: [],
        passed: false,
        dead: false,
        spark: 0,
      });
      return;
    }
    const center = randInt(1, S2.lanes - 2);
    const h = 116;
    this.epics.push({
      x: laneCenter(center),
      y: -h / 2 - 10,
      w: S2.laneWidth * 3 - 16,
      h,
      speed: S2.epics.speed,
      label: this.nextEpicLabel(),
      release: false,
      hp: S2.epics.taps,
      maxHp: S2.epics.taps,
      beam: 0,
      cracks: [],
      passed: false,
      dead: false,
      spark: 0,
    });
  }

  /** LEGACY CODE first, MANUAL TESTS second, then random picks without immediate repeats. */
  private nextEpicLabel(): string {
    const label =
      this.epicsSpawned < 2
        ? EPIC_LABELS[this.epicsSpawned]
        : pick(EPIC_LABELS.filter((l) => l !== this.lastEpicLabel));
    this.epicsSpawned++;
    this.lastEpicLabel = label;
    return label;
  }

  private spawnPod(): void {
    const agent = AGENTS.find(
      (a) =>
        !this.wingmen.some((w) => w.agent.id === a.id) &&
        !this.pickups.some((p) => p.agent?.id === a.id),
    );
    if (!agent) {
      return;
    }
    this.lastPodAt = this.t;
    const blocked = this.epicLanes();
    const lanes = [-2, -1, 1, 2]
      .map((d) => nearestLane(this.lead.x) + d)
      .filter((lane) => lane >= 0 && lane < S2.lanes);
    const open = lanes.filter((lane) => !blocked.has(lane));
    const lane = pick(open.length > 0 ? open : lanes);
    this.pickups.push({ kind: 'pod', x: laneCenter(lane), y: -50, agent, phase: 0, dead: false });
  }

  private spawnCore(x: number, y: number): void {
    this.pickups.push({ kind: 'core', x, y, agent: null, phase: rand(0, TAU), dead: false });
  }

  private showBanner(text: string): void {
    this.banner = { text, life: 2.2 };
  }

  private startSprint(): void {
    this.sprint = true;
    this.showBanner('DEPLOY SPRINT');
    this.game.audio.setTempo(138);
    this.game.audio.setIntensity(1);
    this.callouts.add('DEPLOY SPRINT', this.game.view.width / 2, this.height * 0.42, {
      color: COLORS.ink,
      outline: '#FFFFFF',
      size: 46,
      duration: 1.6,
    });
  }

  // ───────────────────────────── squadron ─────────────────────────────

  private addWingman(agent: AgentProfile, x: number, y: number, announce: boolean): void {
    if (this.wingmen.some((w) => w.agent.id === agent.id)) {
      return;
    }
    this.wingmen.push({
      agent,
      x,
      y,
      targetX: x,
      targetY: y,
      fireTimer: rand(0, S2.wingmanFireInterval),
      trail: [],
      ping: 0,
      joinFlash: announce ? 1 : 0,
    });
    this.session.agentPeak = Math.max(this.session.agentPeak, this.wingmen.length);
    if (announce) {
      this.callouts.add(`+ ${agent.name} JOINED`, this.game.view.width / 2, this.height * 0.5, {
        color: agent.color,
        outline: COLORS.ink,
        size: 30,
      });
    }
  }

  private updateLead(dt: number): void {
    const lead = this.lead;
    if (!this.ending) {
      const held = this.game.input.held;
      if (held.has('left')) {
        lead.targetX -= S2.keySteerSpeed * dt;
      }
      if (held.has('right')) {
        lead.targetX += S2.keySteerSpeed * dt;
      }
      lead.targetX = clamp(lead.targetX, SKY_MIN_X - 20, SKY_MAX_X + 20);
      const before = lead.x;
      lead.x = approach(lead.x, lead.targetX, 22, dt);
      const vx = dt > 0 ? (lead.x - before) / dt : 0;
      lead.tilt = approach(lead.tilt, clamp(vx / 1400, -0.35, 0.35), 12, dt);
    }
    this.pushTrail(lead.trail, lead.x, lead.y + 34, dt);
  }

  private pushTrail(trail: TrailPoint[], x: number, y: number, dt: number): void {
    for (const p of trail) {
      p.y += this.scrollSpeed * dt * 0.8;
    }
    trail.unshift({ x, y });
    if (trail.length > 16) {
      trail.pop();
    }
  }

  private updateFormation(dt: number): void {
    const lead = this.lead;
    // Slots are handed out left to right in the wingmen's current order, so they never cross each other.
    const ordered = [...this.wingmen].sort((a, b) => a.x - b.x);
    if (this.sprint) {
      const slots = SPRINT_SLOTS[Math.min(ordered.length, SPRINT_SLOTS.length - 1)];
      const edge = WINGMAN_SIZE / 2 + 4;
      // Near a screen edge that wing is squeezed (and pushed back a little) instead of stacking craft.
      const span = Math.max(1, ...slots.map(([dx]) => Math.abs(dx)));
      const leftScale = clamp((lead.x - edge) / span, 0.25, 1);
      const rightScale = clamp((this.game.view.width - edge - lead.x) / span, 0.25, 1);
      ordered.forEach((w, i) => {
        const [dx, dy] = slots[i];
        const scale = dx < 0 ? leftScale : dx > 0 ? rightScale : 1;
        w.targetX = lead.x + dx * scale;
        w.targetY = lead.y + dy + (1 - scale) * 30;
      });
    } else {
      const leadLane = nearestLane(lead.x);
      const preferred = [-1, 1, -2, 2, -3, 3, -4, 4]
        .map((d) => leadLane + d)
        .filter((lane) => lane >= 0 && lane < S2.lanes)
        .slice(0, this.wingmen.length)
        .map((lane) => laneCenter(lane))
        .sort((a, b) => a - b);
      ordered.forEach((w, i) => {
        w.targetX = preferred[i];
        w.targetY = lead.y + 36 + Math.abs(preferred[i] - lead.x) * 0.08;
      });
    }
    for (const w of this.wingmen) {
      if (!this.ending) {
        // A wingman swapping sides with the lead dips under it instead of flying through it.
        const crossing = Math.abs(w.targetX - lead.x) > 30;
        const dip = crossing ? Math.max(0, 1 - Math.abs(w.x - lead.x) / 50) * 34 : 0;
        w.x = approach(w.x, w.targetX, 9, dt);
        w.y = approach(w.y, w.targetY + dip, 9, dt);
      }
      w.ping = Math.max(0, w.ping - dt);
      w.joinFlash = Math.max(0, w.joinFlash - dt * 1.5);
      this.pushTrail(w.trail, w.x, w.y + 16, dt);
    }
  }

  private focusTarget(): Epic | undefined {
    return this.epics.find((e) => e.beam > 0 && !e.dead);
  }

  private updateFiring(dt: number): void {
    // The squadron holds fire during a review, so only the lanes and the review line are on screen.
    if (!this.ending && !this.review) {
      this.leadFire -= dt;
      if (this.leadFire <= 0) {
        this.leadFire = S2.leadFireInterval;
        this.bolts.push({ x: this.lead.x, y: this.lead.y - 40, color: this.airline.color });
      }
      const focusing = this.focusTarget() !== undefined;
      for (const w of this.wingmen) {
        w.fireTimer -= dt;
        if (w.fireTimer <= 0 && !focusing) {
          w.fireTimer = S2.wingmanFireInterval;
          this.bolts.push({ x: w.x, y: w.y - 20, color: w.agent.color });
        }
      }
    }
    for (const bolt of this.bolts) {
      bolt.y -= S2.boltSpeed * dt;
      for (const epic of this.epics) {
        if (
          !epic.dead &&
          !epic.release &&
          Math.abs(bolt.x - epic.x) < epic.w / 2 &&
          Math.abs(bolt.y - epic.y) < epic.h / 2
        ) {
          epic.spark = 0.06;
          bolt.y = -999;
          break;
        }
      }
      if (bolt.y < -40) {
        continue;
      }
      for (const h of this.hazards) {
        if (h.dead) {
          continue;
        }
        if (Math.abs(bolt.x - h.x) < h.w / 2 && Math.abs(bolt.y - h.y) < h.h / 2) {
          h.hp -= 1;
          h.flash = 0.08;
          bolt.y = -999;
          if (h.hp <= 0) {
            this.destroyHazard(h, true);
          }
          break;
        }
      }
    }
    this.bolts = this.bolts.filter((b) => b.y > -40);
  }

  // ───────────────────────────── hazards & events ─────────────────────────────

  private destroyHazard(h: Hazard, award: boolean): void {
    h.dead = true;
    if (award) {
      this.session.kills++;
      this.session.addPoints(S2.points[h.kind]);
    }
    const colors =
      h.kind === 'lint'
        ? ['#EAB308', COLORS.ink]
        : h.kind === 'refactor'
          ? ['#7C3AED', '#A78BFA', COLORS.ink]
          : ['#E11D48', '#FB7185', COLORS.ink];
    this.game.particles.burst(h.x, h.y, {
      count: h.kind === 'refactor' ? 18 : 11,
      color: colors,
      speed: [80, 280],
      size: [3, 6],
      life: [0.3, 0.6],
      shape: 'dot',
      vy: this.scrollSpeed * 0.4,
    });
  }

  private updateHazards(dt: number, scroll: number): void {
    const leadBox = { x: this.lead.x, y: this.lead.y, w: 44, h: 48 };
    for (const h of this.hazards) {
      if (h.dead) {
        continue;
      }
      h.y += scroll;
      h.phase += dt * 6;
      h.flash = Math.max(0, h.flash - dt);
      if (h.kind === 'bug') {
        h.x += Math.sin(h.phase * 0.5) * 12 * dt;
      }
      if (!this.ending && rectsOverlap(leadBox, { x: h.x, y: h.y, w: h.w * 0.8, h: h.h * 0.8 })) {
        this.hitLead(h);
      }
    }
    this.hazards = this.hazards.filter((h) => !h.dead && h.y < this.height + 80);
  }

  private hitLead(h: Hazard): void {
    this.destroyHazard(h, false);
    if (this.t < TL.graceUntil) {
      this.shield = 1;
      this.game.audio.sfx('revert');
      this.callouts.add('SHIELDED', this.lead.x, this.lead.y - 70, {
        color: '#0891B2',
        outline: '#FFFFFF',
        size: 22,
      });
      return;
    }
    this.applyDamage(S2.stability.hazardHit, 'HIT!');
  }

  private applyDamage(amount: number, label: string): void {
    const crashed = this.session.damage(amount);
    this.damageFlash = 1;
    this.game.shake(12);
    this.game.audio.sfx('stumble');
    vibrate(HAPTICS.stumble);
    this.callouts.add(`${label} -${amount}%`, this.lead.x, this.lead.y - 80, {
      color: COLORS.red,
      outline: '#FFFFFF',
      size: 24,
    });
    if (crashed) {
      this.startEnding('emergency');
    }
  }

  // ───────────────────────────── code reviews ─────────────────────────────

  private startReview(): void {
    const risky = Math.random() < S2.reviews.riskyChance;
    const lanes: LaneColor[] = Array.from({ length: S2.lanes }, () =>
      Math.random() < 0.5 ? 'green' : 'red',
    );
    if (lanes.every((c) => c === lanes[0])) {
      const flip = randInt(0, S2.lanes - 1);
      lanes[flip] = lanes[flip] === 'green' ? 'red' : 'green';
    }
    this.review = {
      phase: 'warn',
      time: 0,
      lanes,
      text: pick(risky ? RISKY_DIFFS : CLEAN_DIFFS),
      risky,
      lineY: this.reviewLineTop(),
      chosenLane: null,
      fx: 0,
      first: this.reviewsStarted === 0,
    };
    this.reviewsStarted++;
    this.banner = null;
    this.clearForReview();
    if (this.wingmen.length > 0) {
      this.wingmen[randInt(0, this.wingmen.length - 1)].ping = 1.2;
    }
    this.game.audio.sfx('gatePing');
  }

  /** Everything else on screen vanishes in a puff (no points), so the review is all that's left. */
  private clearForReview(): void {
    for (const h of this.hazards) {
      if (!h.dead) {
        h.dead = true;
        this.poof(h.x, h.y, 10);
      }
    }
    for (const p of this.pickups) {
      if (!p.dead) {
        p.dead = true;
        this.poof(p.x, p.y, p.kind === 'pod' ? 12 : 7);
      }
    }
    for (const epic of this.epics) {
      if (!epic.dead) {
        epic.dead = true;
        this.poof(epic.x, epic.y, 18);
      }
    }
    this.hazards = [];
    this.pickups = [];
    this.epics = [];
    this.bolts = [];
  }

  private poof(x: number, y: number, count: number): void {
    this.game.particles.burst(x, y, {
      count,
      color: ['#FFFFFF', '#E2E8F0', '#CBD5E1'],
      speed: [40, 150],
      size: [4, 9],
      life: [0.25, 0.5],
      shape: 'dot',
      drag: 2.5,
    });
  }

  /** Where the review line starts its sweep: just below the pinned diff card and instruction. */
  private reviewLineTop(): number {
    return this.reviewCardY() + 92;
  }

  private reviewCardY(): number {
    return this.game.view.safeTop + 10 + 192;
  }

  private updateReview(dt: number): void {
    const review = this.review;
    if (!review) {
      return;
    }
    review.time += dt;
    review.fx = Math.max(0, review.fx - dt * 1.6);
    if (review.phase === 'warn') {
      if (review.time >= S2.reviews.warnSeconds) {
        review.phase = 'sweep';
        review.time = 0;
      }
    } else if (review.phase === 'sweep') {
      const p = clamp(review.time / S2.reviews.travelSeconds, 0, 1);
      review.lineY = lerp(this.reviewLineTop(), this.lead.y, p);
      if (p >= 1) {
        if (!this.ending) {
          this.resolveReview(review, nearestLane(this.lead.x));
        }
        review.phase = 'clear';
        review.time = 0;
      }
    } else if (review.time >= REVIEW_CLEAR_SECONDS) {
      this.review = null;
      const t = this.t;
      this.nextWave = Math.max(this.nextWave, t + 0.3);
      this.nextCore = Math.max(this.nextCore, t + 1.5);
    }
  }

  private resolveReview(review: Review, lane: number): void {
    const session = this.session;
    review.chosenLane = lane;
    review.fx = 1;
    const approved = review.lanes[lane] === 'green';
    session.reviewsTotal++;
    const { width } = this.game.view;
    const cx = width / 2;
    const cy = this.lead.y - 110;
    let verdict: string;
    let verdictColor: string;
    if (!review.risky && approved) {
      session.reviewsCorrect++;
      session.raiseCombo();
      const points = session.addPoints(S2.points.cleanMerge);
      session.repair(S2.stability.cleanMerge);
      verdict = `CLEAN MERGE ✓ +${points}`;
      verdictColor = '#047857';
      this.game.audio.sfx('merge');
      vibrate(HAPTICS.merge);
      this.shockwaves.push({ x: this.lead.x, y: this.lead.y, r: 10 });
      this.callouts.add(`x${session.combo} COMBO`, cx, cy - 46, {
        color: COLORS.magenta,
        outline: '#FFFFFF',
        size: 24,
      });
    } else if (review.risky && !approved) {
      session.reviewsCorrect++;
      const points = session.addPoints(S2.points.sharpReviewer);
      verdict = `SHARP REVIEWER! +${points}`;
      verdictColor = '#047857';
      this.game.audio.sfx('revert');
      vibrate(HAPTICS.revert);
    } else if (review.risky && approved) {
      session.halveCombo();
      verdict = 'TURBULENCE! BAD CHANGE SHIPPED';
      verdictColor = COLORS.red;
      this.game.audio.sfx('turbulence');
      this.game.shake(18);
      this.applyDamage(S2.stability.approveRisky, 'TURBULENCE');
    } else {
      session.resetCombo();
      verdict = 'REVERTED A CLEAN CHANGE';
      verdictColor = '#B45309';
      this.game.audio.sfx('click');
    }
    this.callouts.add(verdict, cx, cy, {
      color: verdictColor,
      outline: '#FFFFFF',
      size: 26,
      duration: 1.4,
    });
  }

  private updateEpics(dt: number): void {
    for (const epic of this.epics) {
      if (epic.dead) {
        continue;
      }
      epic.spark = Math.max(0, epic.spark - dt);
      epic.beam = Math.max(0, epic.beam - dt);
      epic.y += epic.speed * dt;
      if (!epic.passed && !this.ending && epic.y >= this.lead.y) {
        epic.passed = true;
        this.session.resetCombo();
        this.applyDamage(S2.stability.missedEpic, epic.release ? 'RELEASE BLOCKED' : 'MISSED EPIC');
      }
      if (epic.y - epic.h / 2 > this.height + 20) {
        epic.dead = true;
      }
    }
    this.epics = this.epics.filter((e) => !e.dead);
  }

  /**
   * Taps (onTarget) only hit an epic whose drawn box, grown by EPIC_TAP_MARGIN, contains the tap
   * point; the keyboard hits whichever epic is nearest to (x, y). Each hit cracks it; the last one
   * hands it to the squadron and breaks it.
   */
  private delegate(x: number, y: number, onTarget: boolean): void {
    if (this.ending) {
      return;
    }
    const distance = (e: Epic) =>
      Math.hypot(Math.max(0, Math.abs(x - e.x) - e.w / 2), Math.max(0, Math.abs(y - e.y) - e.h / 2));
    const live = this.epics.filter((e) => !e.dead && !e.passed && e.y + e.h / 2 > 0);
    const candidates = onTarget
      ? live.filter(
          (e) =>
            Math.abs(x - e.x) <= e.w / 2 + EPIC_TAP_MARGIN &&
            Math.abs(y - e.y) <= e.h / 2 + EPIC_TAP_MARGIN,
        )
      : live;
    if (candidates.length === 0) {
      if (onTarget && live.length > 0) {
        this.game.particles.burst(x, y, {
          count: 5,
          color: withAlpha(COLORS.ink, 0.35),
          speed: [30, 90],
          size: [2, 4],
          life: [0.2, 0.35],
          shape: 'dot',
        });
      }
      return;
    }
    const epic = candidates.sort((a, b) => distance(a) - distance(b))[0];
    const hx = onTarget ? clamp(x - epic.x, -epic.w / 2 + 18, epic.w / 2 - 18) : rand(-epic.w / 3, epic.w / 3);
    const hy = onTarget ? clamp(y - epic.y, -epic.h / 2 + 14, epic.h / 2 - 14) : rand(-epic.h / 4, epic.h / 4);
    epic.hp--;
    epic.beam = 0.28;
    epic.spark = 0.08;
    epic.cracks.push(...crackBundle(hx, hy, epic.w, epic.h, epic.release));
    this.ghostHint = false;
    this.game.particles.burst(epic.x + hx, epic.y + hy, {
      count: 14,
      color: [COLORS.ink, COLORS.amber, '#FFFFFF'],
      speed: [80, 260],
      size: [2, 5],
      life: [0.25, 0.5],
      shape: 'dot',
      drag: 2,
    });
    this.game.audio.sfx('delegate');
    vibrate(HAPTICS.delegate);
    if (epic.hp <= 0) {
      this.completeEpic(epic);
    } else {
      this.game.shake(epic.release ? 5 : 3);
    }
  }

  private completeEpic(epic: Epic): void {
    const session = this.session;
    epic.dead = true;
    session.delegations++;
    session.featuresShipped++;
    this.game.audio.sfx('explosion');
    this.game.shake(epic.release ? 16 : 8);
    this.game.particles.burst(epic.x, epic.y, {
      count: epic.release ? 90 : 46,
      color: [COLORS.ink, COLORS.amber, ...this.wingmen.map((w) => w.agent.color)],
      speed: [120, epic.release ? 620 : 420],
      size: [3, 8],
      life: [0.5, 1.1],
      shape: 'dot',
      drag: 1.6,
    });
    if (epic.release) {
      session.releaseShipped = true;
      const points = session.addPoints(S2.points.release);
      this.callouts.add(`RELEASE SHIPPED! +${points}`, epic.x, Math.max(epic.y, this.height * 0.3), {
        color: COLORS.ink,
        outline: '#FFFFFF',
        size: 30,
        duration: 1.6,
      });
      this.startEnding('shipped');
      return;
    }
    const points = session.addPoints(S2.points.delegated);
    this.callouts.add(`DELEGATED! +${points}`, epic.x, epic.y, {
      color: '#0E7490',
      outline: '#FFFFFF',
      size: 30,
    });
  }

  private updatePickups(dt: number, scroll: number): void {
    const leadBox = { x: this.lead.x, y: this.lead.y, w: 60, h: 64 };
    for (const p of this.pickups) {
      p.phase += dt;
      p.y += scroll * (p.kind === 'pod' ? 0.8 : 1);
      if (this.ending || p.dead) {
        continue;
      }
      const size = p.kind === 'pod' ? [76, 76] : [44, 44];
      if (!rectsOverlap(leadBox, { x: p.x, y: p.y, w: size[0], h: size[1] })) {
        continue;
      }
      p.dead = true;
      if (p.agent) {
        this.session.addPoints(S2.points.agentPod);
        this.addWingman(p.agent, p.x, p.y, true);
        this.game.audio.sfx('pod');
      } else {
        const points = this.session.addPoints(S2.points.featureCore);
        this.session.repair(S2.stability.featureCore);
        this.session.featuresShipped++;
        this.game.audio.sfx('core');
        this.callouts.add(`+${points} FEATURE`, p.x, p.y - 30, {
          color: '#047857',
          outline: '#FFFFFF',
          size: 20,
        });
      }
    }
    this.pickups = this.pickups.filter((p) => !p.dead && p.y < this.height + 80);
  }

  private updateShockwaves(dt: number): void {
    for (const wave of this.shockwaves) {
      wave.r += 950 * dt;
    }
    this.shockwaves = this.shockwaves.filter((w) => w.r < this.height * 1.3);
  }

  // ───────────────────────────── endings ─────────────────────────────

  private startEnding(kind: 'shipped' | 'emergency'): void {
    if (this.ending) {
      return;
    }
    this.ending = { kind, time: 0 };
    this.session.status = kind;
    this.game.audio.setHum(false);
    if (kind === 'emergency') {
      this.game.audio.stopMusic();
      this.game.audio.sfx('alarm');
      vibrate(HAPTICS.emergency);
      this.game.shake(18);
    } else {
      this.game.audio.sfx('shipped');
      const { width } = this.game.view;
      for (let i = 0; i < 5; i++) {
        this.game.particles.burst((width / 6) * (i + 1), this.height * 0.45, {
          count: 24,
          color: [this.airline.color, COLORS.ink, ...AGENTS.map((a) => a.color)],
          speed: [180, 520],
          size: [3, 7],
          life: [0.8, 1.5],
          shape: 'square',
          gravity: 420,
          drag: 1.2,
        });
      }
    }
  }

  private updateEnding(dt: number): void {
    const ending = this.ending!;
    ending.time += dt;
    const lead = this.lead;
    if (ending.kind === 'emergency') {
      lead.tilt += dt * 7;
      lead.y += (110 + 260 * ending.time) * dt;
      lead.x += Math.sin(ending.time * 5) * 90 * dt;
      if (Math.random() < 0.8) {
        this.game.particles.burst(lead.x, lead.y + 20, {
          count: 2,
          color: ['#52525B', '#71717A', '#A1A1AA'],
          speed: [20, 70],
          size: [6, 12],
          life: [0.6, 1.0],
        });
      }
      // Wingmen peel away outwards (left half left, right half right), so they never cross.
      const ordered = [...this.wingmen].sort((a, b) => a.x - b.x);
      const mid = (ordered.length - 1) / 2;
      ordered.forEach((w, k) => {
        w.x += (k < mid ? -1 : 1) * (130 + 50 * Math.abs(k - mid)) * dt;
        w.y += 120 * dt;
      });
    } else {
      const climb = (220 + 1100 * ending.time) * dt;
      lead.y -= climb;
      lead.tilt = approach(lead.tilt, 0, 8, dt);
      for (const w of this.wingmen) {
        w.y -= climb * 0.95;
      }
    }
    if (ending.time >= (ending.kind === 'emergency' ? 2.7 : 2.3)) {
      this.ending = null;
      this.game.finishRun(this.session);
    }
  }

  // ───────────────────────────── input ─────────────────────────────

  onGesture(gesture: Gesture): void {
    if (gesture.type === 'drag') {
      this.lead.targetX += gesture.dx * S2.steerSensitivity;
    } else if (gesture.type === 'hover') {
      this.lead.targetX = gesture.x;
    } else if (gesture.type === 'tap') {
      this.delegate(gesture.x, gesture.y, true);
    }
  }

  onKey(action: KeyAction, down: boolean): void {
    if (!down) {
      return;
    }
    switch (action) {
      case 'delegate':
      case 'smash':
        this.delegate(this.lead.x, this.lead.y, false);
        break;
      case 'debugSprint':
        this.session.elapsed = Math.max(this.session.elapsed, TL.sprintStart - 0.5);
        this.reviewTimes.length = 0;
        this.epicTimes.length = 0;
        this.review = null;
        break;
      case 'debugCrash':
        this.session.godMode = false;
        this.applyDamage(this.session.stability, 'DEBUG');
        break;
      case 'debugSkip':
        this.session.elapsed = Math.min(this.session.elapsed + 10, TL.maxSeconds - 1);
        break;
      default:
        break;
    }
  }

  debugState(): Record<string, unknown> {
    const review = this.review;
    return {
      leadX: this.lead.x,
      leadY: this.lead.y,
      width: this.game.view.width,
      wingmen: this.wingmen.length,
      review: review
        ? {
            phase: review.phase,
            lineY: review.lineY,
            lanes: [...review.lanes],
            risky: review.risky,
            correctColor: review.risky ? 'red' : 'green',
            laneXs: review.lanes.map((_, lane) => laneCenter(lane)),
            laneWidth: S2.laneWidth,
          }
        : null,
      pods: this.pickups.filter((p) => p.kind === 'pod').map((p) => ({ x: p.x, y: p.y })),
      epics: this.epics
        .filter((e) => !e.dead && !e.passed && e.y + e.h / 2 > 0)
        .map((e) => ({ x: e.x, y: e.y, w: e.w, h: e.h, hp: e.hp, release: e.release })),
      ending: this.ending?.kind ?? null,
      kodee: this.kodee.active,
    };
  }

  // ───────────────────────────── rendering ─────────────────────────────

  render(ctx: CanvasRenderingContext2D): void {
    const occupied = new Set<number>([nearestLane(this.lead.x)]);
    if (!this.sprint) {
      this.wingmen.forEach((w) => occupied.add(nearestLane(w.targetX)));
    }
    this.sky.renderBackground(ctx);
    this.sky.renderClouds(ctx, 0);
    this.sky.renderLanes(ctx, occupied, this.scrollOffset);
    for (const p of this.pickups) {
      this.renderPickup(ctx, p);
    }
    // The release gate is huge, so traffic flies down over it instead of hiding behind it.
    for (const epic of this.epics) {
      if (epic.release) {
        this.renderEpic(ctx, epic);
      }
    }
    for (const h of this.hazards) {
      this.renderHazard(ctx, h);
    }
    for (const epic of this.epics.filter((e) => !e.release)) {
      this.renderEpic(ctx, epic);
    }
    this.renderReviewLanes(ctx);
    this.renderBolts(ctx);
    this.renderSquadron(ctx);
    for (const wave of this.shockwaves) {
      const alpha = 1 - wave.r / (this.height * 1.3);
      ctx.strokeStyle = `rgba(8, 145, 178, ${alpha * 0.85})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(wave.x, wave.y, wave.r, Math.PI * 1.02, Math.PI * 1.98);
      ctx.stroke();
      ctx.strokeStyle = `rgba(34, 211, 238, ${alpha * 0.4})`;
      ctx.lineWidth = 14;
      ctx.stroke();
    }
    this.sky.renderClouds(ctx, 1, 0.9);
    this.renderReviewOverlay(ctx);
    this.game.particles.render(ctx);
    this.callouts.render(ctx);
    this.kodee.render(ctx, this.game.view);
    if (this.damageFlash > 0) {
      this.renderVignette(ctx, `rgba(239, 68, 68, ${0.45 * this.damageFlash})`);
    }
    this.renderHud(ctx);
    this.renderEndingOverlay(ctx);
    if (this.game.debug.enabled) {
      this.renderDebug(ctx);
    }
  }

  private renderTrail(ctx: CanvasRenderingContext2D, trail: TrailPoint[], color: string, width: number): void {
    ctx.lineCap = 'round';
    for (let i = 1; i < trail.length; i++) {
      const fade = 1 - i / trail.length;
      ctx.strokeStyle = withAlpha(color, 0.55 * fade);
      ctx.lineWidth = width * fade + 1;
      ctx.beginPath();
      ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
      ctx.lineTo(trail[i].x, trail[i].y);
      ctx.stroke();
    }
  }

  private renderSquadron(ctx: CanvasRenderingContext2D): void {
    const lead = this.lead;
    const t = this.t;
    const focus = this.focusTarget();
    if (focus) {
      ctx.save();
      ctx.fillStyle = COLORS.ink;
      const dx = focus.x - lead.x;
      const dy = focus.y + focus.h / 2 - (lead.y - 40);
      const steps = Math.floor(Math.hypot(dx, dy) / 14);
      for (let i = 1; i < steps; i++) {
        if ((i + Math.floor(t * 20)) % 3 === 0) {
          continue;
        }
        ctx.beginPath();
        ctx.arc(lead.x + (dx * i) / steps, lead.y - 40 + (dy * i) / steps, 2.6, 0, TAU);
        ctx.fill();
      }
      for (const w of this.wingmen) {
        const flicker = 0.75 + 0.25 * Math.sin(t * 50 + w.x);
        ctx.strokeStyle = withAlpha(w.agent.color, 0.85 * flicker);
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(w.x, w.y - 16);
        ctx.lineTo(focus.x + (w.x - lead.x) * 0.1, focus.y + focus.h * 0.2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    }
    this.renderTrail(ctx, lead.trail, this.airline.color, 8);
    for (const w of this.wingmen) {
      this.renderTrail(ctx, w.trail, w.agent.color, 5);
    }
    for (const w of this.wingmen) {
      drawWingman(ctx, w.x, w.y + Math.sin(t * 3 + w.x) * 2, WINGMAN_SIZE, w.agent);
      if (w.joinFlash > 0) {
        ctx.strokeStyle = withAlpha(w.agent.color, w.joinFlash);
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(w.x, w.y, 30 + (1 - w.joinFlash) * 40, 0, TAU);
        ctx.stroke();
      }
      if (w.ping > 0) {
        const bob = Math.sin(t * 14) * 3;
        ctx.fillStyle = COLORS.magenta;
        roundRectPath(ctx, w.x - 13, w.y - 58 + bob, 26, 26, 8);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = monoFont(18, 800);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('!', w.x, w.y - 44 + bob);
      }
    }
    if (this.shield > 0 || this.t < TL.graceUntil) {
      const alpha = Math.max(this.shield, this.t < TL.graceUntil ? 0.35 : 0);
      ctx.strokeStyle = `rgba(8, 145, 178, ${alpha})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(lead.x, lead.y, 50 + this.shield * 10, 0, TAU);
      ctx.stroke();
    }
    drawLeadCraft(ctx, lead.x, lead.y, LEAD_SIZE, this.airline, {
      tilt: lead.tilt,
      time: t,
      flash: this.damageFlash * 0.8,
    });
  }

  private renderBolts(ctx: CanvasRenderingContext2D): void {
    ctx.lineCap = 'round';
    for (const bolt of this.bolts) {
      ctx.strokeStyle = bolt.color;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(bolt.x, bolt.y);
      ctx.lineTo(bolt.x, bolt.y + 20);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  private renderHazard(ctx: CanvasRenderingContext2D, h: Hazard): void {
    ctx.save();
    ctx.translate(h.x, h.y);
    const ink = COLORS.ink;
    ctx.lineWidth = 3;
    ctx.strokeStyle = ink;
    if (h.kind === 'bug') {
      ctx.beginPath();
      for (let i = -1; i <= 1; i++) {
        const swing = Math.sin(h.phase + i) * 4;
        ctx.moveTo(-14, i * 11);
        ctx.lineTo(-28, i * 13 + swing);
        ctx.moveTo(14, i * 11);
        ctx.lineTo(28, i * 13 - swing);
      }
      ctx.stroke();
      ctx.fillStyle = h.flash > 0 ? '#FFFFFF' : '#E11D48';
      ctx.beginPath();
      ctx.ellipse(0, 4, 19, 23, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.lineTo(0, 26);
      ctx.stroke();
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.arc(0, -20, 10, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-6, -23, 4, 4);
      ctx.fillRect(2, -23, 4, 4);
    } else if (h.kind === 'lint') {
      ctx.lineJoin = 'round';
      for (let row = 0; row < 3; row++) {
        const y = -12 + row * 12;
        ctx.beginPath();
        for (let i = 0; i <= 8; i++) {
          const x = -32 + i * 8;
          const yy = y + (i % 2 === 0 ? -4 : 4) + Math.sin(h.phase + row) * 1.5;
          if (i === 0) {
            ctx.moveTo(x, yy);
          } else {
            ctx.lineTo(x, yy);
          }
        }
        ctx.lineWidth = 8;
        ctx.strokeStyle = ink;
        ctx.stroke();
        ctx.lineWidth = 4;
        ctx.strokeStyle = h.flash > 0 ? '#FFFFFF' : '#EAB308';
        ctx.stroke();
      }
    } else {
      const colors = ['#6D28D9', '#7C3AED', '#8B5CF6'];
      colors.forEach((color, i) => {
        ctx.save();
        ctx.rotate(Math.sin(h.phase * 0.4 + i) * 0.25);
        ctx.fillStyle = h.flash > 0 ? '#FFFFFF' : color;
        roundRectPath(ctx, -26 + i * 8, -26 + i * 6, 40, 40, 8);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      });
      ctx.fillStyle = '#FFFFFF';
      ctx.font = monoFont(18, 800);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('{ }', 4, 6);
    }
    if (h.hp < h.maxHp) {
      ctx.fillStyle = ink;
      for (let i = 0; i < h.hp; i++) {
        ctx.beginPath();
        ctx.arc(-((h.hp - 1) * 7) / 2 + i * 7, -h.h / 2 - 10, 2.6, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  /** Every tap leaves a bundle of cracks where the finger landed: dark grooves with a light edge. */
  private renderCracks(ctx: CanvasRenderingContext2D, epic: Epic): void {
    if (epic.cracks.length === 0) {
      return;
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const widths = epic.release ? [11, 3.5] : [5, 1.6];
    const colors = ['rgba(0, 0, 0, 0.9)', 'rgba(255, 255, 255, 0.9)'];
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = colors[pass];
      ctx.lineWidth = widths[pass];
      ctx.beginPath();
      for (const line of epic.cracks) {
        ctx.moveTo(epic.x + line[0][0], epic.y + line[0][1]);
        for (let k = 1; k < line.length; k++) {
          ctx.lineTo(epic.x + line[k][0], epic.y + line[k][1]);
        }
      }
      ctx.stroke();
    }
  }

  private renderEpic(ctx: CanvasRenderingContext2D, epic: Epic): void {
    const { x, y, w, h } = epic;
    const left = x - w / 2;
    const top = y - h / 2;
    const t = this.t;
    const shake = epic.beam > 0 ? Math.sin(t * 90) * 5 * (epic.beam / 0.28) : 0;
    ctx.save();
    ctx.translate(shake, 0);
    ctx.fillStyle = COLORS.ink;
    roundRectPath(ctx, left, top, w, h, 14);
    ctx.fill();
    ctx.save();
    roundRectPath(ctx, left, top, w, h, 14);
    ctx.clip();
    ctx.fillStyle = COLORS.amber;
    for (let sx = -40; sx < w + 40; sx += 34) {
      ctx.beginPath();
      ctx.moveTo(left + sx, top);
      ctx.lineTo(left + sx + 16, top);
      ctx.lineTo(left + sx + 4, top + 16);
      ctx.lineTo(left + sx - 12, top + 16);
      ctx.closePath();
      ctx.fill();
    }
    if (epic.release) {
      ctx.fillStyle = '#26262E';
      for (let bar = 0; bar < 4; bar++) {
        ctx.fillRect(left + 14, top + 30 + bar * 26, w - 28, 14);
      }
    }
    this.renderCracks(ctx, epic);
    ctx.restore();
    const damaged = epic.hp < epic.maxHp;
    ctx.strokeStyle = epic.beam > 0 ? '#FFFFFF' : damaged ? COLORS.cyan : COLORS.amber;
    ctx.lineWidth = epic.beam > 0 ? 6 : 3;
    roundRectPath(ctx, left, top, w, h, 14);
    ctx.stroke();

    const labelSize = epic.release ? 24 : 21;
    ctx.font = monoFont(labelSize, 800);
    const labelRoom = w - 40;
    const labelWidth = ctx.measureText(epic.label).width;
    if (labelWidth > labelRoom) {
      ctx.font = monoFont(Math.floor((labelSize * labelRoom) / labelWidth), 800);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(epic.label, x, top + (epic.release ? h - 22 : h * 0.52));

    // One pip per tap still needed.
    const pip = 9;
    const gap = 8;
    const rowW = epic.maxHp * pip * 2 + (epic.maxHp - 1) * gap;
    for (let i = 0; i < epic.maxHp; i++) {
      const px = x - rowW / 2 + pip + i * (pip * 2 + gap);
      const py = top + h - (epic.release ? 46 : 18);
      ctx.beginPath();
      ctx.arc(px, py, pip * 0.7, 0, TAU);
      ctx.fillStyle = i < epic.hp ? COLORS.amber : 'rgba(255, 255, 255, 0.18)';
      ctx.fill();
    }
    if (!epic.passed) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 8);
      const ix = left + w - 26;
      const iy = top + 34;
      ctx.strokeStyle = `rgba(34, 211, 238, ${0.4 + pulse * 0.6})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ix, iy, 10 + pulse * 6, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = COLORS.cyan;
      ctx.beginPath();
      ctx.arc(ix, iy, 6, 0, TAU);
      ctx.fill();
      if (this.ghostHint) {
        this.renderGhostHand(ctx, x, y, t);
      }
    }
    if (epic.spark > 0) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(x - w / 2, y + h / 2 - 3, w, 3);
    }
    ctx.restore();
  }

  private renderGhostHand(ctx: CanvasRenderingContext2D, x: number, y: number, t: number): void {
    const tap = (t * 1.4) % 1;
    const press = tap < 0.25 ? tap / 0.25 : tap < 0.45 ? 1 - (tap - 0.25) / 0.2 : 0;
    const hx = x + 40;
    const hy = y + 56 - press * 12;
    ctx.save();
    if (tap > 0.25 && tap < 0.7) {
      ctx.strokeStyle = `rgba(255, 255, 255, ${1 - (tap - 0.25) / 0.45})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x + 30, y + 10, 18 + (tap - 0.25) * 80, 0, TAU);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 3;
    roundRectPath(ctx, hx - 9, hy - 42, 18, 46, 9);
    ctx.fill();
    ctx.stroke();
    roundRectPath(ctx, hx - 14, hy - 8, 44, 40, 14);
    ctx.fill();
    ctx.stroke();
    ctx.font = monoFont(16, 800);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 5;
    ctx.strokeText('TAP TAP TAP!', x, y + 108);
    ctx.fillText('TAP TAP TAP!', x, y + 108);
    ctx.restore();
  }

  /** Envelope for the review visuals: fades in during the warning, out during the clear. */
  private reviewAlpha(review: Review): number {
    if (review.phase === 'warn') {
      return clamp(review.time / 0.25, 0, 1);
    }
    if (review.phase === 'clear') {
      return 1 - clamp(review.time / REVIEW_CLEAR_SECONDS, 0, 1);
    }
    return 1;
  }

  /** Tall green/red lane columns, blinking like a laser warning before the review line arrives. */
  private renderReviewLanes(ctx: CanvasRenderingContext2D): void {
    const review = this.review;
    if (!review) {
      return;
    }
    const alpha = this.reviewAlpha(review);
    const blink = review.phase === 'warn' && Math.floor(review.time * 8) % 2 === 1 ? 0.45 : 1;
    const top = this.reviewLineTop() - 14;
    const bottom = this.height;
    const leadLane = nearestLane(this.lead.x);
    ctx.save();
    review.lanes.forEach((colorKey, lane) => {
      const color = LANE_COLORS[colorKey];
      const x0 = laneCenter(lane) - S2.laneWidth / 2 + 3;
      const w = S2.laneWidth - 6;
      const chosen = review.chosenLane === lane;
      const focus = review.chosenLane === null ? lane === leadLane : chosen;
      const fade = review.chosenLane !== null && !chosen ? 0.4 : 1;
      const a = alpha * blink * fade;
      const fill = ctx.createLinearGradient(0, top, 0, bottom);
      fill.addColorStop(0, withAlpha(color, (focus ? 0.34 : 0.2) * a));
      fill.addColorStop(1, withAlpha(color, (focus ? 0.46 : 0.3) * a));
      ctx.fillStyle = fill;
      ctx.fillRect(x0, top, w, bottom - top);
      if (chosen && review.fx > 0) {
        ctx.fillStyle = `rgba(255, 255, 255, ${0.5 * review.fx})`;
        ctx.fillRect(x0, top, w, bottom - top);
      }
      ctx.shadowColor = color;
      ctx.shadowBlur = 16;
      ctx.strokeStyle = withAlpha(color, 0.95 * a);
      ctx.lineWidth = focus ? 5 : 3.5;
      ctx.beginPath();
      ctx.moveTo(x0, top);
      ctx.lineTo(x0, bottom);
      ctx.moveTo(x0 + w, top);
      ctx.lineTo(x0 + w, bottom);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.8 * a})`;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      const cx = laneCenter(lane);
      const green = colorKey === 'green';
      ctx.globalAlpha = alpha * fade;
      ctx.fillStyle = color;
      roundRectPath(ctx, cx - w / 2 + 6, top + 10, w - 12, 50, 12);
      ctx.fill();
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = monoFont(22, 800);
      ctx.fillText(green ? '✓' : '↺', cx, top + 25);
      ctx.font = monoFont(12, 800);
      ctx.fillText(green ? 'APPROVE' : 'REVERT', cx, top + 47, w - 18);
      ctx.globalAlpha = 1;
    });
    ctx.restore();
  }

  /** The review line, the pinned diff card and the instruction, drawn above the squadron. */
  private renderReviewOverlay(ctx: CanvasRenderingContext2D): void {
    const review = this.review;
    if (!review) {
      return;
    }
    const { width } = this.game.view;
    const alpha = this.reviewAlpha(review);
    ctx.save();
    if (review.phase === 'sweep') {
      const y = review.lineY;
      ctx.lineCap = 'butt';
      ctx.shadowBlur = 22;
      review.lanes.forEach((colorKey, lane) => {
        const color = LANE_COLORS[colorKey];
        const x0 = lane === 0 ? 0 : laneCenter(lane) - S2.laneWidth / 2;
        const x1 = lane === S2.lanes - 1 ? width : laneCenter(lane) + S2.laneWidth / 2;
        ctx.shadowColor = color;
        ctx.strokeStyle = color;
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.moveTo(x0, y);
        ctx.lineTo(x1, y);
        ctx.stroke();
      });
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
      ctx.fillStyle = COLORS.ink;
      for (const ex of [8, width - 8]) {
        ctx.beginPath();
        ctx.arc(ex, y, 9, 0, TAU);
        ctx.fill();
      }
    } else if (review.phase === 'warn') {
      const y = this.reviewLineTop();
      const on = Math.floor(review.time * 8) % 2 === 0;
      ctx.globalAlpha = alpha * (on ? 0.9 : 0.35);
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = 3;
      ctx.setLineDash([14, 10]);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = alpha * (on ? 1 : 0.6);
      ctx.font = monoFont(24, 800);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const text = '✓ ↺  CODE REVIEW';
      const w = ctx.measureText(text).width + 44;
      const cy = this.reviewLineTop() + 130;
      ctx.fillStyle = COLORS.ink;
      roundRectPath(ctx, width / 2 - w / 2, cy - 26, w, 52, 26);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(text, width / 2, cy + 1);
    }
    ctx.restore();

    const slide = review.phase === 'warn' ? 1 - easeOutCubic(clamp(review.time / 0.3, 0, 1)) : 0;
    const cardY = this.reviewCardY() - slide * 40;
    ctx.save();
    ctx.globalAlpha = alpha;
    this.renderDiffCard(ctx, review, width / 2, cardY);
    this.renderReviewInstruction(ctx, width / 2, cardY + 62);
    ctx.restore();
  }

  /** "SAFE CHANGE? FLY GREEN. RISKY? FLY RED." with the colour words in their lane colours. */
  private renderReviewInstruction(ctx: CanvasRenderingContext2D, cx: number, y: number): void {
    const parts: Array<[string, string]> = [
      ['SAFE CHANGE? FLY ', COLORS.ink],
      ['GREEN', '#047857'],
      ['. RISKY? FLY ', COLORS.ink],
      ['RED', COLORS.red],
      ['.', COLORS.ink],
    ];
    ctx.font = monoFont(16, 800);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const total = parts.reduce((sum, [text]) => sum + ctx.measureText(text).width, 0);
    let x = cx - total / 2;
    for (const [text, color] of parts) {
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 5;
      ctx.strokeText(text, x, y);
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
      x += ctx.measureText(text).width;
    }
  }

  private renderDiffCard(ctx: CanvasRenderingContext2D, review: Review, cx: number, cy: number): void {
    const cardW = 400;
    const cardH = 84;
    const glitch = review.risky ? Math.sin(this.t * 37) > 0.4 : false;
    const frame = review.risky ? (glitch ? COLORS.red : COLORS.magenta) : COLORS.emerald;
    ctx.save();
    ctx.translate(glitch ? rand(-4, 4) : 0, 0);
    ctx.fillStyle = withAlpha(COLORS.ink, 0.94);
    roundRectPath(ctx, cx - cardW / 2, cy - cardH / 2, cardW, cardH, 14);
    ctx.fill();
    ctx.strokeStyle = frame;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.font = monoFont(12, 800);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.fillText('AGENT CHANGE · REVIEW', cx - cardW / 2 + 62, cy - 22);
    ctx.fillStyle = frame;
    ctx.beginPath();
    ctx.arc(cx - cardW / 2 + 34, cy, 20, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = monoFont(22, 800);
    ctx.textAlign = 'center';
    ctx.fillText(review.risky ? '!' : '✓', cx - cardW / 2 + 34, cy + 1);
    ctx.font = monoFont(22, 800);
    ctx.textAlign = 'left';
    ctx.fillStyle = review.risky ? '#FDA4AF' : '#A7F3D0';
    const text = review.risky && glitch ? review.text.replace(/[aeiou]/g, '#') : review.text;
    ctx.fillText(text, cx - cardW / 2 + 62, cy + 10, cardW - 80);
    if (review.risky && glitch) {
      ctx.fillStyle = 'rgba(219, 39, 119, 0.5)';
      ctx.fillRect(cx - cardW / 2 + 10, cy + rand(-30, 20), cardW - 20, 6);
    }
    ctx.restore();
  }

  private renderPickup(ctx: CanvasRenderingContext2D, p: Pickup): void {
    const bob = Math.sin(p.phase * 4) * 4;
    ctx.save();
    ctx.translate(p.x, p.y + bob);
    if (p.kind === 'pod') {
      const agent = p.agent ?? AGENTS[0];
      ctx.strokeStyle = withAlpha(agent.color, 0.5 + 0.3 * Math.sin(p.phase * 6));
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 60, 0, TAU);
      ctx.stroke();
      // Just the agent's logo on a big badge, like the wingman it becomes.
      ctx.fillStyle = COLORS.ink;
      ctx.beginPath();
      ctx.arc(0, 0, 30, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = agent.color;
      ctx.lineWidth = 5;
      ctx.stroke();
      if (!drawAgentLogo(ctx, agent.id, 0, 0, 36)) {
        ctx.font = monoFont(26, 800);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = agent.color;
        ctx.fillText(agent.name.charAt(0), 0, 1);
      }
      // A small "+" bubble: this one joins your squadron.
      ctx.fillStyle = agent.color;
      ctx.beginPath();
      ctx.arc(24, -24, 12, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(18, -24);
      ctx.lineTo(30, -24);
      ctx.moveTo(24, -30);
      ctx.lineTo(24, -18);
      ctx.stroke();
    } else {
      ctx.rotate(Math.sin(p.phase * 2) * 0.3);
      const g = ctx.createLinearGradient(-16, -18, 16, 18);
      g.addColorStop(0, '#34D399');
      g.addColorStop(1, '#0891B2');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, -20);
      ctx.lineTo(16, 0);
      ctx.lineTo(0, 20);
      ctx.lineTo(-16, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.beginPath();
      ctx.moveTo(-4, -10);
      ctx.lineTo(4, -4);
      ctx.lineTo(-4, 2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  private renderVignette(ctx: CanvasRenderingContext2D, color: string): void {
    const { width } = this.game.view;
    const height = this.height;
    const g = ctx.createRadialGradient(
      width / 2,
      height / 2,
      height * 0.3,
      width / 2,
      height / 2,
      height * 0.75,
    );
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, color);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  }

  private renderHud(ctx: CanvasRenderingContext2D): void {
    const { width } = this.game.view;
    const session = this.session;
    const top = this.game.view.safeTop + 10;
    const barX = 18;
    const barW = width - 110;
    const grace = this.t < TL.graceUntil;
    const band = ctx.createLinearGradient(0, 0, 0, top + 120);
    band.addColorStop(0, 'rgba(232, 243, 255, 0.92)');
    band.addColorStop(0.7, 'rgba(232, 243, 255, 0.55)');
    band.addColorStop(1, 'rgba(232, 243, 255, 0)');
    ctx.fillStyle = band;
    ctx.fillRect(0, 0, width, top + 120);
    ctx.textBaseline = 'middle';
    ctx.font = monoFont(11, 800);
    ctx.textAlign = 'left';
    ctx.fillStyle = withAlpha(COLORS.ink, 0.75);
    ctx.fillText(grace ? 'PRODUCTION STABILITY · GRACE ⛨' : 'PRODUCTION STABILITY', barX, top + 6);
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(session.stability)}%`, barX + barW, top + 6);
    ctx.fillStyle = withAlpha(COLORS.ink, 0.12);
    roundRectPath(ctx, barX, top + 14, barW, 12, 6);
    ctx.fill();
    const level = session.stability / CONFIG.stage2.stability.start;
    const color = grace
      ? '#06B6D4'
      : level > 0.6
        ? COLORS.emerald
        : level > 0.3
          ? COLORS.amber
          : COLORS.red;
    ctx.fillStyle = this.damageFlash > 0.5 ? '#FFFFFF' : color;
    roundRectPath(ctx, barX, top + 14, Math.max(8, barW * level), 12, 6);
    ctx.fill();

    const scoreText = formatScore(session.score);
    drawDotText(ctx, scoreText, barX, top + 38, { pitch: 3.6, color: COLORS.ink });
    if (session.combo > 1) {
      const px = barX + measureDotText(scoreText, 3.6) + 12;
      ctx.fillStyle = COLORS.magenta;
      roundRectPath(ctx, px, top + 36, 46, 28, 14);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = monoFont(16, 800);
      ctx.textAlign = 'center';
      ctx.fillText(`x${session.combo}`, px + 23, top + 51);
    }
    const pace = session.rivalPace();
    if (pace !== null && session.challenge) {
      const diff = session.score - pace;
      ctx.font = monoFont(13, 800);
      ctx.textAlign = 'left';
      ctx.fillStyle = diff >= 0 ? '#047857' : COLORS.red;
      ctx.fillText(
        `PACE VS ${session.challenge.name} ${diff >= 0 ? '▲ +' : '▼ -'}${formatScore(Math.abs(diff))}`,
        barX,
        top + 80,
      );
    }
    ctx.textAlign = 'right';
    ctx.font = monoFont(14, 800);
    ctx.fillStyle = COLORS.ink;
    ctx.fillText(
      `T+${formatClock(session.elapsed)} / ${formatClock(TL.maxSeconds)}`,
      width - 18,
      top + 78,
    );
    ctx.font = monoFont(12, 800);
    ctx.fillStyle = withAlpha(COLORS.ink, 0.7);
    ctx.fillText(`AGENTS ${this.wingmen.length}/${AGENTS.length}`, width - 72, top + 118);
    drawPilotPortrait(
      ctx,
      width - 42,
      top + 118,
      22,
      this.airline.color,
      this.damageFlash > 0.15,
      this.t,
    );

    if (this.banner) {
      const life = this.banner.life;
      const alpha = Math.min(1, life * 2, (2.2 - life) * 4);
      const y = top + 140 - (1 - Math.min(1, (2.2 - life) * 4)) * 20;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = monoFont(20, 800);
      ctx.textAlign = 'center';
      const w = ctx.measureText(this.banner.text).width + 40;
      ctx.fillStyle = COLORS.ink;
      roundRectPath(ctx, width / 2 - w / 2, y - 22, w, 44, 22);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(this.banner.text, width / 2, y + 1);
      ctx.restore();
    }
  }

  private renderEndingOverlay(ctx: CanvasRenderingContext2D): void {
    if (!this.ending) {
      return;
    }
    const { width } = this.game.view;
    const p = easeOutCubic(invLerp(0, 0.35, this.ending.time));
    const cy = this.height * 0.4;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    if (this.ending.kind === 'emergency') {
      this.renderVignette(ctx, `rgba(239, 68, 68, ${0.55 * p})`);
      ctx.globalAlpha = p;
      ctx.fillStyle = COLORS.ink;
      ctx.fillRect(0, cy - 70, width, 140);
      ctx.fillStyle = COLORS.red;
      ctx.font = monoFont(36, 800);
      ctx.fillText('PRODUCTION DOWN', width / 2, cy - 22);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = monoFont(26, 800);
      ctx.fillText('EMERGENCY LANDING', width / 2, cy + 26);
    } else {
      ctx.globalAlpha = p;
      ctx.font = monoFont(84 * (0.7 + 0.3 * p), 800);
      ctx.lineWidth = 12;
      ctx.strokeStyle = '#FFFFFF';
      ctx.strokeText('SHIPPED!', width / 2, cy);
      ctx.fillStyle = COLORS.ink;
      ctx.fillText('SHIPPED!', width / 2, cy);
    }
    ctx.restore();
  }

  private renderDebug(ctx: CanvasRenderingContext2D): void {
    ctx.font = monoFont(12, 700);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fillRect(8, this.height - 46, 300, 38);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(
      `fps ${this.fps.toFixed(0)} t ${this.t.toFixed(1)} hz ${this.hazards.length} p ${this.game.particles.count}`,
      14,
      this.height - 34,
    );
    ctx.fillText(`stab ${this.session.stability} god ${this.session.godMode}`, 14, this.height - 18);
  }
}
