// Auto check-in (native). The OS watches the nearest list places (region monitoring)
// even with the app closed; staying ~10 minutes pins the place and nudges you to
// score it. Decisions live in lib/arrivals.ts. Only the visit is stored, never a route.
//
// Needs a development build or TestFlight ("Always" location + background task);
// Expo Go can't run it.

import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';

import { storage } from '@/data/storage';
import { api, getState } from '@/data/store';
import { DWELL_MS, dueArrivals, onRegionEvent, regionsToWatch, type Pending } from '@/lib/arrivals';
import type { LatLng } from '@/lib/types';

export const AUTOPIN_TASK = 'places-autopin';
const ON_KEY = 'places.autopin.on';
const PENDING_KEY = 'places.autopin.pending';

type RegionEvent = { eventType: Location.LocationGeofencingEventType; region: Location.LocationRegion };

function readPending(): Record<string, Pending> {
  try {
    return JSON.parse(storage.get(PENDING_KEY) ?? '{}');
  } catch {
    return {};
  }
}
function writePending(p: Record<string, Pending>) {
  storage.set(PENDING_KEY, JSON.stringify(p));
}

const placeName = (id: string) => getState().places.get(id)?.name ?? 'a place on your list';

async function nudge(placeId: string, seconds: number): Promise<string | undefined> {
  try {
    return await Notifications.scheduleNotificationAsync({
      content: { title: `At ${placeName(placeId)}?`, body: 'It’s on your map now. How is it? Tap to score it.', data: { placeId } },
      trigger: seconds > 0 ? { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds } : null,
    });
  } catch {
    return undefined;
  }
}

// Must be defined at module load (imported from the root layout), not inside a component.
TaskManager.defineTask<RegionEvent>(AUTOPIN_TASK, async ({ data, error }) => {
  if (error || !data?.region?.identifier) return;
  const placeId = data.region.identifier;
  const event = data.eventType === Location.LocationGeofencingEventType.Enter ? 'enter' : 'exit';
  const pending = readPending();
  const d = onRegionEvent(event, placeId, pending[placeId], Date.now());
  if (d.kind === 'start') {
    // The nudge lands at the 10-minute mark if you're still there.
    pending[placeId] = { ...d.pending, notificationId: await nudge(placeId, DWELL_MS / 1000) };
    writePending(pending);
  } else if (d.kind === 'cancel') {
    if (d.pending.notificationId) await Notifications.cancelScheduledNotificationAsync(d.pending.notificationId).catch(() => undefined);
    delete pending[placeId];
    writePending(pending);
  } else if (d.kind === 'arrive') {
    delete pending[placeId];
    writePending(pending);
    api.arrive(placeId);
    await refreshRegions(null);
  }
});

export function isAutopinOn(): boolean {
  return storage.get(ON_KEY) === '1';
}

/** Ask for "Always" location + notifications, then start watching. Returns whether it's on. */
export async function enableAutopin(from: LatLng | null): Promise<boolean> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') return false;
  const bg = await Location.requestBackgroundPermissionsAsync();
  if (bg.status !== 'granted') return false;
  await Notifications.requestPermissionsAsync().catch(() => undefined);
  storage.set(ON_KEY, '1');
  await refreshRegions(from);
  return true;
}

export async function disableAutopin(): Promise<void> {
  storage.set(ON_KEY, '0');
  writePending({});
  if (await Location.hasStartedGeofencingAsync(AUTOPIN_TASK).catch(() => false)) {
    await Location.stopGeofencingAsync(AUTOPIN_TASK);
  }
}

/** Watch the nearest list places (iOS caps an app at 20 regions). */
export async function refreshRegions(from: LatLng | null): Promise<void> {
  if (!isAutopinOn()) return;
  const s = getState();
  const list = s.visits
    .filter((v) => v.userId === s.meId && v.status === 'want')
    .map((v) => s.places.get(v.placeId))
    .filter((p): p is NonNullable<typeof p> => !!p);
  if (list.length === 0) {
    if (await Location.hasStartedGeofencingAsync(AUTOPIN_TASK).catch(() => false)) await Location.stopGeofencingAsync(AUTOPIN_TASK);
    return;
  }
  let here = from;
  if (!here) {
    const last = await Location.getLastKnownPositionAsync().catch(() => null);
    here = last ? last.coords : null;
  }
  await Location.startGeofencingAsync(AUTOPIN_TASK, regionsToWatch(list, here));
}

/** On app open: anywhere you've been at long enough counts, even if you haven't left. */
export function processDueArrivals(): string[] {
  const pending = readPending();
  const due = dueArrivals(Object.values(pending), Date.now());
  for (const id of due) {
    delete pending[id];
    api.arrive(id);
  }
  if (due.length) writePending(pending);
  return due;
}
