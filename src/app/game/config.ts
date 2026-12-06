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
    runwayStart: 30,
    takeoffAt: 32,
    stage2Start: 35.5,
    graceUntil: 41,
    sprintStart: 88,
    maxSeconds: 100,
  },
  input: {
    tapMaxMs: 200,
    tapMaxMovePx: 12,
    swipeMinPx: 24,
  },
  stage1: {
    spawnZ: 56,
    /** 0–introSeconds: the "READY. / RUN" boot screen. */
    introSeconds: 2,
    /** "THE OLD WAY" title with the controls line stays up until here. */
    titleUntil: 5.6,
    /**
     * The tutorial: one step per action (smash, swipe, jump). Each step shows its instruction over
     * empty lanes for cardSeconds, then sends two practice obstacles slowly, one after the other.
     */
    tutorial: {
      start: 5.6,
      stepSeconds: 5.6,
      cardSeconds: 2.1,
      firstAt: 2.0,
      secondAt: 3.5,
      spawnZ: 26,
      speed: 15,
    },
    /** After the tutorial everything comes together, speeding up from speedStart to speedEnd. */
    speedStart: 17,
    speedEnd: 24,
    spawnStopAt: 29,
    /** Seconds between obstacle waves in the mixed part, early → late. */
    gapStart: 1.15,
    gapEnd: 0.9,
    /** Seconds into the mixed part before a wave can have two obstacles (one lane stays free). */
    pairAfter: 2,
    pairChance: 0.3,
    kodeeAt: 24.6,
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
    peakTrafficAt: 61.5,
    /** Kodee cheers the squadron on ("GET SOME AIR!") around the middle of the flight. */
    kodeeAt: 62.5,
    kodeeSeconds: 3.4,
    /**
     * Code reviews take over the screen on their own (like the lasers in Jetpack Joyride):
     * everything else clears, lanes light up green (approve) or red (revert), and the review line
     * sweeps down slowly enough to read the change.
     */
    reviews: { at: [45, 56.5, 68, 79], warnSeconds: 1.0, travelSeconds: 4.4, riskyChance: 0.4 },
    epics: { firstAt: 49.5, every: 6, speed: 115, focusBase: 2.4, focusPerWingman: 0.25, focusMin: 1.4 },
    cores: { from: 50, every: 4.2 },
    /** One pod per pickable agent (Claude, Codex, Copilot); a missed one is retried. */
    pods: { at: [37.5, 40.5, 50.5], retryEvery: 8 },
    release: { spawnAt: 89, arriveAt: 98.5 },
    combo: [1, 2, 4, 8],
  },
} as const;

export type HazardKind = keyof typeof CONFIG.stage2.hazardHp;
