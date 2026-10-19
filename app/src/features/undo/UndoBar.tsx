// Undo instead of "Are you sure?": after you take something off your map, a dark pill
// above the tab bar says what happened, with Undo, for a few seconds. One at a time; a new
// one replaces the last. Mounted once in the root layout so it shows on any screen.
import * as Haptics from 'expo-haptics';
import { useEffect, useSyncExternalStore } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/Text';
import { UNDO_MS, api } from '@/data/store';
import { TAB_BAR_HEIGHT } from '@/features/tabs/TabBar';
import { radius, usePalette } from '@/theme';

type Offer = { key: number; label: string; undo: () => void };

let current: Offer | null = null;
const listeners = new Set<() => void>();
const set = (o: Offer | null) => {
  current = o;
  listeners.forEach((l) => l());
};

/** "Lucali is off your list · Undo". `undo` runs if they tap it within a few seconds. */
export function offerUndo(label: string, undo: () => void): void {
  set({ key: Date.now(), label, undo });
}

/** Take a place off your list, with Undo (your notes and photos for it come back too). */
export function removeWithUndo(placeId: string, name: string): void {
  const taken = api.removePlace(placeId);
  offerUndo(`${name} is off your list.`, () => api.restorePlace(taken));
}

export function UndoBar() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const offer = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
  useEffect(() => {
    if (!offer) return;
    const t = setTimeout(() => {
      if (current?.key === offer.key) set(null);
    }, UNDO_MS);
    return () => clearTimeout(t);
  }, [offer]);
  if (!offer) return null;
  return (
    <View style={[styles.wrap, { bottom: insets.bottom + TAB_BAR_HEIGHT + 10 }]} pointerEvents="box-none">
      <Animated.View key={offer.key} entering={FadeInDown.duration(220)} exiting={FadeOutDown.duration(180)} style={[styles.bar, { backgroundColor: p.ink }]} accessibilityLiveRegion="polite">
        <Text style={[styles.label, { color: p.bg }]} numberOfLines={2}>
          {offer.label}
        </Text>
        <Pressable
          onPress={() => {
            if (Platform.OS !== 'web') Haptics.selectionAsync();
            set(null);
            offer.undo();
          }}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel={`Undo: ${offer.label}`}
        >
          <Text style={[styles.undo, { color: p.bg }]}>Undo</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, alignItems: 'center', zIndex: 100 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    maxWidth: 420,
    width: '100%',
    paddingLeft: 18,
    paddingRight: 20,
    paddingVertical: 13,
    borderRadius: radius.lg,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  label: { flex: 1, fontSize: 15, lineHeight: 20 },
  undo: { fontSize: 15, textDecorationLine: 'underline' },
});
