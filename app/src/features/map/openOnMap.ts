// Home and Friends hand things to the Map tab: open a place, lay a friend's map over
// yours, open your list, ask, or fly to a neighborhood. The map tab is always mounted (it's
// where the app opens), so a request is usually an event it hears right away; one sent
// before it mounts waits for it.
import { router } from 'expo-router';
import { useEffect, useRef } from 'react';

export type MapRequest = {
  place?: string;
  person?: string;
  list?: true;
  ask?: true | string;
  hood?: string;
  /** Just these places of yours (Home's filtered list: "Show these on the map"). */
  only?: string[];
  /** Start adding a place here (press and hold at this spot). */
  add?: { latitude: number; longitude: number };
  /** Opened from Home: closing the place card goes back there. */
  back?: 'home';
};

const listeners = new Set<(r: MapRequest) => void>();
// A request sent before the Map tab has mounted waits here for it.
let pending: MapRequest | null = null;

export function openOnMap(request: MapRequest): void {
  requestOnMap(request);
  // From a screen above the tabs (a friend's page), go back down to them first: navigating
  // from there would push a second set of tabs, with a fresh map that never hears this.
  if (router.canDismiss()) router.dismissAll();
  router.navigate('/');
}

/** Hand the map a request without going there (the caller navigates, e.g. replacing first run). */
export function requestOnMap(request: MapRequest): void {
  if (listeners.size) for (const l of listeners) l(request);
  else pending = request;
}

/** A request is waiting for the Map tab to mount (the launch shouldn't detour to Home). */
export const hasMapRequest = (): boolean => pending !== null;

/** The Map tab's side: `handle` runs for every request. */
export function useMapRequests(handle: (r: MapRequest) => void): void {
  const latest = useRef(handle);
  useEffect(() => {
    latest.current = handle;
  });
  useEffect(() => {
    const l = (r: MapRequest) => latest.current(r);
    listeners.add(l);
    if (pending) {
      const r = pending;
      pending = null;
      setTimeout(() => l(r), 0); // after the map's first layout
    }
    return () => {
      listeners.delete(l);
    };
  }, []);
}
