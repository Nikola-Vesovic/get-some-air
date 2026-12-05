import { AIRLINES, isAirlineId } from '../../../shared/airlines';
import { MAX_PLAUSIBLE_SCORE, sanitizeNickname } from '../../../shared/protocol';
import { Challenge, Pilot } from '../game/session';

const PILOT_KEY = 'g2a.pilot';

export function randomCallsign(): string {
  return `DEV-${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}`;
}

/** Last used callsign and airline, or a fresh random pilot. */
export function loadPilot(): Pilot {
  try {
    const raw = localStorage.getItem(PILOT_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      const record = parsed as Record<string, unknown>;
      const nickname = sanitizeNickname(record['nickname']);
      const airline = record['airline'];
      if (nickname && isAirlineId(airline)) {
        return { nickname, airline };
      }
    }
  } catch {
    // Corrupt or unavailable storage: fall back to a random pilot.
  }
  return {
    nickname: randomCallsign(),
    airline: AIRLINES[Math.floor(Math.random() * AIRLINES.length)].id,
  };
}

export function savePilot(pilot: Pilot): void {
  try {
    localStorage.setItem(PILOT_KEY, JSON.stringify(pilot));
  } catch {
    // Not critical: the pilot is just not remembered.
  }
}

/** Parses `?challenge=NAME:SCORE`. Anyone can edit these links, so they are for fun only. */
export function parseChallenge(search: string): Challenge | null {
  const raw = new URLSearchParams(search).get('challenge');
  if (!raw) {
    return null;
  }
  const separator = raw.lastIndexOf(':');
  if (separator <= 0) {
    return null;
  }
  const name = sanitizeNickname(raw.slice(0, separator));
  const score = Number(raw.slice(separator + 1));
  if (!name || !Number.isInteger(score) || score < 0 || score > MAX_PLAUSIBLE_SCORE) {
    return null;
  }
  return { name, score };
}

export function challengeUrl(base: string, nickname: string, score: number): string {
  const url = new URL(base);
  url.pathname = '/';
  url.search = '';
  url.hash = '';
  url.searchParams.set('challenge', `${nickname}:${score}`);
  return url.toString();
}

/** Clipboard API needs a secure context; plain-HTTP LAN pages fall back to execCommand. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy path.
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.cssText = 'position:fixed;top:-1000px;opacity:0;font-size:16px;';
  document.body.appendChild(area);
  area.select();
  // iOS Safari ignores select() on its own.
  area.setSelectionRange(0, text.length);
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  area.remove();
  return copied;
}
