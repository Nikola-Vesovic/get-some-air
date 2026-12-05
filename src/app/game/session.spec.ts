import { CONFIG } from './config';
import { ArchetypeStats, RunSession, pickArchetype } from './session';

const baseStats: ArchetypeStats = {
  status: 'emergency',
  delegations: 0,
  reviewsCorrect: 0,
  reviewsTotal: 0,
  hitsTaken: 3,
  stumbles: 2,
  agentPeak: 1,
  momentumPeak: 1,
};

describe('pickArchetype', () => {
  it('falls back to Test Pilot for an unremarkable crash and Wing Commander for a ship', () => {
    expect(pickArchetype(baseStats)).toBe('Test Pilot');
    expect(pickArchetype({ ...baseStats, status: 'shipped' })).toBe('Wing Commander');
  });

  it('prefers a flawless ship over perfect reviews', () => {
    const stats: ArchetypeStats = {
      ...baseStats,
      status: 'shipped',
      hitsTaken: 0,
      stumbles: 1,
      reviewsCorrect: 5,
      reviewsTotal: 5,
    };
    expect(pickArchetype(stats)).toBe('Zero-Collision Architect');
  });

  it('lets heavy delegation outrank everything else', () => {
    const stats: ArchetypeStats = {
      ...baseStats,
      status: 'shipped',
      hitsTaken: 0,
      stumbles: 0,
      delegations: 10,
      reviewsCorrect: 6,
      reviewsTotal: 6,
    };
    expect(pickArchetype(stats)).toBe('Squadron Leader');
  });

  it('needs at least four reviews before awarding Eagle-Eyed Reviewer', () => {
    expect(pickArchetype({ ...baseStats, reviewsCorrect: 3, reviewsTotal: 3 })).toBe('Test Pilot');
    expect(pickArchetype({ ...baseStats, reviewsCorrect: 4, reviewsTotal: 4 })).toBe(
      'Eagle-Eyed Reviewer',
    );
  });
});

describe('RunSession', () => {
  const newSession = () => new RunSession({ nickname: 'ACE', airline: 'intellij' }, null);

  it('climbs the combo ladder to x8, halves on turbulence and resets', () => {
    const session = newSession();
    const seen = [session.combo];
    for (let i = 0; i < 5; i++) {
      session.raiseCombo();
      seen.push(session.combo);
    }
    expect(seen).toEqual([1, 2, 4, 8, 8, 8]);
    session.halveCombo();
    expect(session.combo).toBe(4);
    expect(session.addPoints(100)).toBe(400);
    session.resetCombo();
    expect(session.combo).toBe(1);
  });

  it('reports production down only when stability is exhausted', () => {
    const session = newSession();
    const start = CONFIG.stage2.stability.start;
    expect(session.damage(start - 1)).toBe(false);
    session.repair(start * 2);
    expect(session.stability).toBe(start);
    expect(session.damage(start)).toBe(true);
    expect(session.stability).toBe(0);
    expect(session.hitsTaken).toBe(2);
  });

  it('counts hits but keeps stability in god mode', () => {
    const session = newSession();
    session.godMode = true;
    expect(session.damage(CONFIG.stage2.stability.start)).toBe(false);
    expect(session.stability).toBe(CONFIG.stage2.stability.start);
    expect(session.hitsTaken).toBe(1);
  });

  it('scales the rival pace with flight time and caps it at the rival score', () => {
    const session = new RunSession(
      { nickname: 'ACE', airline: 'intellij' },
      { name: 'RIVAL', score: 90_000 },
    );
    session.elapsed = CONFIG.timeline.maxSeconds / 2;
    expect(session.rivalPace()).toBe(45_000);
    session.elapsed = CONFIG.timeline.maxSeconds + 30;
    expect(session.rivalPace()).toBe(90_000);
    expect(newSession().rivalPace()).toBeNull();
  });

  it('summarises a finished run with clamped flight time and review accuracy', () => {
    const session = newSession();
    session.elapsed = CONFIG.timeline.maxSeconds + 4;
    session.reviewsCorrect = 2;
    session.reviewsTotal = 3;
    session.score = 1234.6;
    const summary = session.summary();
    expect(summary.status).toBe('shipped');
    expect(summary.flightSeconds).toBe(CONFIG.timeline.maxSeconds);
    expect(summary.reviewAccuracy).toBe(67);
    expect(summary.score).toBe(1235);

    session.status = 'emergency';
    expect(session.summary().status).toBe('emergency');
  });
});
