import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { LEADERBOARD_TOP_SIZE, parseFlightResult } from '../shared/protocol';
import type { FlightResult } from '../shared/protocol';
import { Leaderboard } from './leaderboard';

// Scratch files live next to this test (and are removed afterwards) rather than in the OS temp dir.
const SCRATCH_ROOT = fileURLToPath(new URL('./.tmp-leaderboard-tests/', import.meta.url));
const silent = { warn: () => {}, error: () => {} };

let sequence = 0;
function flight(overrides: Partial<FlightResult> = {}): FlightResult {
  sequence++;
  return {
    nickname: 'MAVERICK',
    airline: 'intellij',
    runId: `run-${String(sequence).padStart(8, '0')}`,
    score: 1000,
    flightSeconds: 90,
    status: 'shipped',
    delegations: 4,
    reviewAccuracy: 80,
    featuresShipped: 6,
    agentPeak: 3,
    archetype: 'Squadron Leader',
    ...overrides,
  };
}

function scratchFile(): string {
  fs.mkdirSync(SCRATCH_ROOT, { recursive: true });
  return path.join(fs.mkdtempSync(path.join(SCRATCH_ROOT, 'run-')), 'nested', 'leaderboard.json');
}

afterEach(() => {
  vi.useRealTimers();
});

afterAll(() => {
  fs.rmSync(SCRATCH_ROOT, { recursive: true, force: true });
});

