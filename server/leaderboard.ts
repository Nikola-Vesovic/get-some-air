import * as fs from 'node:fs';
import * as path from 'node:path';
import { AIRLINES } from '../shared/airlines';
import type { AirlineId } from '../shared/airlines';
import { LEADERBOARD_TOP_SIZE, parseFlightResult } from '../shared/protocol';
import type {
  AirlineStanding,
  FlightResult,
  LeaderboardEntry,
  LeaderboardSnapshot,
  SubmitScoreResponse,
} from '../shared/protocol';

export const MAX_STORED_RUNS = 5000;
const DEFAULT_SAVE_DELAY_MS = 500;
const SAVE_RETRY_MS = 5000;
const FILE_VERSION = 1;

export interface LeaderboardLogger {
  warn(message: string): void;
  error(message: string, error?: unknown): void;
}

export interface LeaderboardOptions {
  /** JSON file to load from and persist to. Without it the leaderboard lives in memory only. */
  filePath?: string;
  saveDelayMs?: number;
  maxRuns?: number;
  logger?: LeaderboardLogger;
}

interface StoredLeaderboard {
  version: number;
  entries: LeaderboardEntry[];
}

/** Higher score first; on equal scores the earlier run ranks higher. */
function compareEntries(a: LeaderboardEntry, b: LeaderboardEntry): number {
  return b.score - a.score || a.at - b.at;
}

