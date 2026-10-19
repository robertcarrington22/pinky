// The launch city's facts in one place (CLAUDE.md "Where this is going": New York is the first
// city, not the only one). Other New York facts still live where docs/DESIGN.md "Beyond New
// York" lists them; new ones go here.
import type { LatLng } from './types.ts';

export const CITY = {
  name: 'New York',
  /** The middle of the city, when we don't know where you are. */
  center: { latitude: 40.7306, longitude: -73.9866 } as LatLng,
  /** Places' hours are local time here. */
  timeZone: 'America/New_York',
} as const;
