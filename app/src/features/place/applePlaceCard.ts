// Apple Maps for a place (modules/apple-place-card). `openApplePlaceCard` shows Apple's own place
// card over Pinky on iOS 18+ (photos, hours, price, menu and links, kept current by Apple; Robert,
// Oct 21, 2026: free, no data bill); older iPhones, a place Apple Maps can't match and the web
// preview open Apple Maps instead. `useAppleLinks` asks Apple Maps for a website and phone when
// Pinky's own data has none (Oct 22: "link the website in the place card"). Nothing Apple
// returns is kept on a server: a window onto Apple's data, never a source for Pinky's.
import { requireOptionalNativeModule } from 'expo';
import { useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';

import type { LatLng } from '@/lib/types';

type Native = {
  isAvailable(): boolean;
  show(name: string, latitude: number, longitude: number): Promise<'shown' | 'notFound' | 'unavailable'>;
  /** Builds before 17 don't have it. */
  lookup?(name: string, latitude: number, longitude: number): Promise<{ url?: string; phone?: string }>;
};

const native = Platform.OS === 'ios' ? requireOptionalNativeModule<Native>('ApplePlaceCard') : null;

/** Offered on iPhone (the card, or Apple Maps on older iOS) and in the web preview. */
export const appleCardOffered = Platform.OS === 'ios' || Platform.OS === 'web';

export async function openApplePlaceCard(place: { name: string; coord: LatLng; address?: string }): Promise<void> {
  const { latitude, longitude } = place.coord;
  if (native?.isAvailable()) {
    const shown = await native.show(place.name, latitude, longitude).catch(() => 'notFound');
    if (shown === 'shown') return;
  }
  // A search near the spot (sll), so Apple opens the place's own page; `ll` would only drop a
  // pin with the name on it.
  const q = encodeURIComponent([place.name, place.address].filter(Boolean).join(' '));
  await Linking.openURL(`https://maps.apple.com/?q=${q}&sll=${latitude},${longitude}`).catch(() => undefined);
}

export type AppleLinks = { url?: string; phone?: string };
const linkCache = new Map<string, AppleLinks>();

/** Apple Maps' website and phone for a place, asked only when `need` (Pinky has no website). */
export function useAppleLinks(place: { id: string; name: string; coord: LatLng } | undefined, need: boolean): AppleLinks {
  const [, bump] = useState(0);
  const key = place?.id ?? '';
  useEffect(() => {
    if (!place || !need || !native?.lookup || linkCache.has(key)) return;
    let live = true;
    native
      .lookup(place.name, place.coord.latitude, place.coord.longitude)
      .catch(() => ({}))
      .then((r) => {
        linkCache.set(key, r ?? {});
        if (live) bump((n) => n + 1);
      });
    return () => {
      live = false;
    };
    // The place's id is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, need]);
  return linkCache.get(key) ?? {};
}
