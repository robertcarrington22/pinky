// With no "Drop a pin" button, press and hold is the way to add a place, so the map says so:
// a quiet pill above the search bar until the first time you do it (Robert, Oct 12, 2026).
// Tapping it also retires it. The first-visit guide (MapGuide) covers it while it's up.
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { Icon } from '@/components/Glyph';
import { Text } from '@/components/Text';
import { storage } from '@/data/storage';
import { radius, usePalette } from '@/theme';

const KEY = 'places.holdHint';

/** Whether to show the hint, and `done()` to retire it once you've pressed and held. */
export function useHoldHint(): { show: boolean; done: () => void } {
  const [show, setShow] = useState(() => storage.get(KEY) !== '1');
  const done = useCallback(() => {
    storage.set(KEY, '1');
    setShow(false);
  }, []);
  return { show, done };
}

export function HoldHint({ bottom, onDone }: { bottom: number; onDone: () => void }) {
  const p = usePalette();
  return (
    <Animated.View entering={FadeIn.delay(500).duration(320)} exiting={FadeOut.duration(180)} style={[styles.wrap, { bottom }]} pointerEvents="box-none">
      <Pressable
        onPress={onDone}
        accessibilityRole="button"
        accessibilityLabel="Press and hold the map to add a pin. Tap to hide."
        style={[styles.pill, { backgroundColor: p.glassStrong, borderColor: p.hairline }]}
      >
        <Icon name="gesture-tap-hold" size={18} color={p.ink} />
        <Text style={[styles.text, { color: p.ink }]}>Press and hold the map to add a pin</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  text: { fontSize: 14.5 },
});