describe('Leaderboard', () => {
  it('ranks pilots by their best run', () => {
    const board = new Leaderboard();
    expect(board.add(flight({ nickname: 'GOOSE', score: 5000 }), 1)).toMatchObject({
      rank: 1,
      pilots: 1,
    });
    expect(board.add(flight({ nickname: 'ICEMAN', score: 7000 }), 2)).toMatchObject({
      rank: 1,
      pilots: 2,
    });
    // GOOSE's own (better) best doesn't count against the new run.
    expect(board.add(flight({ nickname: 'GOOSE', score: 3000 }), 3)).toMatchObject({
      rank: 2,
      pilots: 2,
    });
    // Equal scores aren't strictly higher, so VIPER shares rank 2 with GOOSE.
    expect(board.add(flight({ nickname: 'VIPER', score: 5000 }), 4)).toMatchObject({
      rank: 2,
      pilots: 3,
    });

    const snapshot = board.snapshot();
    expect(snapshot.top.map((entry) => [entry.nickname, entry.score])).toEqual([
      ['ICEMAN', 7000],
      ['GOOSE', 5000],
      ['VIPER', 5000],
    ]);
    expect(snapshot.pilots).toBe(3);
    expect(snapshot.flights).toBe(4);
  });

  it(`keeps only the top ${LEADERBOARD_TOP_SIZE} pilots in the snapshot`, () => {
    const board = new Leaderboard();
    for (let i = 0; i < LEADERBOARD_TOP_SIZE + 3; i++) {
      board.add(flight({ nickname: `PILOT ${i}`, score: i * 100 }), i);
    }
    const { top, pilots } = board.snapshot();
    expect(top).toHaveLength(LEADERBOARD_TOP_SIZE);
    expect(top[0].nickname).toBe(`PILOT ${LEADERBOARD_TOP_SIZE + 2}`);
    expect(pilots).toBe(LEADERBOARD_TOP_SIZE + 3);
  });

  it('stores a re-submitted runId only once', () => {
    const board = new Leaderboard();
    const run = flight({ nickname: 'GOOSE', score: 4200 });
    const first = board.add(run, 10);
    board.add(flight({ nickname: 'ICEMAN', score: 9000 }), 20);

    const repeat = board.add({ ...run, score: 999_999 }, 30);
    expect(repeat.entry).toEqual(first.entry);
    expect(repeat.entry.at).toBe(10);
    expect(repeat.rank).toBe(2);
    expect(board.snapshot().flights).toBe(2);
  });

  it('reports every airline, best score first', () => {
    const board = new Leaderboard();
    board.add(flight({ nickname: 'A', airline: 'pycharm', score: 300 }), 1);
    board.add(flight({ nickname: 'B', airline: 'pycharm', score: 900 }), 2);
    board.add(flight({ nickname: 'C', airline: 'rider', score: 500 }), 3);

    const { airlines } = board.snapshot();
    expect(airlines).toHaveLength(6);
    expect(airlines[0]).toEqual({ airline: 'pycharm', bestScore: 900, bestPilot: 'B', flights: 2 });
    expect(airlines[1]).toEqual({ airline: 'rider', bestScore: 500, bestPilot: 'C', flights: 1 });
    expect(airlines.slice(2).map((standing) => standing.airline)).toEqual([
      'intellij',
      'webstorm',
      'goland',
      'clion',
    ]);
    expect(airlines[5]).toEqual({ airline: 'clion', bestScore: 0, bestPilot: '', flights: 0 });
  });

  it('drops the lowest scores beyond the storage cap', () => {
    const board = new Leaderboard({ maxRuns: 3 });
    board.add(flight({ nickname: 'A', score: 400 }), 1);
    board.add(flight({ nickname: 'B', score: 100 }), 2);
    board.add(flight({ nickname: 'C', score: 300 }), 3);
    board.add(flight({ nickname: 'D', score: 200 }), 4);

    const snapshot = board.snapshot();
    expect(snapshot.flights).toBe(3);
    expect(snapshot.top.map((entry) => entry.nickname)).toEqual(['A', 'C', 'D']);
  });

  it('persists debounced, atomic saves and reloads them', () => {
    vi.useFakeTimers();
    const file = scratchFile();
    const board = new Leaderboard({ filePath: file, logger: silent });
    const goose = flight({ nickname: 'GOOSE', score: 4200 });
    board.add(goose, 1000);
    board.add(flight({ nickname: 'ICEMAN', airline: 'pycharm', score: 9000 }), 2000);
    expect(fs.existsSync(file)).toBe(false);

    vi.advanceTimersByTime(600);
    expect(fs.existsSync(file)).toBe(true);
    expect(fs.existsSync(`${file}.tmp`)).toBe(false);

    board.add(flight({ nickname: 'VIPER', score: 100 }), 3000);
    board.flush();
    const reloaded = new Leaderboard({ filePath: file, logger: silent });
    expect(reloaded.snapshot()).toEqual(board.snapshot());
    expect(reloaded.add({ ...goose, score: 1 }).entry.score).toBe(4200);
  });

  it('starts empty from a corrupt file and skips invalid stored entries', () => {
    const file = scratchFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{ not json');
    const warnings: string[] = [];
    const logger = { warn: (message: string) => warnings.push(message), error: () => {} };
    expect(new Leaderboard({ filePath: file, logger }).snapshot().flights).toBe(0);
    expect(warnings.some((message) => message.includes('corrupt'))).toBe(true);

    const valid = { ...flight({ nickname: 'GOOSE' }), at: 5 };
    const invalid = [
      { ...valid, runId: 'other-run-1', score: -1 },
      { ...valid, at: 'yesterday' },
    ];
    fs.writeFileSync(file, JSON.stringify({ version: 1, entries: [valid, ...invalid] }));
    const board = new Leaderboard({ filePath: file, logger });
    expect(board.snapshot().top).toEqual([valid]);
  });
});

describe('parseFlightResult', () => {
  it('rejects implausible submissions', () => {
    const valid = flight();
    expect(parseFlightResult(valid)).toEqual(valid);
    expect(parseFlightResult({ ...valid, score: -50 })).toBeNull();
    expect(parseFlightResult({ ...valid, score: 12.5 })).toBeNull();
    expect(parseFlightResult({ ...valid, flightSeconds: 3600 })).toBeNull();
    expect(parseFlightResult({ ...valid, airline: 'notepad' })).toBeNull();
  });
});
