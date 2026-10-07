import { Pressable, StyleSheet, Text, View } from 'react-native';

import { neighborhoodById } from '@/lib/neighborhoods';
import type { Place } from '@/lib/types';
import { categoryColor, fonts, usePalette } from '@/theme';

import { CategoryGlyph } from './Glyph';

type Props = {
  place: Place;
  onPress: () => void;
  /** Right-hand number (score or rank). */
  trailing?: string | number | null;
  trailingAccent?: boolean;
  leading?: string | number;
  subtitle?: string;
  hollow?: boolean;
};

export function PlaceRow({ place, onPress, trailing, trailingAccent, leading, subtitle, hollow }: Props) {
  const p = usePalette();
  const cat = categoryColor[place.category];
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && { backgroundColor: p.fill }]}>
      {leading !== undefined && <Text style={[styles.leading, { color: p.ink3 }]}>{leading}</Text>}
      <View
        style={[
          styles.glyph,
          hollow
            ? { borderColor: cat, borderWidth: 1.5, borderStyle: 'dashed', backgroundColor: 'transparent' }
            : { backgroundColor: cat },
        ]}
      >
        <CategoryGlyph category={place.category} kind={place.kind} size={17} color={hollow ? cat : '#FFFFFF'} />
      </View>
      <View style={styles.text}>
        <Text numberOfLines={1} style={[styles.name, { color: p.ink }]}>
          {place.name}
        </Text>
        <Text numberOfLines={1} style={[styles.sub, { color: p.ink2 }]}>
          {subtitle ?? neighborhoodById(place.neighborhoodId)?.name ?? ''}
        </Text>
      </View>
      {trailing !== undefined && trailing !== null && (
        <Text style={[styles.trailing, { color: trailingAccent ? p.accent : p.ink }]}>{trailing}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, paddingHorizontal: 16, gap: 12, borderRadius: 14 },
  leading: { width: 18, textAlign: 'right', fontFamily: fonts.displayBold, fontSize: 15 },
  glyph: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1 },
  name: { fontSize: 16, fontWeight: '700', letterSpacing: -0.2 },
  sub: { fontSize: 13, marginTop: 1 },
  trailing: { fontFamily: fonts.display, fontSize: 22, letterSpacing: -0.5, minWidth: 28, textAlign: 'right' },
});
