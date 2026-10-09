// The 0–10 score as a slider: drag the thumb (or tap the track) and the number, its word
// and the track's fill follow in the score's temperature (lib/heat.ts). A light haptic on
// every whole step; it settles on the nearest whole number when you let go.
import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { heat } from '@/lib/heat';
import { scoreWord } from '@/lib/score';
import { fonts, radius, usePalette } from '@/theme';

type Props = {
  /** undefined = not chosen yet; null = "Not yet" (want to go). */
  value: number | null | undefined;
  /** Every whole step while you slide (and "Not yet"). */
  onChange?: (v: number | null) => void;
  /** Once, when you let go (or tap). */
  onCommit?: (v: number | null) => void;
  /** Show the "Not yet" choice (want to go). */
  allowNotYet?: boolean;
  /** No big readout: the screen already shows the score. */
  compact?: boolean;
};

const THUMB = 30;
const SPRING = { damping: 20, stiffness: 280, mass: 0.6 };
const STEPS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

const tick = () => {
  if (Platform.OS !== 'web') Haptics.selectionAsync();
};

export function ScoreRow({ value, onChange, onCommit, allowNotYet = false, compact = false }: Props) {
  const p = usePalette();
  // The step under your finger while sliding; null when you're not touching it.
  const [live, setLive] = useState<number | null>(null);
  const [track, setTrack] = useState(0);
  const shown = live ?? (typeof value === 'number' ? value : undefined);
  const h = shown !== undefined ? heat(shown) : null;

  const x = useSharedValue(0); // thumb position along the track, 0..width
  const width = useSharedValue(0);
  const step = useSharedValue(-1);
  const held = useSharedValue(0);

  // Follow the value when you're not sliding (and settle onto it when you let go).
  useEffect(() => {
    if (live !== null || track === 0) return;
    x.set(typeof value === 'number' ? withSpring((value / 10) * track, SPRING) : withTiming(0, { duration: 160 }));
  }, [value, track, live, x]);

  const onStep = (v: number) => {
    tick();
    setLive(v);
    onChange?.(v);
  };
  const onEnd = (v: number) => {
    setLive(null);
    onCommit?.(v);
  };

  const pan = Gesture.Pan()
    .activeOffsetX([-3, 3])
    .failOffsetY([-12, 12])
    .onStart(() => {
      held.value = withSpring(1, SPRING);
    })
    .onUpdate((e) => {
      const w = width.value;
      if (w <= 0) return;
      const px = Math.max(0, Math.min(w, e.x - THUMB / 2));
      x.set(px);
      const v = Math.round((px / w) * 10);
      if (v !== step.value) {
        step.value = v;
        scheduleOnRN(onStep, v);
      }
    })
    .onEnd(() => {
      if (step.value >= 0) scheduleOnRN(onEnd, step.value);
    })
    .onFinalize(() => {
      held.value = withSpring(0, SPRING);
      step.value = -1;
    });
  const tap = Gesture.Tap().onEnd((e) => {
    const w = width.value;
    if (w <= 0) return;
    const v = Math.round((Math.max(0, Math.min(w, e.x - THUMB / 2)) / w) * 10);
    scheduleOnRN(onStep, v);
    scheduleOnRN(onEnd, v);
  });

  const fillStyle = useAnimatedStyle(() => ({ width: x.value }));
  const thumbStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { scale: 1 + held.value * 0.14 }] }));

  const notYet = allowNotYet && (
    <Pressable
      onPress={() => {
        tick();
        onChange?.(null);
        onCommit?.(null);
      }}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityState={{ selected: value === null }}
      style={[styles.notYet, value === null ? { backgroundColor: p.ink } : { borderColor: p.hairline, borderWidth: StyleSheet.hairlineWidth }]}
    >
      <Text style={[styles.notYetText, { color: value === null ? p.bg : p.ink2 }]}>Not yet</Text>
    </Pressable>
  );

  return (
    <View>
      {!compact ? (
        <View style={styles.readout}>
          <Text style={[styles.big, { color: h && shown !== undefined ? (shown >= 6 || shown === 4 ? h.fill : h.edge) : p.ink3 }]}>
            {shown ?? '–'}
          </Text>
          <Text style={[styles.word, { color: shown !== undefined ? p.ink2 : p.ink3 }]} numberOfLines={1}>
            {shown !== undefined ? scoreWord(shown) : value === null ? 'on your list' : 'slide to score'}
          </Text>
          <View style={{ flex: 1 }} />
          {notYet}
        </View>
      ) : (
        allowNotYet && <View style={styles.compactTop}>{notYet}</View>
      )}

      <GestureDetector gesture={Gesture.Exclusive(pan, tap)}>
        <View
          style={styles.hit}
          onLayout={(e: LayoutChangeEvent) => {
            const w = Math.max(0, e.nativeEvent.layout.width - THUMB);
            width.set(w);
            setTrack(w);
          }}
          accessibilityRole="adjustable"
          accessibilityLabel="Score"
          accessibilityValue={{ min: 0, max: 10, now: shown }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => {
            const cur = shown ?? 5;
            const v = Math.max(0, Math.min(10, cur + (e.nativeEvent.actionName === 'increment' ? 1 : -1)));
            onChange?.(v);
            onCommit?.(v);
          }}
        >
          <View style={[styles.track, { backgroundColor: p.hairline }]}>
            {STEPS.map((i) => (
              <View key={i} style={[styles.notch, { left: (i / 10) * track - 1.5, backgroundColor: p.ink3 }]} />
            ))}
            <Animated.View style={[styles.fill, { backgroundColor: h?.fill ?? 'transparent' }, fillStyle]} />
          </View>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.thumb,
              { backgroundColor: p.scheme === 'dark' ? p.ink : '#FFFFFF', borderColor: p.hairline, opacity: shown !== undefined ? 1 : 0 },
              thumbStyle,
            ]}
          >
            <View style={[styles.thumbDot, { backgroundColor: h?.fill ?? p.ink3 }]} />
          </Animated.View>
          <View style={styles.numbers} pointerEvents="none">
            {STEPS.map((i) => (
              <Text
                key={i}
                style={[
                  styles.number,
                  { left: (i / 10) * track + THUMB / 2 - 12 },
                  i === shown ? [styles.numberOn, { color: p.ink }] : { color: p.ink3 },
                ]}
              >
                {i}
              </Text>
            ))}
          </View>
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  readout: { flexDirection: 'row', alignItems: 'baseline', gap: 10, marginBottom: 6 },
  big: { ...fonts.display, fontSize: 48, lineHeight: 52, letterSpacing: -1.8, minWidth: 30 },
  word: { ...fonts.displayMedium, fontSize: 17, flexShrink: 1 },
  compactTop: { flexDirection: 'row', justifyContent: 'flex-end', marginBottom: 4 },
  notYet: { height: 30, paddingHorizontal: 12, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  notYetText: { fontSize: 13.5, fontWeight: '600' },
  hit: { height: THUMB + 24, justifyContent: 'flex-start', paddingTop: (THUMB - 6) / 2 },
  track: { height: 6, borderRadius: 3, marginHorizontal: THUMB / 2 },
  notch: { position: 'absolute', top: 1.5, width: 3, height: 3, borderRadius: 1.5, opacity: 0.5 },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 3 },
  thumb: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  thumbDot: { width: 10, height: 10, borderRadius: 5 },
  numbers: { position: 'absolute', left: 0, right: 0, top: THUMB + 4, height: 18 },
  number: { position: 'absolute', width: 24, textAlign: 'center', fontSize: 11.5, fontWeight: '500' },
  numberOn: { fontWeight: '700' },
});
