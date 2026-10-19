// A place drawn like a native POI: a glass-rimmed category glyph with the name
// beneath it in a haloed label. Never a teardrop pin.
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/Text';
import { CategoryGlyph } from '@/components/Glyph';
import type { MapItem } from '@/lib/lens';
import { heat, luminance } from '@/lib/heat';
import { formatScore } from '@/lib/score';
import { categoryColor, fonts, personColors, type Palette } from '@/theme';

export const MARKER_WIDTH = 132;
const LABEL_H = 30;
/**
 * iPhone (`centered`): every marker is this exact box, whatever its size at this zoom. Apple
 * Maps sizes a marker's frame once, so a pin that shrinks as you zoom out slid off its spot;
 * a fixed box with the circle drawn at its exact middle can't. Fits the largest circle (42).
 */
const CENTERED_H = 44 + LABEL_H * 2;

/** Diameter in px; `scale` shrinks pins as you zoom out (lib/score pinScale). */
export function markerSize(item: MapItem, selected = false, scale = 1): number {
  const base = (() => {
    switch (item.role) {
      case 'both':
        return 34;
      case 'context':
        return 18;
      case 'rank':
        return 30;
      default: {
        // Loved places run a little bigger; the ones you didn't like shrink back.
        const sc = item.myScore ?? 6;
        return sc >= 9 ? 31 : sc <= 3 ? 23 : 27;
      }
    }
  })();
  return Math.max(9, Math.round((selected ? base * 1.22 : base) * scale));
}

/**
 * Every pin carries its category icon, never a bare circle (Robert, Oct 12, 2026: "icons on
 * the map, not just circles"). Only a pin squeezed below this would drop it, and at the
 * smallest zoom (lib/score PIN_MIN_SCALE) none gets that small.
 */
const MIN_ICON = 11;

/**
 * Where the coordinate sits inside the marker view (center of the circle), for the web map.
 * iPhone uses `centered` instead (see CENTERED_H): a fixed box with the circle at its exact
 * middle, anchored at the center.
 */
export function markerAnchor(item: MapItem, selected = false, scale = 1) {
  const s = markerSize(item, selected, scale);
  return { x: 0.5, y: s / 2 / (s + LABEL_H) };
}

type Props = {
  item: MapItem;
  palette: Palette;
  showLabel: boolean;
  selected?: boolean;
  ownerColor?: string;
  /** 1 close in; smaller as you zoom out. */
  scale?: number;
  /** iPhone: a fixed box with the circle at its exact center, so the pin stays on its spot. */
  centered?: boolean;
};

export const PlaceMarker = memo(function PlaceMarker({ item, palette, showLabel, selected, ownerColor, scale = 1, centered = false }: Props) {
  const size = markerSize(item, selected, scale);
  const dot = size < MIN_ICON;
  const cat = categoryColor[item.place.category];

  let fill = cat;
  let glyph = '#FFFFFF';
  let border = palette.halo;
  let borderWidth = 2;
  let borderStyle: 'solid' | 'dashed' = 'solid';
  switch (item.role) {
    case 'mine': {
      if (item.myScore === null) {
        // Auto-pinned, waiting for your score.
        fill = palette.glassStrong;
        glyph = palette.accent;
        border = palette.accent;
        borderWidth = 2.5;
        break;
      }
      // Your map: color is your score as temperature (lib/heat.ts); the glyph still says the category.
      const h = heat(item.myScore);
      fill = h.fill;
      glyph = h.ink;
      // Pale (cold) markers get a tinted edge so they stay findable on a light map.
      border = (item.myScore ?? 5) <= 5 ? h.edge : palette.halo;
      break;
    }
    case 'want':
      // On your list, not been yet: a light grey pin, no temperature (Robert, Oct 19, 2026).
      fill = palette.unvisited;
      glyph = palette.unvisitedInk;
      border = palette.halo;
      break;
    case 'both':
    case 'theirs': {
      // A friend's map: color is their score. Places you both went wear an ink ring.
      if (item.theirScore === null) {
        fill = ownerColor ?? personColors[0];
        // A friend who picked white (or another pale color) gets an ink glyph and edge.
        if (luminance(fill) > 0.45) {
          glyph = palette.ink;
          border = palette.ink3;
        }
      } else {
        const h = heat(item.theirScore);
        fill = h.fill;
        glyph = h.ink;
        border = item.theirScore <= 5 ? h.edge : palette.halo;
      }
      if (item.role === 'both') {
        border = palette.ink;
        borderWidth = 2.5;
      }
      break;
    }
    case 'context':
      fill = palette.glassStrong;
      border = palette.ink3;
      borderWidth = 1.5;
      break;
  }
  const score =
    item.role === 'both' && item.myScore !== null && item.theirScore !== null
      ? `${formatScore(item.myScore)}·${formatScore(item.theirScore)}`
      : item.role === 'theirs'
        ? item.theirScore !== null ? formatScore(item.theirScore) : ''
        : item.role === 'mine' && item.myScore === null
          ? '?'
          : item.myScore !== null ? formatScore(item.myScore) : '';

  return (
    // collapsable={false}: React Native would otherwise flatten this invisible box away, and Apple
    // Maps would size the marker from the circle inside it, drawing the pin off its spot
    // (react-native-maps #5965). The box must stay a real, constant-size view.
    <View style={[styles.root, { height: centered ? CENTERED_H : size + LABEL_H }]} pointerEvents="box-none" collapsable={false}>
      <View
        style={[
          styles.circle,
          centered && { position: 'absolute', top: (CENTERED_H - size) / 2, left: (MARKER_WIDTH - size) / 2 },
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: fill,
            borderColor: border,
            borderWidth: dot ? Math.min(borderWidth, 1.5) : borderWidth,
            borderStyle,
            shadowColor: '#000',
            shadowOpacity: item.role === 'context' ? 0 : item.role === 'both' ? 0.35 : 0.25,
            shadowRadius: item.role === 'both' ? 8 : dot ? 2 : 4,
          },
        ]}
      >
        {!dot && <CategoryGlyph category={item.place.category} kind={item.place.kind} size={Math.max(8, size * (size < 22 ? 0.62 : 0.5))} color={item.role === 'context' ? palette.ink3 : glyph} />}
        {item.rank !== undefined && item.rank <= 10 && !dot && (
          <View style={[styles.rank, { backgroundColor: palette.ink, borderColor: palette.halo }]}>
            <Text style={[styles.rankText, { color: palette.bg }]}>{item.rank}</Text>
          </View>
        )}
      </View>
      {showLabel && item.role !== 'context' && (
        <Text
          numberOfLines={1}
          style={[
            styles.label,
            centered && { position: 'absolute', top: CENTERED_H / 2 + size / 2 + 3, left: 0, width: MARKER_WIDTH, marginTop: 0, textAlign: 'center' },
            {
              color: palette.ink,
              textShadowColor: palette.halo,
            },
          ]}
        >
          {item.place.name}
          {score !== '' && <Text style={[styles.score, { color: palette.ink2 }]}>{'  '}{score}</Text>}
        </Text>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  root: { width: MARKER_WIDTH, alignItems: 'center' },
  circle: {
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  label: {
    marginTop: 3,
    maxWidth: MARKER_WIDTH,
    fontSize: 12.5,
    fontWeight: '600',
    letterSpacing: -0.1,
    textShadowRadius: 3,
    textShadowOffset: { width: 0, height: 0 },
  },
  score: { ...fonts.displayMedium, fontSize: 12 },
  rank: {
    position: 'absolute',
    top: -5,
    left: -6,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  rankText: { fontSize: 10, fontWeight: '600' },
});
