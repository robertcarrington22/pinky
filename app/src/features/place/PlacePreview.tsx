// A place from search that isn't on your map yet (Robert, Oct 22, 2026: the search card "should
// look more like when you press on a card on Home"). The place card's top half: the name, what it
// is and where, the address, hours and facts, Website · Instagram · Call. Then the two things
// you'd do: you've been (slide to score) or you want to go (Add to your list). Either one puts it
// on your map and opens its full card. A place you already have never lands here: search opens
// your card instead (lib/poi samePlace).
import * as Haptics from 'expo-haptics';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { CloseButton } from '@/components/CloseButton';
import { Icon } from '@/components/Glyph';
import { ScoreRow } from '@/components/ScoreRow';
import { Text } from '@/components/Text';
import { usePlaceDetails } from '@/data/details';
import { api } from '@/data/store';
import { Facts } from '@/features/place/PlaceCard';
import { Links } from '@/features/place/Links';
import { kindLabel } from '@/lib/kinds';
import { neighborhoodAt } from '@/lib/neighborhoods';
import type { Poi } from '@/lib/poi';
import { categoryLabel, fonts, radius, usePalette } from '@/theme';

import { SectionLabel } from '../sheet/ui';

export function PlacePreview({ poi, onClose, onPinned }: { poi: Poi; onClose: () => void; onPinned: (placeId: string) => void }) {
  const p = usePalette();
  const details = usePlaceDetails([
    { key: poi.id, name: poi.name, coord: poi.coord, category: poi.category, poiId: poi.id.startsWith('fsq:') ? poi.id : undefined },
  ]).get(poi.id);
  const hood = neighborhoodAt(poi.coord);

  const pin = (score: number | null) => {
    const id = api.pinPlace({ name: poi.name, category: poi.category, kind: poi.kind, coord: poi.coord, address: poi.address, score, poiId: poi.id });
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onPinned(id);
  };

  return (
    <View>
      <View style={styles.head}>
        <View style={styles.headTop}>
          <Animated.Text entering={FadeInDown.duration(300)} style={[styles.name, { color: p.ink }]} numberOfLines={3}>
            {poi.name}
          </Animated.Text>
          <CloseButton onPress={onClose} />
        </View>
        <Text style={[styles.kind, { color: p.ink }]} numberOfLines={2}>
          {details?.detail ?? kindLabel(poi.kind, poi.category, categoryLabel)}
          {hood ? <Text style={{ color: p.ink2 }}>{` · ${hood.name}`}</Text> : null}
        </Text>
        {poi.address ? <Text style={[styles.address, { color: p.ink3 }]}>{poi.address}</Text> : null}
        <Facts details={details} />
        <Links place={{ id: poi.id, name: poi.name, coord: poi.coord }} details={details} variant="rows" />
      </View>

      <SectionLabel>Been?</SectionLabel>
      <View style={styles.block}>
        {/* A slide, not a tap: scoring puts it on your map. */}
        <ScoreRow value={undefined} tapToScore={false} onCommit={(v) => v !== null && pin(v)} />
      </View>

      <Pressable
        onPress={() => pin(null)}
        style={({ pressed }) => [styles.toList, { borderColor: p.hairline, opacity: pressed ? 0.6 : 1 }]}
        accessibilityRole="button"
        accessibilityLabel="Add to your list, haven't been yet"
      >
        <Icon name="bookmark-plus-outline" size={20} color={p.ink} />
        <Text style={[styles.toListText, { color: p.ink }]}>Add to your list</Text>
        <Text style={[styles.toListSub, { color: p.ink3 }]}>Haven’t been yet</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: 18, paddingTop: 2 },
  headTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  name: { ...fonts.display, flex: 1, fontSize: 36, lineHeight: 39, letterSpacing: -1.1 },
  kind: { fontSize: 17.5, lineHeight: 23, marginTop: 4 },
  address: { fontSize: 14, marginTop: 4 },
  block: { paddingHorizontal: 16, marginTop: 4 },
  toList: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginTop: 18, paddingHorizontal: 14, height: 48, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  toListText: { fontSize: 15.5, flex: 1 },
  toListSub: { fontSize: 13 },
});
