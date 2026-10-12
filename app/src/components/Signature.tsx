// The three small things that make Places look like Places, used the same way on every
// screen: a score as a heat-colored chip, a date set like a postmark, and your own words
// as a quote. Everything around them stays plain.
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';

import { Text } from '@/components/Text';
import { heat } from '@/lib/heat';
import { formatScore } from '@/lib/score';
import { fonts, usePalette } from '@/theme';

/** A score, in its temperature. `null` is "not scored yet". */
export function ScoreChip({ score, size = 'md' }: { score: number | null; size?: 'sm' | 'md' | 'lg' }) {
  const p = usePalette();
  const h = score !== null ? heat(score) : null;
  const s = SIZES[size];
  return (
    <View
      style={[
        styles.chip,
        { height: s.h, minWidth: s.h + 6, borderRadius: s.h / 2, paddingHorizontal: s.pad },
        h ? { backgroundColor: h.fill } : { borderWidth: 1.5, borderColor: p.ink3, borderStyle: 'dashed' },
      ]}
    >
      <Text style={[styles.chipText, { fontSize: s.font, color: h ? h.ink : p.ink3 }]}>{score !== null ? formatScore(score) : '?'}</Text>
    </View>
  );
}

const SIZES = {
  sm: { h: 20, pad: 6, font: 12 },
  md: { h: 24, pad: 8, font: 13.5 },
  lg: { h: 34, pad: 11, font: 19 },
} as const;

/** "OCT 3", "LAST WEEK": small, tracked, quiet. */
export function Postmark({ children, tone }: { children: ReactNode; tone?: 'accent' }) {
  const p = usePalette();
  return <Text style={[styles.postmark, { color: tone === 'accent' ? p.accent : p.ink3 }]}>{(Array.isArray(children) ? children.join('') : String(children)).toUpperCase()}</Text>;
}

/** Your words, set apart. */
export function Quote({ children, style, lines }: { children: ReactNode; style?: StyleProp<TextStyle>; lines?: number }) {
  const p = usePalette();
  return (
    <Text numberOfLines={lines} style={[styles.quote, { color: p.ink }, style]}>
      “{children}”
    </Text>
  );
}

const styles = StyleSheet.create({
  chip: { alignItems: 'center', justifyContent: 'center' },
  chipText: { ...fonts.displayBold, letterSpacing: -0.2 },
  postmark: { fontSize: 10.5, fontWeight: '600', letterSpacing: 1.1 },
  quote: { ...fonts.quote, fontSize: 16, lineHeight: 23 },
});
