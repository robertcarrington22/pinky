// Where you are, for the camera and for "Drop a pin" (a pin lands where you're
// standing). Held in memory only and never saved. The one place it leaves the phone is a
// Pinky+ question you ask ("dinner near me"): rounded to ~100 m, for that answer only, never
// stored or logged by the server (lib/snapshot.ts). The watch stops whenever the app isn't
// on screen. Auto check-in's background geofences are
// separate (features/autopin) and ask for their own permission.
import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import type { LatLng } from '@/lib/types';

export type LocationStatus = 'checking' | 'undetermined' | 'granted' | 'denied';

/** A fix this recent and this tight is good enough to pin on without asking again. */
const FRESH_MS = 15_000;
const TIGHT_M = 35;
const FIX_TIMEOUT_MS = 8_000;

type Fix = { coord: LatLng; accuracyM: number | null; at: number };

const toFix = (p: Location.LocationObject): Fix => ({
  coord: { latitude: p.coords.latitude, longitude: p.coords.longitude },
  accuracyM: p.coords.accuracy ?? null,
  at: p.timestamp || Date.now(),
});

function statusOf(p: Location.LocationPermissionResponse): LocationStatus {
  if (p.granted) return 'granted';
  return p.status === Location.PermissionStatus.UNDETERMINED ? 'undetermined' : 'denied';
}

export function useMyLocation() {
  const [status, setStatus] = useState<LocationStatus>('checking');
  const [canAskAgain, setCanAskAgain] = useState(true);
  const [here, setHere] = useState<Fix | null>(null);
  const [active, setActive] = useState(AppState.currentState === 'active');
  const latest = useRef<Fix | null>(null);

  // What we're allowed to do, without prompting.
  useEffect(() => {
    Location.getForegroundPermissionsAsync()
      .then((p) => {
        setStatus(statusOf(p));
        setCanAskAgain(p.canAskAgain);
      })
      .catch(() => setStatus('denied'));
    const sub = AppState.addEventListener('change', (s) => {
      setActive(s === 'active');
      // Coming back from Settings: they may have turned it on.
      if (s === 'active') {
        Location.getForegroundPermissionsAsync()
          .then((p) => {
            setStatus(statusOf(p));
            setCanAskAgain(p.canAskAgain);
          })
          .catch(() => undefined);
      }
    });
    return () => sub.remove();
  }, []);

  // Follow you while the app is open, so the dot and the pin are ready when you tap.
  useEffect(() => {
    if (status !== 'granted' || !active) return;
    let live = true;
    let sub: Location.LocationSubscription | undefined;
    Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, distanceInterval: 15, timeInterval: 5_000 }, (p) => {
      if (!live) return;
      latest.current = toFix(p);
      setHere(latest.current);
    })
      .then((s) => {
        if (live) sub = s;
        else s.remove();
      })
      .catch(() => undefined);
    return () => {
      live = false;
      sub?.remove();
    };
  }, [status, active]);

  /** Ask (shows the system prompt the first time). Resolves true when allowed. */
  const request = useCallback(async (): Promise<boolean> => {
    try {
      const p = await Location.requestForegroundPermissionsAsync();
      setStatus(statusOf(p));
      setCanAskAgain(p.canAskAgain);
      return p.granted;
    } catch {
      setStatus('denied');
      return false;
    }
  }, []);

  /**
   * The best spot for a pin right now: the watched fix if it's fresh and tight,
   * otherwise a new high-accuracy reading (falling back to whatever we last had).
   */
  const fix = useCallback(async (): Promise<Fix | null> => {
    const last = latest.current;
    if (last && Date.now() - last.at < FRESH_MS && (last.accuracyM ?? 999) <= TIGHT_M) return last;
    try {
      const p = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), FIX_TIMEOUT_MS)),
      ]);
      latest.current = toFix(p);
      setHere(latest.current);
      return latest.current;
    } catch {
      if (last) return last;
      const known = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 }).catch(() => null);
      return known ? toFix(known) : null;
    }
  }, []);

  /** Instantly, where the phone last knew you were (to open the map there without waiting). */
  const glance = useCallback(async (): Promise<LatLng | null> => {
    if (latest.current) return latest.current.coord;
    const known = await Location.getLastKnownPositionAsync().catch(() => null);
    return known ? toFix(known).coord : null;
  }, []);

  return { status, canAskAgain, here: here?.coord ?? null, accuracyM: here?.accuracyM ?? null, request, fix, glance };
}
