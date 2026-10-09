// While adding: the real places around your finger, named on the map so you
// can tap one. Quiet until picked, then accent.
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/Text';
import { CategoryGlyph } from '@/components/Glyph';
import type { Poi } from '@/lib/poi';
import { categoryColor, type Palette } from '@/theme';

export const GHOST_WIDTH = 124;
export const GHOST_DOT = 22;

export const GhostMarker = memo(function GhostMarker({
  poi,
  palette,
  picked,
  showLabel = true,
}: {
  poi: Poi;
  palette: Palette;
  picked: boolean;
  showLabel?: boolean;
}) {
  const c = categoryColor[poi.category];
  return (
    <View style={styles.root} pointerEvents="box-none">
      <View
        style={[
          styles.dot,
          picked
            ? { backgroundColor: palette.accent, borderColor: palette.halo }
            : { backgroundColor: palette.glassStrong, borderColor: c },
        ]}
      >
        <CategoryGlyph category={poi.category} kind={poi.kind} size={12} color={picked ? '#FFFFFF' : c} />
      </View>
      {(showLabel || picked) && (
        <Text
          numberOfLines={1}
          style={[styles.label, { color: picked ? palette.accent : palette.ink2, textShadowColor: palette.halo }]}
        >
          {poi.name}
        </Text>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  root: { width: GHOST_WIDTH, alignItems: 'center' },
  dot: {
    width: GHOST_DOT,
    height: GHOST_DOT,
    borderRadius: GHOST_DOT / 2,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    marginTop: 2,
    fontSize: 11.5,
    fontWeight: '600',
    textShadowRadius: 3,
    textShadowOffset: { width: 0, height: 0 },
  },
});
