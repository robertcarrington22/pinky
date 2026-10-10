// Home and Friends hand things to the Map tab: open a place, lay a friend's map over
// yours, open your list, ask, or fly to a neighborhood. The map tab is always mounted (it's
// where the app opens), so a request is usually an event it hears right away; one sent
// before it mounts waits for it.
import { router } from 'expo-router';
import { useEffect, useRef } from 'react';

export type MapRequest = { place?: string; person?: string; list?: true; ask?: true | string; hood?: string };

const listeners = new Set<(r: MapRequest) => void>();
// A request sent before the Map tab has mounted waits here for it.
let pending: MapRequest | null = null;

export function openOnMap(request: MapRequest): void {
  if (listeners.size) for (const l of listeners) l(request);
  else pending = request;
  router.navigate('/');
}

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
