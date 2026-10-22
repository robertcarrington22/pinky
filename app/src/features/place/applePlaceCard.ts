// Apple Maps' own place card (modules/apple-place-card): photos, hours, price, menu and links,
// kept current by Apple, shown over Pinky on iOS 18+ (Robert, Oct 21, 2026: free, no data bill).
// Older iPhones, a place Apple Maps can't match, and the web preview open Apple Maps instead.
// Nothing Apple shows is kept: it's a window onto Apple's data, never a source for Pinky's.
import { requireOptionalNativeModule } from 'expo';
import { Linking, Platform } from 'react-native';

import type { LatLng } from '@/lib/types';

type Native = {
  isAvailable(): boolean;
  show(name: string, latitude: number, longitude: number): Promise<'shown' | 'notFound' | 'unavailable'>;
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
