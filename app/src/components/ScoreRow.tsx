// The 0–10 score as a slider, in tenths. The rail is the whole temperature scale, faint,
// cold to hot (lib/heat.ts); sliding pours it in at full strength up to your thumb, the
// thumb's ring takes the score's color, and "8.7" floats above your finger while you
// slide. A light haptic as you cross each whole number; a ruler of ticks underneath.
import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { Text } from '@/components/Text';
import { heat, heatText } from '@/lib/heat';
import { formatScore, scoreWord } from '@/lib/score';
import { fonts, radius, usePalette } from '@/theme';

type Props = {
  /** undefined = not chosen yet; null = "Not yet" (want to go). */
  value: number | null | undefined;
  /** Every tenth while you slide (and "Not yet"). Keep it cheap; save in onCommit. */
  onChange?: (v: number | null) => void;
  /** Once, when you let go (or tap). */
  onCommit?: (v: number | null) => void;
  /** Off for a place on your list: scoring checks it off, so it takes a slide, not a stray tap. */
  tapToScore?: boolean;
  /** Show the "Not yet" choice (want to go). */
  allowNotYet?: boolean;
  /** No big readout: the screen already shows the score. */
  compact?: boolean;
};

const THUMB = 30;
const RAIL = 8;
/** The whole scale, cold to hot, as gradient stops. */
const SCALE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => heat(i).fill) as [string, string, ...string[]];
const SPRING = { damping: 20, stiffness: 280, mass: 0.6 };
const STEPS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

const tick = () => {
  if (Platform.OS !== 'web') Haptics.selectionAsync();
};

