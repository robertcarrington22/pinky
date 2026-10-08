// Friends: who you follow, how your maps meet (places in common, taste match), and
// what they've been up to lately. Friends' activity is never dated finer than a week.
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Glyph';
import { useStore } from '@/data/store';
import { openOnMap } from '@/features/map/openOnMap';
import { useTabBarHeight } from '@/features/tabs/TabBar';
import { Empty, SectionLabel } from '@/features/sheet/ui';
import { weekLabel } from '@/lib/dates';
import { heat } from '@/lib/heat';
import { scoresFor } from '@/lib/lens';
import { searchPeople } from '@/lib/search';
import { overlap } from '@/lib/taste';
import { fonts, radius, usePalette } from '@/theme';

export default function Friends() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const bottom = useTabBarHeight();
  const meId = useStore((s) => s.meId);
  const people = useStore((s) => s.people);
  const places = useStore((s) => s.places);
  const visits = useStore((s) => s.visits);
  const [q, setQ] = useState('');

  const friends = useMemo(() => {
    const me = scoresFor(meId, visits);
    return people
      .filter((x) => x.id !== meId)
      .map((person) => ({ person, o: overlap(me, scoresFor(person.id, visits)), been: visits.filter((v) => v.userId === person.id && v.status === 'been').length }))
      .sort((a, b) => b.o.inCommon - a.o.inCommon);
  }, [people, visits, meId]);
  const shown = q.trim() ? searchPeople(q, people, meId).map((x) => friends.find((f) => f.person.id === x.id)!).filter(Boolean) : friends;
  const inCommon = useMemo(() => {
    const mine = new Set(visits.filter((v) => v.userId === meId && v.status === 'been').map((v) => v.placeId));
    return new Set(visits.filter((v) => v.userId !== meId && v.status === 'been' && mine.has(v.placeId)).map((v) => v.placeId)).size;
  }, [visits, meId]);

  // Their recent places, newest first, dated by the week.
  const lately = useMemo(
    () =>
      visits
        .filter((v) => v.userId !== meId && v.status === 'been' && v.firstVisitedOn && places.has(v.placeId))
        .sort((a, b) => (b.firstVisitedOn ?? '').localeCompare(a.firstVisitedOn ?? ''))
        .slice(0, 12),
    [visits, places, meId],
  );

  return (
    <ScrollView
      style={{ backgroundColor: p.bg }}
      contentContainerStyle={{ paddingTop: insets.top + 14, paddingBottom: bottom + 28 }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.head}>
        <Text style={[styles.title, { color: p.ink }]}>Friends</Text>
        <Text style={[styles.lede, { color: p.ink2 }]}>
          {friends.length} friends · your maps meet at {inCommon} places.
        </Text>
      </View>

      <View style={[styles.search, { backgroundColor: p.fill, borderColor: p.hairline }]}>
        <Icon name="magnify" size={20} color={p.ink3} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Find a friend"
          placeholderTextColor={p.ink3}
          style={[styles.searchInput, { color: p.ink }]}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
        />
      </View>

      {shown.map(({ person, o, been }) => (
        <Pressable
          key={person.id}
          onPress={() => router.push({ pathname: '/friend/[id]', params: { id: person.id } })}
          style={({ pressed }) => [styles.row, pressed && { backgroundColor: p.fill }]}
          accessibilityRole="button"
        >
          <Avatar person={person} size={46} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.name, { color: p.ink }]}>{person.name}</Text>
            <Text style={[styles.sub, { color: p.ink2 }]} numberOfLines={1}>
              <Text style={{ color: p.accent, fontWeight: '600' }}>{o.inCommon} in common</Text>
              {o.match !== null ? ` · ${o.match}% taste match` : ''} · {been} places
            </Text>
          </View>
          <Icon name="chevron-right" size={22} color={p.ink3} />
        </Pressable>
      ))}
      {shown.length === 0 && <Empty>No friend called “{q.trim()}” yet.</Empty>}

      <Pressable
        onPress={() =>
          Share.share({ message: 'I keep my New York on Places: every spot I’ve been and what I thought. Come lay your map over mine.' }).catch(() => undefined)
        }
        style={({ pressed }) => [styles.invite, { borderColor: p.accent, opacity: pressed ? 0.7 : 1 }]}
        accessibilityRole="button"
      >
        <Icon name="account-plus-outline" size={20} color={p.accent} />
        <Text style={[styles.inviteText, { color: p.accent }]}>Invite a friend</Text>
      </Pressable>

      <SectionLabel>Lately</SectionLabel>
      {lately.map((v) => {
        const person = people.find((x) => x.id === v.userId);
        const place = places.get(v.placeId)!;
        if (!person) return null;
        const h = v.score !== null ? heat(v.score) : null;
        return (
          <Pressable
            key={`${v.userId}:${v.placeId}`}
            onPress={() => openOnMap({ place: v.placeId, person: v.userId })}
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: p.fill }]}
          >
            <Avatar person={person} size={34} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.feed, { color: p.ink }]} numberOfLines={2}>
                <Text style={{ fontWeight: '600' }}>{person.name}</Text> went to <Text style={{ fontWeight: '600' }}>{place.name}</Text>
              </Text>
              <Text style={[styles.sub, { color: p.ink3 }]}>{weekLabel(v.firstVisitedOn!)}</Text>
            </View>
            {h && (
              <View style={[styles.score, { backgroundColor: h.fill }]}>
                <Text style={[styles.scoreText, { color: h.ink }]}>{v.score}</Text>
              </View>
            )}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: 16, paddingBottom: 6 },
  title: { ...fonts.display, fontSize: 34, lineHeight: 39, letterSpacing: -1 },
  lede: { fontSize: 16, lineHeight: 22, marginTop: 4 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 14,
    marginBottom: 6,
    paddingHorizontal: 12,
    height: 44,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: { flex: 1, fontSize: 16, height: 42 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 14 },
  name: { fontSize: 17, fontWeight: '600' },
  sub: { fontSize: 14, marginTop: 2 },
  invite: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 10,
    height: 46,
    borderRadius: radius.pill,
    borderWidth: 1.5,
  },
  inviteText: { fontSize: 15.5, fontWeight: '600' },
  feed: { fontSize: 15.5, lineHeight: 20 },
  score: { minWidth: 30, height: 26, borderRadius: 13, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  scoreText: { ...fonts.display, fontSize: 14 },
});
