export const HAPTICS = {
  stumble: [30],
  takeoff: [40, 30, 120],
  merge: [25, 20, 40],
  revert: [20, 15, 20],
  delegate: [15, 10, 15],
  emergency: [80, 40, 160],
} as const;

/** Feature-checked vibration; a silent no-op where unsupported (e.g. iOS Safari). */
export function vibrate(pattern: readonly number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([...pattern]);
    }
  } catch {
    // Some browsers throw when vibration is blocked by policy; haptics are optional.
  }
}