function parseStoredEntry(value: unknown): LeaderboardEntry | null {
  const result = parseFlightResult(value);
  const at = (value as Record<string, unknown> | null)?.['at'];
  if (!result || typeof at !== 'number' || !Number.isFinite(at)) {
    return null;
  }
  return { ...result, at };
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class Leaderboard {
  private readonly runs = new Map<string, LeaderboardEntry>();
  private readonly bestByPilot = new Map<string, LeaderboardEntry>();
  private readonly filePath: string | null;
  private readonly saveDelayMs: number;
  private readonly maxRuns: number;
  private readonly logger: LeaderboardLogger;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;

  constructor(options: LeaderboardOptions = {}) {
    this.filePath = options.filePath ? path.resolve(options.filePath) : null;
    this.saveDelayMs = options.saveDelayMs ?? DEFAULT_SAVE_DELAY_MS;
    this.maxRuns = Math.max(1, options.maxRuns ?? MAX_STORED_RUNS);
    this.logger = options.logger ?? console;
    if (this.filePath) {
      this.load(this.filePath);
    }
  }

  /** Total stored runs. */
  get flights(): number {
    return this.runs.size;
  }

  /** Distinct pilots (by nickname). */
  get pilots(): number {
    return this.bestByPilot.size;
  }

  has(runId: string): boolean {
    return this.runs.has(runId);
  }

  /** Stores a validated run. Re-submitting a known runId returns the stored entry unchanged. */
  add(result: FlightResult, now = Date.now()): SubmitScoreResponse {
    const existing = this.runs.get(result.runId);
    if (existing) {
      return this.responseFor(existing);
    }
    const entry: LeaderboardEntry = { ...result, at: now };
    this.insert(entry);
    this.enforceCap();
    this.markDirty();
    return this.responseFor(entry);
  }

  snapshot(): LeaderboardSnapshot {
    const top = [...this.bestByPilot.values()]
      .sort(compareEntries)
      .slice(0, LEADERBOARD_TOP_SIZE)
      .map((entry) => ({ ...entry }));

    const perAirline = new Map<AirlineId, { best: LeaderboardEntry | null; flights: number }>(
      AIRLINES.map((airline) => [airline.id, { best: null, flights: 0 }]),
    );
    for (const entry of this.runs.values()) {
      const standing = perAirline.get(entry.airline);
      if (!standing) {
        continue;
      }
      standing.flights++;
      if (!standing.best || compareEntries(entry, standing.best) < 0) {
        standing.best = entry;
      }
    }
    const airlines: AirlineStanding[] = AIRLINES.map((airline) => {
      const standing = perAirline.get(airline.id);
      const best = standing?.best ?? null;
      return {
        airline: airline.id,
        bestScore: best?.score ?? 0,
        bestPilot: best?.nickname ?? '',
        flights: standing?.flights ?? 0,
        bestAt: best?.at ?? Number.MAX_SAFE_INTEGER,
      };
    })
      // Stable sort: airlines without flights keep the AIRLINES order.
      .sort((a, b) => b.bestScore - a.bestScore || a.bestAt - b.bestAt)
      .map(({ bestAt: _bestAt, ...standing }) => standing);

    return { top, airlines, pilots: this.bestByPilot.size, flights: this.runs.size };
  }

  /** Writes pending changes immediately (call on shutdown). */
  flush(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.save();
  }

  private save(): boolean {
    if (!this.dirty || !this.filePath) {
      return true;
    }
    const payload: StoredLeaderboard = { version: FILE_VERSION, entries: [...this.runs.values()] };
    const tmpPath = `${this.filePath}.tmp`;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(tmpPath, JSON.stringify(payload));
      fs.renameSync(tmpPath, this.filePath);
      this.dirty = false;
      return true;
    } catch (error) {
      this.logger.error(`[leaderboard] Could not save ${this.filePath}:`, error);
      return false;
    }
  }

  private markDirty(): void {
    this.dirty = true;
    this.scheduleSave(this.saveDelayMs);
  }

  private scheduleSave(delayMs: number): void {
    if (!this.filePath || this.saveTimer) {
      return;
    }
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      if (!this.save()) {
        this.scheduleSave(Math.max(delayMs, SAVE_RETRY_MS));
      }
    }, delayMs);
    this.saveTimer.unref?.();
  }

  private insert(entry: LeaderboardEntry): void {
    this.runs.set(entry.runId, entry);
    const best = this.bestByPilot.get(entry.nickname);
    if (!best || compareEntries(entry, best) < 0) {
      this.bestByPilot.set(entry.nickname, entry);
    }
  }

  /** Keeps at most `maxRuns` runs by dropping the lowest-ranked ones. */
  private enforceCap(): void {
    if (this.runs.size <= this.maxRuns) {
      return;
    }
    const ranked = [...this.runs.values()].sort(compareEntries);
    for (const entry of ranked.slice(this.maxRuns)) {
      this.runs.delete(entry.runId);
    }
    this.bestByPilot.clear();
    for (const entry of ranked.slice(0, this.maxRuns)) {
      if (!this.bestByPilot.has(entry.nickname)) {
        this.bestByPilot.set(entry.nickname, entry);
      }
    }
  }

  private responseFor(entry: LeaderboardEntry): SubmitScoreResponse {
    let higher = 0;
    for (const [nickname, best] of this.bestByPilot) {
      if (nickname !== entry.nickname && best.score > entry.score) {
        higher++;
      }
    }
    const pilots = this.bestByPilot.size + (this.bestByPilot.has(entry.nickname) ? 0 : 1);
    return { rank: higher + 1, pilots, entry: { ...entry } };
  }

  private load(filePath: string): void {
    let raw: string;
    try {
      raw = fs.readFileSync(filePath, 'utf8');
    } catch (error) {
      const missing = (error as NodeJS.ErrnoException | null)?.code === 'ENOENT';
      this.logger.warn(
        missing
          ? `[leaderboard] No saved leaderboard at ${filePath} yet — starting empty.`
          : `[leaderboard] Could not read ${filePath} (${describeError(error)}) — starting empty.`,
      );
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      this.logger.warn(`[leaderboard] ${filePath} is corrupt (${describeError(error)}).`);
      this.quarantine(filePath);
      return;
    }
    const list = Array.isArray(parsed)
      ? parsed
      : (parsed as Partial<StoredLeaderboard> | null)?.entries;
    if (!Array.isArray(list)) {
      this.logger.warn(`[leaderboard] ${filePath} has an unexpected format.`);
      this.quarantine(filePath);
      return;
    }

    let skipped = 0;
    for (const item of list) {
      const entry = parseStoredEntry(item);
      if (!entry || this.runs.has(entry.runId)) {
        skipped++;
        continue;
      }
      this.insert(entry);
    }
    if (skipped > 0) {
      this.logger.warn(
        `[leaderboard] Skipped ${skipped} invalid or duplicate entries in ${filePath}.`,
      );
    }
    if (this.runs.size > this.maxRuns) {
      this.enforceCap();
      this.markDirty();
    }
  }

  /** Keeps a copy of an unreadable data file so the next save doesn't destroy it. */
  private quarantine(filePath: string): void {
    const backup = `${filePath}.corrupt-${Date.now()}`;
    try {
      fs.copyFileSync(filePath, backup);
      this.logger.warn(`[leaderboard] Starting empty; the old file was copied to ${backup}.`);
    } catch (error) {
      this.logger.warn(`[leaderboard] Starting empty (backup failed: ${describeError(error)}).`);
    }
  }
}
