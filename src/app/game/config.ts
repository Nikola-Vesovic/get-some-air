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
    runwayStart: 38.9,
    takeoffAt: 41.8,
    stage2Start: 45.3,
    graceUntil: 50.8,
    sprintStart: 111,
    maxSeconds: 125,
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
    /** The "THE OLD WAY" title stays up until here; the lessons explain the controls. */
    titleUntil: 3.6,
    /**
     * The tutorial: one step per action (smash, swipe, jump). Each step shows its instruction over
     * empty lanes for cardSeconds, then sends two practice obstacles slowly, one after the other.
     */
    tutorial: {
      start: 3.6,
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
    spawnStopAt: 36.4,
    /** Seconds between obstacle waves in the mixed part, early → late. */
    gapStart: 1.15,
    gapEnd: 0.9,
    /** Seconds into the mixed part before a wave can have two obstacles (one lane stays free). */
    pairAfter: 2,
    pairChance: 0.3,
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
    peakTrafficAt: 80,
    /** Kodee cheers the squadron on ("GET SOME AIR!") around the middle of the flight. */
    kodeeAt: 81,
    kodeeSeconds: 3.4,
    /**
     * Code reviews take over the screen on their own (like the lasers in Jetpack Joyride):
     * everything else clears, lanes light up green (approve) or red (revert), and the review line
     * sweeps down slowly enough to read the change.
     */
    reviews: { at: [54.8, 66.5, 78, 90, 101.5], warnSeconds: 1.0, travelSeconds: 2.9, riskyChance: 0.4 },
    /** Epics crack a little with every tap and break on the last one. */
    epics: { firstAt: 59.3, every: 6, speed: 115, taps: 3 },
    cores: { from: 60, every: 4.2 },
    /** One pod per pickable agent (Claude, Codex, Copilot); a missed one is retried. */
    pods: { at: [47.3, 50.3, 60.3], retryEvery: 8 },
    release: { spawnAt: 112, arriveAt: 123.5, taps: 6 },
    combo: [1, 2, 4, 8],
  },
} as const;

export type HazardKind = keyof typeof CONFIG.stage2.hazardHp;
