// Your whole To try list, as a page of Home (Robert, Dec 9, 2026: "See all" on To try opens a
// page that's an extension of Home, not the map). Every place you saved, each with its cover
// (or its icon), what it is and where, and the friend who loved it most; ordered nearest,
// newest or by friends' picks. A place opens its card right here (PlaceSheet); "See them on the
// map" is at the bottom for when you want the map. Swipe back from anywhere on the page.
import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { useMemo, useState } from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/Glass';
import { CategoryGlyph, Icon } from '@/components/Glyph';
import { ScoreChip } from '@/components/Signature';
import { Text } from '@/components/Text';
import { usePlaceDetails } from '@/data/details';
import { useStore } from '@/data/store';
import { usePlaceSummary } from '@/data/summaries';
import { PlaceSheet, showPlace } from '@/features/home/PlaceSheet';
import { useLastKnownHere } from '@/features/location/useLastKnownHere';
import { openOnMap } from '@/features/map/openOnMap';
import { shortDate } from '@/lib/dates';
import { sortToTry, toTry, type TryItem, type TrySort } from '@/lib/home';
import { kindLabel } from '@/lib/kinds';
import { formatMiles } from '@/lib/list';
import { neighborhoodById } from '@/lib/neighborhoods';
import { cardModel } from '@/lib/placeCard';
import { count } from '@/lib/words';
import { categoryColor, categoryLabel, fonts, radius, usePalette } from '@/theme';

export default function ToTryPage() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const meId = useStore((s) => s.meId);
  const visits = useStore((s) => s.visits);
  const places = useStore((s) => s.places);
  const people = useStore((s) => s.people);
  const here = useLastKnownHere();
  const all = useMemo(() => toTry(meId, visits, places, people, here, Infinity), [meId, visits, places, people, here]);
  const [sort, setSort] = useState<TrySort>('near');
  const by: TrySort = sort === 'near' && !here ? 'new' : sort;
  const items = useMemo(() => sortToTry(all, by), [all, by]);
  const loved = all.filter((t) => t.friend).length;
  const details = usePlaceDetails(items.map((t) => ({ key: t.place.id, name: t.place.name, coord: t.place.coord, category: t.place.category })));

  const sorts: { key: TrySort; label: string }[] = [
    ...(here ? [{ key: 'near' as const, label: 'Nearest' }] : []),
    { key: 'new', label: 'Newest' },
    { key: 'friends', label: 'Friends’ picks' },
  ];
  const pick = (k: TrySort) => {
    if (k === by) return;
    if (Platform.OS !== 'web') Haptics.selectionAsync();
    setSort(k);
  };

  return (
    <>
      <Stack.Screen options={{ gestureEnabled: true, fullScreenGestureEnabled: true }} />
      <ScrollView style={{ backgroundColor: p.bg }} contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 48 }}>
        <View style={styles.top}>
          <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back to Home">
            <Glass style={styles.backGlass} intensity={60}>
              <Icon name="chevron-left" size={24} color={p.ink} />
            </Glass>
          </Pressable>
        </View>

        <View style={styles.head}>
          <Text style={[styles.title, { color: p.ink }]}>To try</Text>
          <Text style={[styles.sub, { color: p.ink2 }]}>
            {all.length ? [count(all.length, 'place'), loved ? `${loved} a friend loved` : null].filter(Boolean).join(' · ') : 'Nothing on your list yet.'}
          </Text>
        </View>

        {all.length > 1 && (
          <View style={styles.sorts} accessibilityRole="tablist">
            {sorts.map((s) => {
              const on = s.key === by;
              return (
                <Pressable
                  key={s.key}
                  onPress={() => pick(s.key)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  style={({ pressed }) => [styles.pill, on ? { backgroundColor: p.ink } : { borderColor: p.hairline, borderWidth: StyleSheet.hairlineWidth }, { opacity: pressed ? 0.7 : 1 }]}
                >
                  <Text style={[styles.pillText, { color: on ? p.bg : p.ink }]}>{s.label}</Text>
                </Pressable>
              );
            })}
          </View>
        )}

        {all.length === 0 ? (
          <Text style={[styles.empty, { color: p.ink2 }]}>Places you want to go land here. Tap Add to your list on any place, or on one a friend loves.</Text>
        ) : (
          <View style={styles.list}>
            {items.map((t, i) => (
              <TryRow key={t.place.id} t={t} poiId={details.get(t.place.id)?.poiId} first={i === 0} showAway={by === 'near'} />
            ))}
          </View>
        )}

        {all.length > 0 && (
          <Pressable onPress={() => openOnMap({ list: true })} hitSlop={8} style={styles.mapLink} accessibilityRole="button">
            <Icon name="map-outline" size={17} color={p.ink2} />
            <Text style={[styles.mapLinkText, { color: p.ink2 }]}>See them on the map</Text>
          </Pressable>
        )}
      </ScrollView>
      <PlaceSheet />
    </>
  );
}

