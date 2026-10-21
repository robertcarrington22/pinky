// The first time you land on the map: a short guide to what you can do, one card at a time,
// floating over the map. Press and hold first (with a ring that fills like a held finger),
// then tapping a pin, asking for exactly what you want, and a friend's map. Next / Skip.
// You see it once (Robert, Oct 12, 2026): it's retired the moment it first shows, and stays
// up for that visit until you finish, skip, or press and hold for real.
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeInDown, FadeOut, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

import { Glass } from '@/components/Glass';
import { Icon, type IconName } from '@/components/Glyph';
import { Text } from '@/components/Text';
import { PLUS_ON } from '@/data/plus';
import { storage } from '@/data/storage';
import { fonts, radius, usePalette } from '@/theme';

const KEY = 'places.mapGuide';

/** Whether to show the guide, and `done()` to retire it for good. */
export function useMapGuide(): { show: boolean; done: () => void } {
  const [show, setShow] = useState(() => storage.get(KEY) !== '1');
  const done = useCallback(() => {
    storage.set(KEY, '1');
    setShow(false);
  }, []);
  return { show, done };
}

type Card = { icon: IconName | 'hold'; title: string; body: string };
const CARDS: Card[] = [
  { icon: 'hold', title: 'Press and hold anywhere', body: 'to pin a place you’ve been. Pick it from what’s there, slide a score, say a word.' },
  { icon: 'map-marker-outline', title: 'Tap a pin', body: 'for your score, your notes and photos, and which friends went. Scores are never locked in.' },
  PLUS_ON
    ? { icon: 'creation', title: 'Ask for exactly what you want', body: '“Italian in the West Village, $75 a person.” The search plans it, with real prices.' }
    : { icon: 'magnify', title: 'Search the way you think', body: '“Ramen East Village open late” or “pizza Priya”: yours first, then friends’, then the city.' },
  { icon: 'account-multiple-outline', title: 'Compare places with a friend', body: 'Open a friend and tap their map. The places you both love wear a ring.' },
];

const RING = 34;

/** A finger held down: the dot swells to fill the ring, holds, lets go. */
function HoldRing() {
  const p = usePalette();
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
    <Animated.View style={[styles.ring, { borderColor: p.ink }, ring]}>
      <Animated.View style={[styles.ringDot, { backgroundColor: p.ink }, dot]} />
    </Animated.View>
  );
}

export function MapGuide({ bottom, onDone }: { bottom: number; onDone: () => void }) {
  const p = usePalette();
  const [i, setI] = useState(0);
  // Seen once is enough: the next launch won't show it again.
  useEffect(() => {
    storage.set(KEY, '1');
  }, []);
  const card = CARDS[i];
  const last = i === CARDS.length - 1;

  return (
    <Animated.View entering={FadeIn.delay(500).duration(400)} exiting={FadeOut.duration(200)} style={[styles.wrap, { bottom }]} pointerEvents="box-none">
      <Glass style={styles.card} intensity={85} strong>
        <Animated.View key={i} entering={FadeInDown.duration(260)} style={styles.content}>
          <View style={styles.iconBox}>{card.icon === 'hold' ? <HoldRing /> : <Icon name={card.icon} size={26} color={p.ink} />}</View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: p.ink }]}>{card.title}</Text>
            <Text style={[styles.body, { color: p.ink2 }]}>{card.body}</Text>
          </View>
        </Animated.View>
        <View style={styles.footer}>
          <View style={styles.dots}>
            {CARDS.map((_, j) => (
              <View key={j} style={[styles.dot, { backgroundColor: j === i ? p.ink : p.hairline }]} />
            ))}
          </View>
          {!last && (
            <Pressable onPress={onDone} hitSlop={10} accessibilityRole="button">
              <Text style={[styles.skip, { color: p.ink2 }]}>Skip</Text>
            </Pressable>
          )}
          <Pressable
            onPress={() => (last ? onDone() : setI(i + 1))}
            accessibilityRole="button"
            style={({ pressed }) => [styles.next, { backgroundColor: p.ink, transform: [{ scale: pressed ? 0.96 : 1 }] }]}
          >
            <Text style={[styles.nextText, { color: p.bg }]}>{last ? 'Got it' : 'Next'}</Text>
          </Pressable>
        </View>
      </Glass>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12 },
  card: { borderRadius: radius.lg, padding: 18 },
  content: { flexDirection: 'row', gap: 14, alignItems: 'flex-start' },
  iconBox: { width: RING + 4, height: RING + 4, alignItems: 'center', justifyContent: 'center' },
  ring: { width: RING, height: RING, borderRadius: RING / 2, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  ringDot: { width: RING - 9, height: RING - 9, borderRadius: (RING - 9) / 2 },
  title: { ...fonts.display, fontSize: 22, lineHeight: 26, letterSpacing: -0.5 },
  body: { fontSize: 15, lineHeight: 21, marginTop: 4 },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 16 },
  dots: { flex: 1, flexDirection: 'row', gap: 6 },
  dot: { width: 18, height: 3, borderRadius: 2 },
  skip: { fontSize: 15, textDecorationLine: 'underline' },
  next: { height: 40, paddingHorizontal: 20, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  nextText: { fontSize: 15.5 },
});
