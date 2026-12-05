export interface Airline {
  readonly id: AirlineId;
  readonly code: string;
  readonly name: string;
  readonly color: string;
}

export const AIRLINE_IDS = ['intellij', 'pycharm', 'webstorm', 'goland', 'rider', 'clion'] as const;
export type AirlineId = (typeof AIRLINE_IDS)[number];

// "Choose your airline": one JetBrains IDE per airline, with a single accent colour each.
export const AIRLINES: readonly Airline[] = [
  { id: 'intellij', code: 'IJ', name: 'IntelliJ IDEA', color: '#FE315D' },
  { id: 'pycharm', code: 'PC', name: 'PyCharm', color: '#21D789' },
  { id: 'webstorm', code: 'WS', name: 'WebStorm', color: '#07C3F2' },
  { id: 'goland', code: 'GO', name: 'GoLand', color: '#B74AF7' },
  { id: 'rider', code: 'RD', name: 'Rider', color: '#FDB60D' },
  { id: 'clion', code: 'CL', name: 'CLion', color: '#3D7BF7' },
];

export function isAirlineId(value: unknown): value is AirlineId {
  return typeof value === 'string' && (AIRLINE_IDS as readonly string[]).includes(value);
}

export function getAirline(id: AirlineId): Airline {
  return AIRLINES.find((airline) => airline.id === id) ?? AIRLINES[0];
}
