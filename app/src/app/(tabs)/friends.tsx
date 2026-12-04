// Friends: who you follow and how your maps meet. What they've been up to lives on Home
// (one Lately feed, Oct 19, 2026).
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/Text';
import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Glyph';
import { shareInvite } from '@/data/invite';
import { LIVE } from '@/data/live/config';
import { useStore } from '@/data/store';
import { LivePeople } from '@/features/friends/LivePeople';
import { useTabBarHeight } from '@/features/tabs/TabBar';
import { Empty } from '@/features/sheet/ui';
import { TopEdge } from '@/features/chrome/TopEdge';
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
  const visits = useStore((s) => s.visits);
  const plans = useStore((s) => s.plans);
  const places = useStore((s) => s.places);
  const [q, setQ] = useState('');

  const friends = useMemo(() => {
    const me = scoresFor(meId, visits);
    return people
      .filter((x) => x.id !== meId)
      .map((person) => {
        const theirs = visits.filter((v) => v.userId === person.id && v.status === 'been' && v.score !== null);
        // Their latest few scores, as a glance at their taste.
        const recent = [...theirs].sort((a, b) => (b.firstVisitedOn ?? '').localeCompare(a.firstVisitedOn ?? '')).slice(0, 4);
        return { person, o: overlap(me, scoresFor(person.id, visits)), recent, count: theirs.length };
      })
      .sort((a, b) => b.o.inCommon - a.o.inCommon);
  }, [people, visits, meId]);
  const shown = q.trim() ? searchPeople(q, people, meId).map((x) => friends.find((f) => f.person.id === x.id)!).filter(Boolean) : friends;

  const inCommon = useMemo(() => {
    const been = new Set(visits.filter((v) => v.userId === meId && v.status === 'been').map((v) => v.placeId));
    return new Set(visits.filter((v) => v.userId !== meId && v.status === 'been' && been.has(v.placeId)).map((v) => v.placeId)).size;
  }, [visits, meId]);

  return (
    <View style={styles.screen}>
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

        {/* Plan with friends (proposal 3): pick who's coming, vote on where to go. */}
        <Pressable
          onPress={() => router.push('/plan/new')}
          style={({ pressed }) => [styles.plan, { backgroundColor: p.fill, opacity: pressed ? 0.8 : 1 }]}
          accessibilityRole="button"
        >
          <Icon name="vote-outline" size={24} color={p.ink} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.planTitle, { color: p.ink }]}>Plan with friends</Text>
            <Text style={[styles.planSub, { color: p.ink2 }]}>Pick who’s coming, and everyone votes on where to go.</Text>
          </View>
          <Icon name="chevron-right" size={20} color={p.ink3} />
        </Pressable>
        {(plans ?? []).slice(0, 3).map((pl) => {
          const chosen = pl.chosenId ? places.get(pl.chosenId)?.name : null;
          return (
            <Pressable
              key={pl.id}
              onPress={() => router.push({ pathname: '/plan/[id]', params: { id: pl.id } })}
              style={({ pressed }) => [styles.planRow, { borderBottomColor: p.hairline }, pressed && { backgroundColor: p.fill }]}
              accessibilityRole="button"
            >
              <Text style={[styles.planRowTitle, { color: p.ink }]} numberOfLines={1}>
                {pl.title}
              </Text>
              <Text style={[styles.planRowSub, { color: p.ink2 }]}>{chosen ? `Going to ${chosen}` : `${count(pl.placeIds.length, 'place')} · voting`}</Text>
            </Pressable>
          );
        })}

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

        {shown.map(({ person, o, recent, count: theirCount }) => (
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
                {/* Before your maps meet, how big theirs is is the interesting number. */}
                {o.inCommon > 0 ? `${count(o.inCommon, 'place')} in common${o.match !== null ? ` · ${o.match}% match` : ''}` : `${count(theirCount, 'place')} · see their map`}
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
          onPress={() => shareInvite(people.find((x) => x.id === meId)?.handle)}
          style={({ pressed }) => [styles.invite, { opacity: pressed ? 0.6 : 1 }]}
          accessibilityRole="button"
        >
          <Icon name="plus" size={18} color={p.accent} />
          <Text style={[styles.inviteText, { color: p.accent }]}>Invite a friend</Text>
        </Pressable>

      </ScrollView>
      <TopEdge />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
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
  plan: { flexDirection: 'row', alignItems: 'center', gap: 14, marginHorizontal: 20, marginTop: 18, padding: 16, borderRadius: radius.lg },
  planTitle: { ...fonts.display, fontSize: 20, lineHeight: 24 },
  planSub: { fontSize: 13.5, marginTop: 2 },
  planRow: { marginHorizontal: 20, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth },
  planRowTitle: { fontSize: 15.5 },
  planRowSub: { fontSize: 13, marginTop: 1 },
  invite: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingVertical: 14 },
  inviteText: { fontSize: 15.5, fontWeight: '600' },
});
