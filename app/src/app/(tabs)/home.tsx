// Home: your New York at a glance. What you've been up to lately, your favorites, the
// neighborhoods you know, and your list, written out the way you'd tell a friend
// (numbers in sentences, never charts). Everything opens on the map.
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Glyph';
import { PlaceRow } from '@/components/PlaceRow';
import { MOVED_IN } from '@/data/seed';
import { useStore } from '@/data/store';
import { openOnMap } from '@/features/map/openOnMap';
import { useTabBarHeight } from '@/features/tabs/TabBar';
import { Empty, SectionLabel } from '@/features/sheet/ui';
import { monthName, shortDate } from '@/lib/dates';
import { heat } from '@/lib/heat';
import { neighborhoodById } from '@/lib/neighborhoods';
import { fonts, radius, usePalette } from '@/theme';

const openPlace = (id: string) => openOnMap({ place: id });

export default function Home() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const bottom = useTabBarHeight();
  const meId = useStore((s) => s.meId);
  const places = useStore((s) => s.places);
  const visits = useStore((s) => s.visits);
  const thoughts = useStore((s) => s.thoughts);

  const view = useMemo(() => {
    const mine = visits.filter((v) => v.userId === meId);
    const been = mine.filter((v) => v.status === 'been' && places.has(v.placeId));
    const want = mine.filter((v) => v.status === 'want' && places.has(v.placeId)).sort((a, b) => (b.listedOn ?? '').localeCompare(a.listedOn ?? ''));
    const lately = [...been].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5);
    const favorites = been
      .filter((v) => v.score !== null && v.score >= 8)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 6);
    const byHood = new Map<string, number>();
    for (const v of been) {
      const id = places.get(v.placeId)!.neighborhoodId;
      byHood.set(id, (byHood.get(id) ?? 0) + 1);
    }
    const hoods = [...byHood.entries()].sort((a, b) => b[1] - a[1]);
    const lastThought = new Map<string, string>();
    for (const t of [...thoughts].filter((t) => t.userId === meId).sort((a, b) => a.visitedOn.localeCompare(b.visitedOn))) lastThought.set(t.placeId, t.body);
    return { been, want, lately, favorites, hoods, lastThought };
  }, [visits, places, thoughts, meId]);

  return (
    <ScrollView style={{ backgroundColor: p.bg }} contentContainerStyle={{ paddingTop: insets.top + 14, paddingBottom: bottom + 28 }}>
      <View style={styles.head}>
        <Text style={[styles.title, { color: p.ink }]}>Your New York</Text>
        <Text style={[styles.lede, { color: p.ink2 }]}>
          {view.been.length} places in {view.hoods.length} neighborhoods since {monthName(MOVED_IN)}.
        </Text>
      </View>

      <Pressable
        onPress={() => openOnMap({ ask: true })}
        style={({ pressed }) => [styles.ask, { backgroundColor: p.fill, borderColor: p.hairline, opacity: pressed ? 0.7 : 1 }]}
        accessibilityRole="button"
      >
        <View style={[styles.askIcon, { backgroundColor: p.accent }]}>
          <Icon name="creation" size={18} color={p.accentInk} />
        </View>
        <Text style={[styles.askText, { color: p.ink2 }]}>Where should I go tonight?</Text>
      </Pressable>

      <SectionLabel>Lately</SectionLabel>
      {view.lately.length === 0 && <Empty>Press and hold anywhere on the map to add the first place you loved.</Empty>}
      {view.lately.map((v) => {
        const place = places.get(v.placeId)!;
        const said = view.lastThought.get(v.placeId);
        return (
          <PlaceRow
            key={v.placeId}
            place={place}
            trailing={v.score}
            subtitle={said ? `“${said}”` : [neighborhoodById(place.neighborhoodId)?.name, v.firstVisitedOn ? shortDate(v.firstVisitedOn) : null].filter(Boolean).join(' · ')}
            onPress={() => openPlace(v.placeId)}
          />
        );
      })}

      <Pressable
        onPress={() => openOnMap({ list: true })}
        style={({ pressed }) => [styles.card, { backgroundColor: p.fill, borderColor: p.hairline, opacity: pressed ? 0.7 : 1 }]}
        accessibilityRole="button"
        accessibilityLabel={`Your list, ${view.want.length} to try`}
      >
        <View style={[styles.cardIcon, { backgroundColor: p.ink }]}>
          <Icon name="format-list-checks" size={20} color={p.bg} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.cardTitle, { color: p.ink }]}>Your list</Text>
          <Text style={[styles.cardSub, { color: p.ink2 }]} numberOfLines={1}>
            {view.want.length} to try
            {view.want.length > 0 ? ` · ${view.want.slice(0, 2).map((v) => places.get(v.placeId)?.name).join(', ')}` : ''}
          </Text>
        </View>
        <Icon name="chevron-right" size={22} color={p.ink3} />
      </Pressable>

      {view.favorites.length > 0 && <SectionLabel>Your favorites</SectionLabel>}
      {view.favorites.map((v) => (
        <PlaceRow key={v.placeId} place={places.get(v.placeId)!} trailing={v.score} onPress={() => openPlace(v.placeId)} />
      ))}

      {view.hoods.length > 0 && <SectionLabel>Neighborhoods you know</SectionLabel>}
      <View style={styles.chips}>
        {view.hoods.slice(0, 12).map(([id, n]) => {
          const hood = neighborhoodById(id);
          if (!hood) return null;
          const best = view.been.filter((v) => places.get(v.placeId)?.neighborhoodId === id).reduce((m, v) => Math.max(m, v.score ?? 0), 0);
          return (
            <Pressable
              key={id}
              onPress={() => openOnMap({ hood: id })}
              style={({ pressed }) => [styles.chip, { backgroundColor: p.fill, borderColor: p.hairline, opacity: pressed ? 0.7 : 1 }]}
            >
              <View style={[styles.chipDot, { backgroundColor: heat(best).fill }]} />
              <Text style={[styles.chipName, { color: p.ink }]}>{hood.name}</Text>
              <Text style={[styles.chipCount, { color: p.ink3 }]}>{n}</Text>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: 16, paddingBottom: 6 },
  title: { ...fonts.display, fontSize: 34, lineHeight: 39, letterSpacing: -1 },
  lede: { fontSize: 16, lineHeight: 22, marginTop: 4 },
  ask: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    marginTop: 14,
    padding: 10,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  askIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  askText: { fontSize: 16 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    marginTop: 18,
    padding: 14,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cardIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontSize: 17, fontWeight: '600' },
  cardSub: { fontSize: 14, marginTop: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipDot: { width: 9, height: 9, borderRadius: 5 },
  chipName: { fontSize: 14.5, fontWeight: '600' },
  chipCount: { fontSize: 14 },
});
