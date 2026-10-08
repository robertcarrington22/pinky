// Zoomed out: one frosted bubble per borough, neighborhood or micro-neighborhood (by
// zoom) with your count and the category icons that define it there. It sits just above
// the neighborhood's name, which the map itself draws (components/map/style.ts), so the
// name is never repeated.
import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { CategoryGlyph } from '@/components/Glyph';
import { bubbleSize, type MergedBubble as Bubble } from '@/lib/bubbles';
import { categoryColor, fonts, type Palette } from '@/theme';

export const BUBBLE_BOX = 120;
/** Clear space between the bubble and the name under it. */
const ABOVE_NAME = 2;
const ICONS = 12;

/** The view's exact size, so it can hang from the point without measuring. */
export function bubbleBox(count: number): { width: number; height: number } {
  return { width: BUBBLE_BOX, height: ICONS + bubbleSize(count) + ABOVE_NAME };
}

/** Anchored at its bottom center: the point is the neighborhood's name, the bubble floats over it. */
export function bubbleAnchor(_b: Bubble) {
  return { x: 0.5, y: 1 };
}

export const NeighborhoodBubble = memo(function NeighborhoodBubble({ bubble, palette }: { bubble: Bubble; palette: Palette }) {
  const size = bubbleSize(bubble.count);
  const icons = bubble.topCategories;
  return (
    <View style={styles.root} pointerEvents="box-none">
      <View style={[styles.icons, { width: size }]}>
        {icons.map((c, i) => (
          <View
            key={c}
            style={[
              styles.icon,
              { backgroundColor: categoryColor[c], borderColor: palette.halo, marginLeft: i === 0 ? 0 : -6, zIndex: icons.length - i },
            ]}
          >
            <CategoryGlyph category={c} size={11} color="#FFFFFF" />
          </View>
        ))}
      </View>
      <View
        style={[
          styles.bubble,
          { width: size, height: size, borderRadius: size / 2, backgroundColor: palette.glassStrong, borderColor: palette.hairline },
        ]}
      >
        <Text style={[styles.count, { color: palette.ink, fontSize: 13 + Math.min(8, size / 8) }]}>{bubble.count}</Text>
        {bubble.highlightCount > 0 && (
          <View style={[styles.highlight, { backgroundColor: palette.accent, borderColor: palette.halo }]}>
            <Text style={[styles.highlightText, { color: palette.accentInk }]}>{bubble.highlightCount}</Text>
          </View>
        )}
      </View>
      <View style={{ height: ABOVE_NAME }} />
    </View>
  );
});

const styles = StyleSheet.create({
  root: { width: BUBBLE_BOX, alignItems: 'center' },
  icons: { height: ICONS, flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', zIndex: 2 },
  icon: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: -9,
  },
  bubble: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  count: { ...fonts.displayBold, letterSpacing: -0.3 },
  highlight: {
    position: 'absolute',
    right: -4,
    bottom: -2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  highlightText: { fontSize: 10.5, fontWeight: '600' },
});
