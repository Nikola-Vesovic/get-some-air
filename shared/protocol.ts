import { AirlineId, isAirlineId } from './airlines';

export const WS_PATH = '/ws';
export const MAX_NICKNAME_LENGTH = 16;
export const MAX_FLIGHT_SECONDS = 125;
export const MAX_PLAUSIBLE_SCORE = 2_000_000;
export const LEADERBOARD_TOP_SIZE = 10;

export type FlightStatus = 'shipped' | 'emergency';

export interface PilotRef {
  nickname: string;
  airline: AirlineId;
}

/** Final result of one run, as submitted by the game client. */
export interface FlightResult extends PilotRef {
  /** Client-generated id, so retried submissions are stored only once. */
  runId: string;
  score: number;
  flightSeconds: number;
  status: FlightStatus;
  delegations: number;
  /** 0–100, or null when the run ended before any review gate. */
  reviewAccuracy: number | null;
  featuresShipped: number;
  agentPeak: number;
  archetype: string;
}

export interface LeaderboardEntry extends FlightResult {
  at: number;
}

export interface AirlineStanding {
  airline: AirlineId;
  bestScore: number;
  bestPilot: string;
  flights: number;
}

export interface LeaderboardSnapshot {
  /** Best run per pilot, highest score first. */
  top: LeaderboardEntry[];
  /** Every airline, best score first; airlines with no flights have bestScore 0. */
  airlines: AirlineStanding[];
  pilots: number;
  flights: number;
}

export interface SubmitScoreResponse {
  /** 1-based rank among all pilots (each pilot counted by their best run). */
  rank: number;
  pilots: number;
  entry: LeaderboardEntry;
}

export interface ServerInfo {
  publicUrl: string | null;
  lanUrls: string[];
  port: number;
}

export type ClientMessage =
  | { type: 'hello'; role: 'player' | 'tv' }
  | { type: 'player_joined'; pilot: PilotRef }
  | { type: 'player_takeoff'; pilot: PilotRef };

export type ServerMessage =
  | { type: 'player_joined'; pilot: PilotRef; at: number }
  | { type: 'player_takeoff'; pilot: PilotRef; at: number }
  | { type: 'player_finished'; entry: LeaderboardEntry; rank: number; pilots: number }
  | { type: 'leaderboard_update'; leaderboard: LeaderboardSnapshot };

export function sanitizeNickname(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const cleaned = value
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N} _.\-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
    .slice(0, MAX_NICKNAME_LENGTH)
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}

export function parsePilotRef(value: unknown): PilotRef | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const nickname = sanitizeNickname(record['nickname']);
  const airline = record['airline'];
  if (!nickname || !isAirlineId(airline)) {
    return null;
  }
  return { nickname, airline };
}

function isIntInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

/** Validates an untrusted score submission. Returns null if anything is missing or implausible. */
export function parseFlightResult(value: unknown): FlightResult | null {
  const pilot = parsePilotRef(value);
  if (!pilot) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const runId = record['runId'];
  const status = record['status'];
  const reviewAccuracy = record['reviewAccuracy'];
  const flightSeconds = record['flightSeconds'];
  const archetype = record['archetype'];
  const score = record['score'];
  const delegations = record['delegations'];
  const featuresShipped = record['featuresShipped'];
  const agentPeak = record['agentPeak'];
  if (typeof runId !== 'string' || !/^[a-zA-Z0-9-]{8,64}$/.test(runId)) {
    return null;
  }
  if (status !== 'shipped' && status !== 'emergency') {
    return null;
  }
  if (
    typeof flightSeconds !== 'number' ||
    !Number.isFinite(flightSeconds) ||
    flightSeconds < 0 ||
    flightSeconds > MAX_FLIGHT_SECONDS + 5
  ) {
    return null;
  }
  if (
    !isIntInRange(score, 0, MAX_PLAUSIBLE_SCORE) ||
    !isIntInRange(delegations, 0, 100) ||
    !isIntInRange(featuresShipped, 0, 500) ||
    !isIntInRange(agentPeak, 0, 4)
  ) {
    return null;
  }
  if (reviewAccuracy !== null && !isIntInRange(reviewAccuracy, 0, 100)) {
    return null;
  }
  return {
    ...pilot,
    runId,
    score,
    flightSeconds: Math.round(flightSeconds * 10) / 10,
    status,
    delegations,
    reviewAccuracy,
    featuresShipped,
    agentPeak,
    archetype:
      typeof archetype === 'string' ? archetype.replace(/[^\p{L}\p{N} \-]/gu, '').slice(0, 32) : '',
  };
}
