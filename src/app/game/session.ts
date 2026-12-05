import { AirlineId } from '../../../shared/airlines';
import { FlightResult, FlightStatus } from '../../../shared/protocol';
import { CONFIG } from './config';

export interface Pilot {
  nickname: string;
  airline: AirlineId;
}

export interface Challenge {
  name: string;
  score: number;
}

export interface ArchetypeStats {
  status: FlightStatus;
  delegations: number;
  reviewsCorrect: number;
  reviewsTotal: number;
  hitsTaken: number;
  stumbles: number;
  agentPeak: number;
  momentumPeak: number;
}

export interface RunSummary extends FlightResult, ArchetypeStats {
  cratesSmashed: number;
  releaseShipped: boolean;
  challenge: Challenge | null;
}

/** Picks the callsign archetype that best describes how the run was played. */
export function pickArchetype(stats: ArchetypeStats): string {
  const accuracy = stats.reviewsTotal > 0 ? stats.reviewsCorrect / stats.reviewsTotal : 0;
  const candidates: Array<[string, number]> = [];
  if (stats.delegations >= 4) {
    candidates.push(['Squadron Leader', 8 + stats.delegations]);
  }
  if (stats.reviewsTotal >= 4 && accuracy === 1) {
    candidates.push(['Eagle-Eyed Reviewer', 11]);
  }
  if (stats.status === 'shipped' && stats.hitsTaken === 0 && stats.stumbles <= 1) {
    candidates.push(['Zero-Collision Architect', 12]);
  }
  if (stats.momentumPeak >= 3) {
    candidates.push(['Speed Demon', 7]);
  }
  if (stats.status === 'shipped' && stats.agentPeak >= 3) {
    candidates.push(['Wing Commander', 6]);
  }
  if (candidates.length === 0) {
    return stats.status === 'shipped' ? 'Wing Commander' : 'Test Pilot';
  }
  candidates.sort((a, b) => b[1] - a[1]);
  return candidates[0][0];
}

export class RunSession {
  readonly runId = createRunId();
  elapsed = 0;
  score = 0;
  godMode = false;

  momentum: number = CONFIG.stage1.momentum.start;
  momentumPeak: number = CONFIG.stage1.momentum.start;
  cratesSmashed = 0;
  stumbles = 0;
  launchBonus = 0;

  stability: number = CONFIG.stage2.stability.start;
  comboIndex = 0;
  hitsTaken = 0;
  kills = 0;
  reviewsCorrect = 0;
  reviewsTotal = 0;
  delegations = 0;
  featuresShipped = 0;
  agentPeak = 1;
  releaseShipped = false;
  status: FlightStatus | 'flying' = 'flying';

  constructor(
    readonly pilot: Pilot,
    readonly challenge: Challenge | null,
  ) {}

  get combo(): number {
    return CONFIG.stage2.combo[this.comboIndex];
  }

  /** Adds points (multiplied by the combo by default) and returns what was awarded. */
  addPoints(base: number, multiplier: number = this.combo): number {
    const points = Math.round(base * multiplier);
    this.score += points;
    return points;
  }

  raiseCombo(): void {
    this.comboIndex = Math.min(this.comboIndex + 1, CONFIG.stage2.combo.length - 1);
  }

  /** x8 → x4 → x2 → x1. */
  halveCombo(): void {
    this.comboIndex = Math.max(0, this.comboIndex - 1);
  }

  resetCombo(): void {
    this.comboIndex = 0;
  }

  addMomentum(delta: number): void {
    const { start, max } = CONFIG.stage1.momentum;
    this.momentum = Math.min(max, Math.max(start, this.momentum + delta));
    this.momentumPeak = Math.max(this.momentumPeak, this.momentum);
  }

  /** Lowers Production Stability; returns true when production is down. */
  damage(amount: number): boolean {
    this.hitsTaken++;
    if (this.godMode) {
      return false;
    }
    this.stability = Math.max(0, this.stability - amount);
    return this.stability <= 0;
  }

  repair(amount: number): void {
    this.stability = Math.min(CONFIG.stage2.stability.start, this.stability + amount);
  }

  get reviewAccuracy(): number | null {
    return this.reviewsTotal > 0
      ? Math.round((this.reviewsCorrect / this.reviewsTotal) * 100)
      : null;
  }

  /** Rival score scaled to the current flight time, for the live pace marker. */
  rivalPace(): number | null {
    if (!this.challenge) {
      return null;
    }
    return Math.round(
      this.challenge.score * Math.min(1, this.elapsed / CONFIG.timeline.maxSeconds),
    );
  }

  summary(): RunSummary {
    const status: FlightStatus = this.status === 'emergency' ? 'emergency' : 'shipped';
    const stats: ArchetypeStats = {
      status,
      delegations: this.delegations,
      reviewsCorrect: this.reviewsCorrect,
      reviewsTotal: this.reviewsTotal,
      hitsTaken: this.hitsTaken,
      stumbles: this.stumbles,
      agentPeak: this.agentPeak,
      momentumPeak: Math.round(this.momentumPeak * 10) / 10,
    };
    return {
      ...stats,
      runId: this.runId,
      nickname: this.pilot.nickname,
      airline: this.pilot.airline,
      score: Math.round(this.score),
      flightSeconds: Math.round(Math.min(this.elapsed, CONFIG.timeline.maxSeconds) * 10) / 10,
      reviewAccuracy: this.reviewAccuracy,
      featuresShipped: this.featuresShipped,
      archetype: pickArchetype(stats),
      cratesSmashed: this.cratesSmashed,
      releaseShipped: this.releaseShipped,
      challenge: this.challenge,
    };
  }
}

function createRunId(): string {
  // crypto.randomUUID only exists in secure contexts; phones on plain-HTTP LAN URLs need a fallback.
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const random = Array.from({ length: 3 }, () => Math.random().toString(36).slice(2, 10)).join('');
  return `run-${Date.now().toString(36)}-${random}`;
}
