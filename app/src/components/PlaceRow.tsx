// One place in a list: a soft category icon, the name, a line under it (where it is, or
// what you wrote, as a quote), and the score as a heat chip. Used by every list in the app.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/Text';
import { neighborhoodById } from '@/lib/neighborhoods';
import type { Place } from '@/lib/types';
import { categoryColor, fonts, usePalette } from '@/theme';

import { CategoryGlyph } from './Glyph';
import { ScoreChip } from './Signature';

type Props = {
  place: Place;
  onPress: () => void;
  /** A number shows as a score chip; text (like "9·8") as plain bold text. */
  trailing?: string | number | null;
  trailingAccent?: boolean;
  leading?: string | number;
  subtitle?: string;
  /** Your words: shown as a quote instead of the subtitle. */
  quote?: string;
  hollow?: boolean;
  /** A small control after the score (e.g. save to your list). */
  accessory?: ReactNode;
};

export function PlaceRow({ place, onPress, trailing, trailingAccent, leading, subtitle, quote, hollow, accessory }: Props) {
  const p = usePalette();
  const cat = categoryColor[place.category];
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && { backgroundColor: p.fill }]}>
      {leading !== undefined && <Text style={[styles.leading, { color: p.ink3 }]}>{leading}</Text>}
      <View style={[styles.glyph, hollow ? { borderColor: cat, borderWidth: 1.5, borderStyle: 'dashed' } : { backgroundColor: cat + '1F' }]}>
        <CategoryGlyph category={place.category} kind={place.kind} size={17} color={cat} />
      </View>
      <View style={styles.text}>
        <Text numberOfLines={1} style={[styles.name, { color: p.ink }]}>
          {place.name}
        </Text>
        {quote ? (
          <Text numberOfLines={2} style={[styles.quote, { color: p.ink2 }]}>
            “{quote}”
          </Text>
        ) : (
          <Text numberOfLines={1} style={[styles.sub, { color: p.ink2 }]}>
            {subtitle ?? neighborhoodById(place.neighborhoodId)?.name ?? ''}
          </Text>
        )}
      </View>
      {typeof trailing === 'number' ? (
        <ScoreChip score={trailing} />
      ) : trailing ? (
        <Text style={[styles.trailing, { color: trailingAccent ? p.accent : p.ink }]}>{trailing}</Text>
      ) : trailing === null ? (
        <ScoreChip score={null} />
      ) : null}
      {accessory}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 16, gap: 12, borderRadius: 14 },
  leading: { width: 18, textAlign: 'right', ...fonts.displayBold, fontSize: 15 },
  glyph: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1 },
  name: { fontSize: 16, fontWeight: '600', letterSpacing: -0.2 },
  sub: { fontSize: 13.5, marginTop: 1 },
  quote: { ...fonts.quote, fontSize: 14, lineHeight: 19, marginTop: 2 },
  trailing: { ...fonts.displayBold, fontSize: 15, minWidth: 28, textAlign: 'right' },
});
