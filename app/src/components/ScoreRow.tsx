// The 0–10 score as one scrubbable row: tap a number or drag across it.
// A haptic tick on every step, and a word answers back ("9 · obsessed").
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Platform, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { heat } from '@/lib/heat';
import { scoreWord } from '@/lib/score';
import { fonts, radius, usePalette } from '@/theme';

type Props = {
  /** undefined = not chosen yet; null = "Not yet" (want to go). */
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  /** Show the "Not yet" cell (want to go). */
  allowNotYet?: boolean;
  compact?: boolean;
};

const tick = () => {
  if (Platform.OS !== 'web') Haptics.selectionAsync();
};

export function ScoreRow({ value, onChange, allowNotYet = false, compact = false }: Props) {
  const p = usePalette();
  const cells: (number | null)[] = allowNotYet ? [null, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const [width, setWidth] = useState(0);
  // "Not yet" is wider than a digit cell.
  const notYetUnits = allowNotYet ? 2.2 : 0;
  const unit = width / (11 + notYetUnits);

  const at = (x: number): number | null => {
    if (allowNotYet && x < unit * notYetUnits) return null;
    const i = Math.floor((x - unit * notYetUnits) / unit);
    return Math.max(0, Math.min(10, i));
  };
  // Tick once per step: only report values that differ from the current one.
  const pick = (x: number, force = false) => {
    const v = at(x);
    if (force || v !== value) {
      tick();
      onChange(v);
    }
  };

  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-3, 3])
    .failOffsetY([-14, 14])
    .onBegin((e) => pick(e.x))
    .onUpdate((e) => pick(e.x));
  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd((e) => pick(e.x, true));

  const showNumber = value !== null && value !== undefined;
  // The picked number lights up in its map color (lib/heat.ts), so scoring teaches the map.
  const h = showNumber ? heat(value) : null;
  return (
    <View>
      {!compact && (
        <View style={styles.readout}>
          <Text style={[styles.big, { color: h && value != null ? (value >= 6 || value === 4 ? h.fill : h.edge) : p.ink3 }]}>{showNumber ? value : '–'}</Text>
          <Text style={[styles.word, { color: showNumber ? p.ink2 : p.ink3 }]}>{value === undefined ? 'how was it?' : value === null ? 'not yet · save for later' : scoreWord(value)}</Text>
        </View>
      )}
      <GestureDetector gesture={Gesture.Exclusive(pan, tap)}>
        <View
          onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
          style={[styles.row, { backgroundColor: p.fill, borderColor: p.hairline }]}
        >
          {cells.map((c) => {
            const active = c === value;
            const filled = showNumber && c !== null && c <= value;
            return (
              <View
                key={c ?? 'nope'}
                style={[
                  styles.cell,
                  { flex: c === null ? notYetUnits : 1 },
                  filled && h && { backgroundColor: active ? h.fill : h.fill + '40' },
                  active && c === null && { backgroundColor: p.ink },
                ]}
              >
                <Text
                  style={[
                    c === null ? styles.notYet : styles.digit,
                    { color: active ? (c === null ? p.bg : (h?.ink ?? p.accentInk)) : p.ink2 },
                  ]}
                >
                  {c === null ? 'Not yet' : c}
                </Text>
              </View>
            );
          })}
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  readout: { flexDirection: 'row', alignItems: 'baseline', gap: 10, marginBottom: 8 },
  big: { fontFamily: fonts.display, fontSize: 44, lineHeight: 48, letterSpacing: -1.5 },
  word: { fontFamily: fonts.displayMedium, fontSize: 17 },
  row: {
    flexDirection: 'row',
    height: 44,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    padding: 3,
  },
  cell: { alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  digit: { fontSize: 15, fontWeight: '700' },
  notYet: { fontSize: 12.5, fontWeight: '700' },
});
