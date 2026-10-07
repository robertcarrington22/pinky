// Zoomed out: one frosted bubble per borough, neighborhood or micro-neighborhood
// (by zoom) with your count and the category icons that define it there.
import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { CategoryGlyph } from '@/components/Glyph';
import { bubbleSize, type MergedBubble as Bubble } from '@/lib/bubbles';
import { categoryColor, fonts, type Palette } from '@/theme';

export const BUBBLE_BOX = 150;

export function bubbleAnchor(b: Bubble) {
  if (b.count === 0) return { x: 0.5, y: 0.5 };
  const s = bubbleSize(b.count);
  const total = s + 14 + 22;
  return { x: 0.5, y: (14 + s / 2) / total };
}

export const NeighborhoodBubble = memo(function NeighborhoodBubble({
  bubble,
  palette,
}: {
  bubble: Bubble;
  palette: Palette;
}) {
  const size = bubbleSize(bubble.count);
  const name = bubble.label;
  const icons = bubble.topCategories;
  // A neighborhood you haven't been to yet: just its name, quietly.
  if (bubble.count === 0) {
    return (
      <View style={styles.root} pointerEvents="box-none">
        <Text numberOfLines={2} style={[styles.quiet, { color: palette.ink3, textShadowColor: palette.halo }]}>
          {name}
        </Text>
      </View>
    );
  }
  return (
    <View style={styles.root} pointerEvents="box-none">
      <View style={[styles.icons, { width: size }]}>
        {icons.map((c, i) => (
          <View
            key={c}
            style={[
              styles.icon,
              {
                backgroundColor: categoryColor[c],
                borderColor: palette.halo,
                marginLeft: i === 0 ? 0 : -7,
                zIndex: icons.length - i,
              },
            ]}
          >
            <CategoryGlyph category={c} size={13} color="#FFFFFF" />
          </View>
        ))}
      </View>
      <View
        style={[
          styles.bubble,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: palette.glassStrong,
            borderColor: palette.hairline,
          },
        ]}
      >
        <Text style={[styles.count, { color: palette.ink, fontSize: 15 + Math.min(10, size / 7) }]}>{bubble.count}</Text>
        {bubble.highlightCount > 0 && (
          <View style={[styles.highlight, { backgroundColor: palette.accent, borderColor: palette.halo }]}>
            <Text style={[styles.highlightText, { color: palette.accentInk }]}>{bubble.highlightCount}</Text>
          </View>
        )}
      </View>
      <Text numberOfLines={1} style={[styles.name, { color: palette.ink, textShadowColor: palette.halo }]}>
        {name}
      </Text>
    </View>
  );
});

const styles = StyleSheet.create({
  root: { width: BUBBLE_BOX, alignItems: 'center' },
  icons: { height: 14, flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', zIndex: 2 },
  icon: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: -10,
  },
  bubble: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  count: { ...fonts.display, letterSpacing: -0.5 },
  highlight: {
    position: 'absolute',
    right: -4,
    bottom: -2,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  highlightText: { fontSize: 11, fontWeight: '600' },
  // Neighborhood names in mono caps: the map's signature.
  name: {
    ...fonts.mono,
    marginTop: 4,
    height: 16,
    fontSize: 11,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    textShadowRadius: 3,
    textShadowOffset: { width: 0, height: 0 },
  },
  quiet: {
    ...fonts.mono,
    maxWidth: 130,
    textAlign: 'center',
    fontSize: 10.5,
    lineHeight: 13,
    letterSpacing: 0.3,
    textTransform: 'uppercase',
    textShadowRadius: 3,
    textShadowOffset: { width: 0, height: 0 },
  },
});