/** One place: its cover (or icon), name, what and where, then the friend who loved it or when you saved it. */
function TryRow({ t, poiId, first, showAway }: { t: TryItem; poiId: string | undefined; first: boolean; showAway: boolean }) {
  const p = usePalette();
  const cover = cardModel(usePlaceSummary(poiId), { day: 0, minute: 0 }).cover;
  const c = categoryColor[t.place.category];
  const hood = neighborhoodById(t.place.neighborhoodId)?.name;
  const away = t.away !== null && showAway ? `${formatMiles(t.away)} away` : null;
  const saved = t.listedOn ? `Saved ${shortDate(t.listedOn)}` : null;
  return (
    <Pressable
      onPress={() => showPlace(t.place.id)}
      style={({ pressed }) => [styles.row, !first && { borderTopColor: p.hairline, borderTopWidth: StyleSheet.hairlineWidth }, { opacity: pressed ? 0.7 : 1 }]}
      accessibilityRole="button"
      accessibilityLabel={[t.place.name, hood, t.friend ? `${t.friend.name} gave it ${t.friend.score}` : null].filter(Boolean).join(', ')}
    >
      {cover ? (
        <View style={[styles.thumb, { backgroundColor: cover.tint ?? p.fill }]}>
          <Image source={{ uri: cover.url }} style={cover.fill ? StyleSheet.absoluteFill : styles.badge} resizeMode={cover.fill ? 'cover' : 'contain'} accessibilityLabel={cover.credit} />
        </View>
      ) : (
        <View style={[styles.thumb, styles.center, { backgroundColor: c + '1F' }]}>
          <CategoryGlyph category={t.place.category} kind={t.place.kind} size={24} color={c} />
        </View>
      )}
      <View style={styles.mid}>
        <Text style={[styles.name, { color: p.ink }]} numberOfLines={2}>
          {t.place.name}
        </Text>
        <Text style={[styles.meta, { color: p.ink2 }]} numberOfLines={1}>
          {[kindLabel(t.place.kind, t.place.category, categoryLabel), hood].filter(Boolean).join(' · ')}
        </Text>
        <View style={styles.foot}>
          {t.friend && (
            <>
              <ScoreChip score={t.friend.score} size="sm" />
              <Text style={[styles.footText, { color: p.ink2 }]} numberOfLines={1}>
                {t.friend.name}
              </Text>
            </>
          )}
          <Text style={[styles.footText, { color: p.ink3 }]} numberOfLines={1}>
            {[t.friend ? null : saved, away].filter(Boolean).join(' · ') || (t.friend ? '' : 'On your list')}
          </Text>
        </View>
        {cover && (
          <Text style={[styles.credit, { color: p.ink3 }]} numberOfLines={1}>
            {cover.credit}
          </Text>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 14 },
  backGlass: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  head: { paddingHorizontal: 20, marginTop: 18 },
  title: { ...fonts.display, fontSize: 40, lineHeight: 44, letterSpacing: -1.3 },
  sub: { fontSize: 15, marginTop: 6 },
  sorts: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, marginTop: 18, marginBottom: 6 },
  pill: { height: 34, paddingHorizontal: 14, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  pillText: { fontSize: 14.5 },
  list: { marginTop: 8, marginHorizontal: 20 },
  row: { flexDirection: 'row', gap: 14, paddingVertical: 14 },
  thumb: { width: 76, height: 76, borderRadius: radius.md, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  center: { alignItems: 'center', justifyContent: 'center' },
  badge: { width: 60, height: 44 },
  mid: { flex: 1, justifyContent: 'center' },
  name: { ...fonts.display, fontSize: 20, lineHeight: 24, letterSpacing: -0.4 },
  meta: { fontSize: 14, marginTop: 2 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 7 },
  footText: { fontSize: 13.5, flexShrink: 1 },
  credit: { fontSize: 11, marginTop: 5 },
  empty: { paddingHorizontal: 20, marginTop: 18, fontSize: 15, lineHeight: 21 },
  mapLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginTop: 26, paddingVertical: 10 },
  mapLinkText: { fontSize: 15, textDecorationLine: 'underline' },
});
