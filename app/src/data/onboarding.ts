// Has this person been through first run (app/welcome.tsx)? Stored on the device.
import { LIVE } from './live/config';
import { storage } from './storage';

// A live account goes through first run on its own, even on a phone that ran the demo.
const KEY = LIVE ? 'pinky.onboarded' : 'places.onboarded';
// "Not now" to location during first run holds for the rest of this session (the map
// shouldn't ask again the moment you land on it). Memory only: next launch asks again.
let locationSkipped = false;

export const onboarding = {
  done: (): boolean => storage.get(KEY) === '1',
  finish: () => storage.set(KEY, '1'),
  skipLocation: () => {
    locationSkipped = true;
  },
  locationSkipped: () => locationSkipped,
};
