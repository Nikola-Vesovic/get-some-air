/**
 * Every gameplay tuning value lives here, so the feel of the game can be adjusted
 * without touching the scene code. Times are in seconds from the start of the run.
 */
export const CONFIG = {
  world: {
    /** Logical play-area width; the height adapts to the phone's aspect ratio. */
    width: 540,
    minHeight: 960,
    maxHeight: 1300,
  },
  timeline: {
    runwayStart: 24.5,
    takeoffAt: 26.5,
    stage2Start: 30,
    graceUntil: 38,
    sprintStart: 86,
    maxSeconds: 100,
  },
  input: {
    tapMaxMs: 200,
    tapMaxMovePx: 12,
    swipeMinPx: 24,
  },
  stage1: {
    speedStart: 17,
    speedEnd: 23,
    spawnZ: 56,
    /** 0–introSeconds: the "READY. / RUN" boot screen. */
    introSeconds: 2,
    firstObstacleAt: 2.4,
    spawnStopAt: 21.7,
    /** Seconds between obstacle waves, early → late. */
    gapStart: 1.25,
    gapEnd: 0.95,
    /** From pairFrom seconds, a wave sometimes has two obstacles (one lane always stays free). */
    pairFrom: 9,
    pairChance: 0.28,
    /** Obstacles unlock one by one so every new kind gets introduced. */
    unlockAt: {
      bug: 2.4,
      legacy: 4.4,
      merge: 6.8,
      boilerplate: 9,
      null: 10.8,
      tests: 13.4,
      meeting: 15.6,
      spaghetti: 17.6,
    },
    kodeeAt: 11.5,
    kodeeSeconds: 3.4,
    bashRange: 15,
    jumpDuration: 0.62,
    jumpHeight: 120,
    stumbleInvulnerable: 0.7,
    momentum: { start: 1, max: 4, perSmash: 0.25, perPass: 0.08, perStumble: -1 },
    points: { smash: 100, pass: 40 },
    launchBonusPerMomentum: 1000,
  },
  stage2: {
    lanes: 5,
    laneWidth: 96,
    scrollSpeed: { start: 230, end: 330 },
    sprintSpeedMultiplier: 1.45,
    leadFireInterval: 0.26,
    wingmanFireInterval: 0.15,
    boltSpeed: 1350,
    steerSensitivity: 1.25,
    keySteerSpeed: 640,
    waveInterval: { start: 1.6, end: 0.95 },
    stability: {
      start: 100,
      hazardHit: 20,
      approveRisky: 25,
      missedEpic: 15,
      cleanMerge: 10,
      featureCore: 5,
    },
    points: {
      bug: 50,
      lint: 30,
      refactor: 120,
      cleanMerge: 1000,
      sharpReviewer: 1200,
      delegated: 1500,
      release: 5000,
      featureCore: 500,
      agentPod: 250,
    },
    hazardHp: { bug: 3, lint: 2, refactor: 7 },
    /** From here on waves get bigger swarms and refactor clusters become common. */
    peakTrafficAt: 62,
    /** Kodee cheers the squadron on ("GET SOME AIR!") around the middle of the flight. */
    kodeeAt: 64.5,
    kodeeSeconds: 3.4,
    gates: { firstAt: 38.5, everyMin: 7.5, everyMax: 9, speed: 255, riskyChance: 0.4 },
    epics: { firstAt: 48, every: 7, speed: 115, focusBase: 2.4, focusPerWingman: 0.25, focusMin: 1.4 },
    cores: { from: 52, every: 4.2 },
    /** One pod per pickable agent (Claude, Codex, Copilot); a missed one is retried. */
    pods: { at: [33.5, 39.5, 45.5], retryEvery: 8 },
    release: { spawnAt: 87, arriveAt: 98.5 },
    combo: [1, 2, 4, 8],
  },
} as const;

export type HazardKind = keyof typeof CONFIG.stage2.hazardHp;
