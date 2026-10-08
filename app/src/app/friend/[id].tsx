// A friend: how your maps meet, what they love that you haven't tried, and where you
// both went. "See their map" lays their map over yours on the Map tab.
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Glyph';
import { PlaceRow } from '@/components/PlaceRow';
import { useStore } from '@/data/store';
import { openOnMap } from '@/features/map/openOnMap';
import { Empty, PillButton, SectionLabel } from '@/features/sheet/ui';
import { scoresFor } from '@/lib/lens';
import { neighborhoodById } from '@/lib/neighborhoods';
import { overlap } from '@/lib/taste';
import { fonts, usePalette } from '@/theme';

export default function Friend() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const meId = useStore((s) => s.meId);
  const people = useStore((s) => s.people);
  const places = useStore((s) => s.places);
  const visits = useStore((s) => s.visits);
  const person = people.find((x) => x.id === id);

  const view = useMemo(() => {
    const mine = new Map(visits.filter((v) => v.userId === meId).map((v) => [v.placeId, v]));
    const theirs = visits.filter((v) => v.userId === id && v.status === 'been' && v.score !== null && places.has(v.placeId));
    const loves = theirs.filter((v) => (v.score ?? 0) >= 8 && mine.get(v.placeId)?.status !== 'been').sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    const both = theirs
      .filter((v) => mine.get(v.placeId)?.status === 'been')
      .map((v) => ({ v, my: mine.get(v.placeId)!.score }))
      .sort((a, b) => (b.my ?? 0) + (b.v.score ?? 0) - ((a.my ?? 0) + (a.v.score ?? 0)));
    return { o: overlap(scoresFor(meId, visits), scoresFor(id, visits)), loves, both, count: theirs.length };
  }, [visits, places, meId, id]);

  if (!person) return null;
  const showOnMap = (placeId?: string) =>
    openOnMap(placeId ? { person: person.id, place: placeId } : { person: person.id });

  return (
    <ScrollView style={{ backgroundColor: p.bg }} contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 32 }}>
      <Pressable onPress={() => router.back()} hitSlop={12} style={styles.back} accessibilityLabel="Back">
        <Icon name="chevron-left" size={30} color={p.ink} />
      </Pressable>
      <View style={styles.head}>
        <Avatar person={person} size={76} ring />
        <Text style={[styles.name, { color: p.ink }]}>{person.name}</Text>
        <Text style={[styles.handle, { color: p.ink3 }]}>@{person.handle}</Text>
        <Text style={[styles.lede, { color: p.ink2 }]}>
          {view.count} places · <Text style={{ color: p.accent, fontWeight: '600' }}>{view.o.inCommon} in common</Text>
          {view.o.match !== null ? ` · ${view.o.match}% taste match` : ' · taste match after 3 shared'}
        </Text>
        <View style={{ marginTop: 14 }}>
          <PillButton icon="layers-outline" label="See their map" tone="accent" onPress={() => showOnMap()} />
        </View>
      </View>

      <SectionLabel>{person.name} loves, you haven&apos;t been</SectionLabel>
      {view.loves.length === 0 && <Empty>You&apos;ve been everywhere {person.name} loves.</Empty>}
      {view.loves.slice(0, 15).map((v) => (
        <PlaceRow key={v.placeId} place={places.get(v.placeId)!} trailing={v.score} onPress={() => showOnMap(v.placeId)} />
      ))}

      {view.both.length > 0 && <SectionLabel>You both went</SectionLabel>}
      {view.both.slice(0, 15).map(({ v, my }) => {
        const place = places.get(v.placeId)!;
        return (
          <PlaceRow
            key={v.placeId}
            place={place}
            trailing={`${my}·${v.score}`}
            trailingAccent
            subtitle={`You ${my} · ${person.name} ${v.score} · ${neighborhoodById(place.neighborhoodId)?.name ?? ''}`}
            onPress={() => showOnMap(v.placeId)}
          />
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  back: { paddingHorizontal: 8, alignSelf: 'flex-start' },
  head: { alignItems: 'center', paddingHorizontal: 24, paddingBottom: 8 },
  name: { ...fonts.display, fontSize: 30, letterSpacing: -0.8, marginTop: 10 },
  handle: { fontSize: 15, marginTop: 1 },
  lede: { fontSize: 15.5, lineHeight: 21, marginTop: 8, textAlign: 'center' },
});
