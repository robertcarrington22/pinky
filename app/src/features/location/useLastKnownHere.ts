// Where the phone last knew you were, once, without watching (the Map tab does that): Home and
// the To try page sort by it. Never saved; nothing on the web preview.
import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import type { LatLng } from '@/lib/types';

export function useLastKnownHere(): LatLng | null {
  const [here, setHere] = useState<LatLng | null>(null);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let live = true;
    Location.getForegroundPermissionsAsync()
      .then((p) => (p.granted ? Location.getLastKnownPositionAsync() : null))
      .then((pos) => {
        if (live && pos) setHere({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return here;
}
