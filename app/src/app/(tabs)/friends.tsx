// Friends: who you follow and how your maps meet, then what they've been up to lately.
// Friends' activity is never dated finer than a week.
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/Text';
import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Glyph';
import { Postmark, ScoreChip } from '@/components/Signature';
import { LIVE } from '@/data/live/config';
import { useStore } from '@/data/store';
import { LivePeople } from '@/features/friends/LivePeople';
import { openOnMap } from '@/features/map/openOnMap';
import { useTabBarHeight } from '@/features/tabs/TabBar';
import { Empty } from '@/features/sheet/ui';
import { weekLabel } from '@/lib/dates';
import { heat } from '@/lib/heat';
import { scoresFor } from '@/lib/lens';
import { searchPeople } from '@/lib/search';
import { overlap } from '@/lib/taste';
import { count } from '@/lib/words';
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
      .map((person) => {
        const theirs = visits.filter((v) => v.userId === person.id && v.status === 'been' && v.score !== null);
        // Their latest few scores, as a glance at their taste.
        const recent = [...theirs].sort((a, b) => (b.firstVisitedOn ?? '').localeCompare(a.firstVisitedOn ?? '')).slice(0, 4);
        return { person, o: overlap(me, scoresFor(person.id, visits)), recent };
      })
      .sort((a, b) => b.o.inCommon - a.o.inCommon);
  }, [people, visits, meId]);
  const shown = q.trim() ? searchPeople(q, people, meId).map((x) => friends.find((f) => f.person.id === x.id)!).filter(Boolean) : friends;

  const { inCommon, onMyList, lately } = useMemo(() => {
    const mine = visits.filter((v) => v.userId === meId);
    const been = new Set(mine.filter((v) => v.status === 'been').map((v) => v.placeId));
    const want = new Set(mine.filter((v) => v.status === 'want').map((v) => v.placeId));
    return {
      inCommon: new Set(visits.filter((v) => v.userId !== meId && v.status === 'been' && been.has(v.placeId)).map((v) => v.placeId)).size,
      onMyList: want,
      lately: visits
        .filter((v) => v.userId !== meId && v.status === 'been' && v.firstVisitedOn && places.has(v.placeId))
        .sort((a, b) => (b.firstVisitedOn ?? '').localeCompare(a.firstVisitedOn ?? ''))
        .slice(0, 14),
    };
  }, [visits, places, meId]);

  return (
    <ScrollView
      style={{ backgroundColor: p.bg }}
      contentContainerStyle={{ paddingTop: insets.top + 18, paddingBottom: bottom + 32 }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.head}>
        <Text style={[styles.title, { color: p.ink }]}>Friends</Text>
        <Text style={[styles.lede, { color: p.ink2 }]}>
          {inCommon > 0 ? `Your maps meet at ${inCommon} ${inCommon === 1 ? 'place' : 'places'}.` : 'Add places, and see where your maps meet.'}
        </Text>
      </View>

      <View style={[styles.search, { backgroundColor: p.fill }]}>
        <Icon name="magnify" size={19} color={p.ink3} />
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

      {LIVE && <LivePeople q={q} />}

      {shown.map(({ person, o, recent }) => (
        <Pressable
          key={person.id}
          onPress={() => router.push({ pathname: '/friend/[id]', params: { id: person.id } })}
          style={({ pressed }) => [styles.friend, { borderBottomColor: p.hairline }, pressed && { backgroundColor: p.fill }]}
          accessibilityRole="button"
        >
          <Avatar person={person} size={42} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.name, { color: p.ink }]}>{person.name}</Text>
            <Text style={[styles.sub, { color: p.ink2 }]} numberOfLines={1}>
              {count(o.inCommon, 'place')} in common{o.match !== null ? ` · ${o.match}% match` : ''}
            </Text>
          </View>
          <View style={styles.dots} accessibilityLabel={`Recent scores ${recent.map((v) => v.score).join(', ')}`}>
            {recent.map((v) => (
              <View key={v.placeId} style={[styles.dot, { backgroundColor: heat(v.score ?? 5).fill }]} />
            ))}
          </View>
        </Pressable>
      ))}
      {shown.length === 0 && !LIVE && <Empty>No friend called “{q.trim()}” yet.</Empty>}
      {LIVE && friends.length === 0 && !q.trim() && <Empty>Find friends by name or @handle above, or invite them.</Empty>}

      <Pressable
        onPress={() => Share.share({ message: 'I keep my New York on Pinky: every spot I’ve been and what I thought. Come lay your map over mine.' }).catch(() => undefined)}
        style={({ pressed }) => [styles.invite, { opacity: pressed ? 0.6 : 1 }]}
        accessibilityRole="button"
      >
        <Icon name="plus" size={18} color={p.accent} />
        <Text style={[styles.inviteText, { color: p.accent }]}>Invite a friend</Text>
      </Pressable>

      {lately.length > 0 && <Text style={[styles.section, { color: p.ink3 }]}>Lately</Text>}
      {lately.map((v) => {
        const person = people.find((x) => x.id === v.userId);
        const place = places.get(v.placeId)!;
        if (!person) return null;
        const listed = onMyList.has(v.placeId);
        return (
          <Pressable
            key={`${v.userId}:${v.placeId}`}
            onPress={() => openOnMap({ place: v.placeId })}
            style={({ pressed }) => [styles.feed, { borderBottomColor: p.hairline }, pressed && { backgroundColor: p.fill }]}
          >
            <View style={{ flex: 1 }}>
              <Text style={[styles.feedText, { color: p.ink }]} numberOfLines={2}>
                <Text style={{ fontWeight: '600' }}>{person.name}</Text>
                <Text style={{ color: p.ink2 }}> went to </Text>
                <Text style={{ fontWeight: '600' }}>{place.name}</Text>
              </Text>
              <View style={styles.feedMeta}>
                <Postmark>{weekLabel(v.firstVisitedOn!)}</Postmark>
                {listed && <Postmark tone="accent">On your list</Postmark>}
              </View>
            </View>
            <ScoreChip score={v.score} />
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: 20 },
  title: { ...fonts.display, fontSize: 36, lineHeight: 41, letterSpacing: -1.4 },
  lede: { fontSize: 16, lineHeight: 22, marginTop: 4 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 20, marginTop: 18, marginBottom: 6, paddingHorizontal: 12, height: 42, borderRadius: radius.md },
  searchInput: { flex: 1, fontSize: 16, height: 40 },
  friend: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 20, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  name: { fontSize: 16.5, fontWeight: '600' },
  sub: { fontSize: 13.5, marginTop: 2 },
  dots: { flexDirection: 'row', gap: 4 },
  dot: { width: 9, height: 9, borderRadius: 4.5 },
  invite: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingVertical: 14 },
  inviteText: { fontSize: 15.5, fontWeight: '600' },
  section: { paddingHorizontal: 20, marginTop: 14, marginBottom: 2, fontSize: 13.5, fontWeight: '600' },
  feed: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 20, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  feedText: { fontSize: 15.5, lineHeight: 21 },
  feedMeta: { flexDirection: 'row', gap: 10, marginTop: 4 },
});
