// First open: a quiet hint floating over the map, "Press and hold anywhere to drop a
// pin", with a ring that fills like a finger held down. It goes for good the first time
// you press and hold (or tap it). See useHoldHint for the remembering.
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

import { Glass } from '@/components/Glass';
import { Text } from '@/components/Text';
import { storage } from '@/data/storage';
import { usePalette } from '@/theme';

const KEY = 'places.holdHint';

/** Whether to show the hint, and `done()` to retire it for good. */
export function useHoldHint(): { show: boolean; done: () => void } {
  const [show, setShow] = useState(() => storage.get(KEY) !== '1');
  const done = useCallback(() => {
    storage.set(KEY, '1');
    setShow(false);
  }, []);
  return { show, done };
}

const RING = 30;

export function HoldHint({ bottom, onDismiss }: { bottom: number; onDismiss: () => void }) {
  const p = usePalette();
  // The press: the dot swells to fill the ring over a held second, holds, lets go.
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(
      withRepeat(
        withSequence(
          withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.cubic) }),
          withDelay(350, withTiming(0, { duration: 260, easing: Easing.out(Easing.cubic) })),
          withTiming(0, { duration: 500 }),
        ),
        -1,
      ),
    );
  }, [t]);
  const dot = useAnimatedStyle(() => ({ transform: [{ scale: 0.28 + t.value * 0.72 }], opacity: 0.35 + t.value * 0.65 }));
  const ring = useAnimatedStyle(() => ({ transform: [{ scale: 1 + t.value * 0.12 }] }));

  return (
    <Animated.View entering={FadeIn.delay(600).duration(400)} exiting={FadeOut.duration(200)} style={[styles.wrap, { bottom }]} pointerEvents="box-none">
      <Pressable onPress={onDismiss} accessibilityRole="button" accessibilityLabel="Press and hold anywhere on the map to drop a pin. Tap to dismiss.">
        <Glass style={styles.pill} intensity={80}>
          <Animated.View style={[styles.ring, { borderColor: p.ink }, ring]}>
            <Animated.View style={[styles.dot, { backgroundColor: p.ink }, dot]} />
          </Animated.View>
          <View>
            <Text style={[styles.title, { color: p.ink }]}>Press and hold anywhere</Text>
            <Text style={[styles.sub, { color: p.ink2 }]}>to drop a pin on a place you’ve been</Text>
          </View>
        </Glass>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 12, paddingRight: 18, paddingVertical: 11, borderRadius: 999 },
  ring: { width: RING, height: RING, borderRadius: RING / 2, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  dot: { width: RING - 8, height: RING - 8, borderRadius: (RING - 8) / 2 },
  title: { fontSize: 16, letterSpacing: -0.2 },
  sub: { fontSize: 13, marginTop: 1 },
});
