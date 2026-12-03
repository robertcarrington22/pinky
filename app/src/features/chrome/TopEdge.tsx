// The top of a scrolling screen (Home, Friends, a friend's page). Today text scrolls straight
// under the clock and the notch. Proposed (dev only): it dissolves into a feathered blur there.
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Feather } from '@/components/Feather';

import { GLASS_CHROME } from './index';

/** `below`: how far the screen's content starts under the status bar, so nothing is under the blur until you scroll. */
export function TopEdge({ below = 18 }: { below?: number }) {
  const insets = useSafeAreaInsets();
  if (!GLASS_CHROME) return null;
  return <Feather edge="top" height={insets.top + Math.max(below, 12)} />;
}
