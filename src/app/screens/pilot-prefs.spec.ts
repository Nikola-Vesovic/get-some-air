import { MAX_PLAUSIBLE_SCORE } from '../../../shared/protocol';
import { challengeUrl, parseChallenge } from './pilot-prefs';

describe('challenge links', () => {
  it('round-trips a challenge URL back into a rival', () => {
    const url = challengeUrl('https://air.example.com/tv?x=1#top', 'ACE PILOT', 123_456);
    expect(url).toBe('https://air.example.com/?challenge=ACE+PILOT%3A123456');
    expect(parseChallenge(new URL(url).search)).toEqual({ name: 'ACE PILOT', score: 123_456 });
  });

  it('sanitises the rival name', () => {
    expect(parseChallenge('?challenge=<b>neo</b>:500')).toEqual({ name: 'BNEOB', score: 500 });
  });

  it.each([
    ['missing param', '?foo=1'],
    ['no score', '?challenge=ACE'],
    ['no name', '?challenge=:500'],
    ['negative score', '?challenge=ACE:-5'],
    ['fractional score', '?challenge=ACE:12.5'],
    ['implausible score', `?challenge=ACE:${MAX_PLAUSIBLE_SCORE + 1}`],
    ['name made only of symbols', '?challenge=%3C%3E:500'],
  ])('rejects %s', (_label, search) => {
    expect(parseChallenge(search)).toBeNull();
  });
});