export function ScoreRow({ value, onChange, onCommit, allowNotYet = false, compact = false, tapToScore = true }: Props) {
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
  const whole = useSharedValue(-1); // the whole number last crossed, for the haptic

  // Follow the value when you're not sliding (and settle onto it when you let go).
  useEffect(() => {
    if (live !== null || track === 0) return;
    x.set(typeof value === 'number' ? withSpring((value / 10) * track, SPRING) : withTiming(0, { duration: 160 }));
  }, [value, track, live, x]);

  const onStep = (v: number, crossed: boolean) => {
    if (crossed) tick();
    setLive(v);
    onChange?.(v);
  };
  const onEnd = (v: number) => {
    setLive(null);
    onCommit?.(v);
  };

  // Sideways is a slide; up or down is the list scrolling past (Dec 8, 2026: at 3 pt sideways a
  // thumb scrolling Home or a list over a slider could set a score, or check a place off).
  const pan = Gesture.Pan()
    .activeOffsetX([-8, 8])
    .failOffsetY([-10, 10])
    .onStart(() => {
      held.value = withSpring(1, SPRING);
    })
    .onUpdate((e) => {
      const w = width.value;
      if (w <= 0) return;
      const px = Math.max(0, Math.min(w, e.x - THUMB / 2));
      x.set(px);
      const v = Math.round((px / w) * 100) / 10;
      if (v !== step.value) {
        step.value = v;
        const crossed = Math.floor(v) !== whole.value;
        whole.value = Math.floor(v);
        scheduleOnRN(onStep, v, crossed);
      }
    })
    .onEnd(() => {
      if (step.value >= 0) scheduleOnRN(onEnd, step.value);
    })
    .onFinalize(() => {
      held.value = withSpring(0, SPRING);
      step.value = -1;
      whole.value = -1;
    });
  const tap = Gesture.Tap()
    .enabled(tapToScore)
    // A touch that moves is a scroll, not a tap.
    .maxDistance(10)
    .onEnd((e) => {
    const w = width.value;
    if (w <= 0) return;
    const v = Math.round((Math.max(0, Math.min(w, e.x - THUMB / 2)) / w) * 100) / 10;
    scheduleOnRN(onStep, v, true);
    scheduleOnRN(onEnd, v);
  });

  const fillStyle = useAnimatedStyle(() => ({ width: x.value }));
  const thumbStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { scale: 1 + held.value * 0.12 }] }));
  const bubbleStyle = useAnimatedStyle(() => ({
    opacity: held.value,
    transform: [{ translateX: x.value }, { translateY: (1 - held.value) * 6 }, { scale: 0.85 + held.value * 0.15 }],
  }));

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
          <Text style={[styles.big, { color: shown !== undefined ? heatText(shown, p.bg, p.ink) : p.ink3 }]}>
            {shown !== undefined ? formatScore(shown) : '–'}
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
            const v = Math.round(Math.max(0, Math.min(10, cur + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1))) * 10) / 10;
            onChange?.(v);
            onCommit?.(v);
          }}
        >
          {/* The scale, faint; then the same scale at full strength up to the thumb. */}
          <View style={styles.rail}>
            <LinearGradient colors={SCALE} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={[StyleSheet.absoluteFill, { opacity: p.scheme === 'dark' ? 0.28 : 0.22 }]} />
            <Animated.View style={[styles.fill, { opacity: shown !== undefined ? 1 : 0 }, fillStyle]}>
              <LinearGradient colors={SCALE} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ width: track, height: RAIL }} />
            </Animated.View>
          </View>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.thumb,
              { backgroundColor: p.scheme === 'dark' ? p.ink : '#FFFFFF', borderColor: h?.fill ?? p.hairline, opacity: shown !== undefined ? 1 : 0 },
              thumbStyle,
            ]}
          />
          {/* The number under your finger, floating above it while you slide. */}
          <Animated.View pointerEvents="none" style={[styles.bubble, bubbleStyle]}>
            <View style={[styles.bubbleInner, { backgroundColor: h?.fill ?? p.ink }]}>
              <Text style={[styles.bubbleText, { color: h?.ink ?? p.bg }]}>{shown !== undefined ? formatScore(shown) : ''}</Text>
            </View>
          </Animated.View>
          {/* A ruler: a tick per whole number, the 0, 5 and 10 named. */}
          <View style={styles.ruler} pointerEvents="none">
            {STEPS.map((i) => {
              const major = i % 5 === 0;
              const on = shown !== undefined && i === Math.round(shown);
              return (
                <View key={i} style={[styles.tickCol, { left: (i / 10) * track + THUMB / 2 - 12 }]}>
                  <View style={[styles.tick, { height: major ? 6 : 4, backgroundColor: on ? p.ink : p.ink3, opacity: on ? 1 : 0.5 }]} />
                  {major && <Text style={[styles.number, { color: on ? p.ink : p.ink3 }, on && styles.numberOn]}>{i}</Text>}
                </View>
              );
            })}
          </View>
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  readout: { flexDirection: 'row', alignItems: 'baseline', gap: 10, marginBottom: 6 },
  big: { ...fonts.display, fontSize: 48, lineHeight: 52, letterSpacing: -1.8, minWidth: 30, fontVariant: ['tabular-nums'] },
  word: { ...fonts.displayMedium, fontSize: 17, flexShrink: 1 },
  compactTop: { flexDirection: 'row', justifyContent: 'flex-end', marginBottom: 4 },
  notYet: { height: 30, paddingHorizontal: 12, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  notYetText: { fontSize: 13.5, fontWeight: '600' },
  hit: { height: THUMB + 26, justifyContent: 'flex-start', paddingTop: (THUMB - RAIL) / 2 },
  rail: { height: RAIL, borderRadius: RAIL / 2, marginHorizontal: THUMB / 2, overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, overflow: 'hidden', borderRadius: RAIL / 2 },
  thumb: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    borderWidth: 3,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  bubble: { position: 'absolute', top: -40, left: THUMB / 2 - 30, width: 60, alignItems: 'center' },
  bubbleInner: { minWidth: 46, height: 30, paddingHorizontal: 10, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  bubbleText: { ...fonts.displayBold, fontSize: 16, letterSpacing: -0.3, fontVariant: ['tabular-nums'] },
  ruler: { position: 'absolute', left: 0, right: 0, top: THUMB + 2, height: 22 },
  tickCol: { position: 'absolute', width: 24, alignItems: 'center' },
  tick: { width: 1.5, borderRadius: 1 },
  number: { fontSize: 11.5, fontWeight: '500', marginTop: 2 },
  numberOn: { fontWeight: '700' },
});
