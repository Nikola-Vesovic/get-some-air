export const COLORS = {
  ink: '#19191C',
  charcoal: '#141418',
  charcoalDeep: '#0B0B0E',
  amber: '#F59E0B',
  amberSoft: '#FBBF24',
  red: '#EF4444',
  cyan: '#22D3EE',
  violet: '#8B5CF6',
  indigo: '#1E1B4B',
  emerald: '#10B981',
  magenta: '#DB2777',
  skyTop: '#9FD3FF',
  skyBottom: '#F4F9FF',
  white: '#FFFFFF',
} as const;

export const MONO_FONT = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

export function monoFont(size: number, weight = 700): string {
  return `${weight} ${Math.round(size)}px ${MONO_FONT}`;
}
