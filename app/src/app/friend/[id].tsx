// A friend: who they are, one sentence about how your tastes meet, their map, then what
// they love that you haven't tried (save any of it to your list in one tap) and where
// you both went. Their scores are the chips; yours is in words. Never dated finer than
// a week (nothing here is dated at all). Live app: ··· at the top reports or blocks them.
// Been to one of theirs already? "Been?" scores it right in the row, without leaving.
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { Glass } from '@/components/Glass';
import { Icon } from '@/components/Glyph';
import { PlaceRow } from '@/components/PlaceRow';
import { ScoreRow } from '@/components/ScoreRow';
import { Text } from '@/components/Text';
import { LIVE } from '@/data/live/config';
import { api, useStore } from '@/data/store';
import { personMenu } from '@/features/friends/personMenu';
import { openOnMap } from '@/features/map/openOnMap';
import { offerUndo, removeWithUndo } from '@/features/undo/UndoBar';
import { Empty, SectionLabel } from '@/features/sheet/ui';
import { TopEdge } from '@/features/chrome/TopEdge';
import { scoresFor } from '@/lib/lens';
import { neighborhoodById } from '@/lib/neighborhoods';
import { formatScore } from '@/lib/score';
import { agreement, overlap } from '@/lib/taste';
import { count } from '@/lib/words';
import { fonts, radius, usePalette } from '@/theme';

export default function Friend() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const meId = useStore((s) => s.meId);
  const people = useStore((s) => s.people);
  const places = useStore((s) => s.places);
  const visits = useStore((s) => s.visits);
  const person = people.find((x) => x.id === id);
  // The row you're scoring ("Been?"), if any.
  const [scoring, setScoring] = useState<string | null>(null);

  const view = useMemo(() => {
    const mine = new Map(visits.filter((v) => v.userId === meId).map((v) => [v.placeId, v]));
    const theirs = visits.filter((v) => v.userId === id && v.status === 'been' && v.score !== null && places.has(v.placeId));
    const loves = theirs.filter((v) => (v.score ?? 0) >= 8 && mine.get(v.placeId)?.status !== 'been').sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    const both = theirs
      .filter((v) => mine.get(v.placeId)?.status === 'been')
      .map((v) => ({ v, my: mine.get(v.placeId)!.score }))
      .sort((a, b) => (b.my ?? 0) + (b.v.score ?? 0) - ((a.my ?? 0) + (a.v.score ?? 0)));
    const listed = new Set([...mine.values()].filter((v) => v.status === 'want').map((v) => v.placeId));
    return { o: overlap(scoresFor(meId, visits), scoresFor(id, visits)), loves, both, listed, count: theirs.length };
  }, [visits, places, meId, id]);

  if (!person) return null;
  const showOnMap = (placeId?: string) => openOnMap(placeId ? { person: person.id, place: placeId } : { person: person.id });
  const agree = agreement(view.o.match);
  const sentence =
    view.o.inCommon === 0
      ? `You haven’t been anywhere ${person.name} has. Yet.`
      : `You’ve both been to ${view.o.inCommon} ${view.o.inCommon === 1 ? 'place' : 'places'}${agree ? `, and you ${agree}` : ''}.`;
  const toggleList = (placeId: string) => {
    if (Platform.OS !== 'web') Haptics.selectionAsync();
    if (view.listed.has(placeId)) removeWithUndo(placeId, places.get(placeId)?.name ?? 'It');
    else api.wantToGo(placeId);
  };

  // "Been?": a place of theirs you've already been to joins your map with your score, and
  // moves down to "You both went". Undo puts it back as it was (on your list, or not).
  const scoreIt = (placeId: string, score: number | null) => {
    if (score === null) return;
    const wasListed = view.listed.has(placeId);
    api.rescore(placeId, score);
    setScoring(null);
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const name = places.get(placeId)?.name ?? 'It';
    offerUndo(`${name} is on your map: ${formatScore(score)}.`, () => {
      api.removePlace(placeId);
      if (wasListed) api.wantToGo(placeId);
    });
  };

  return (
    <View style={styles.screen}>
      <ScrollView style={{ backgroundColor: p.bg }} contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40 }}>
        <View style={styles.top}>
          <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back">
            <Glass style={styles.backGlass} intensity={60}>
              <Icon name="chevron-left" size={24} color={p.ink} />
            </Glass>
          </Pressable>
          {LIVE && (
            <Pressable
              onPress={() => personMenu(person, () => router.back())}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={`More: report or block ${person.name}`}
            >
              <Glass style={styles.backGlass} intensity={60}>
                <Icon name="dots-horizontal" size={22} color={p.ink} />
              </Glass>
            </Pressable>
          )}
        </View>

        <View style={styles.head}>
          <Avatar person={person} size={52} />
          <Text style={[styles.name, { color: p.ink }]}>{person.name}</Text>
          <Text style={[styles.handle, { color: p.ink2 }]}>
            @{person.handle} · {count(view.count, 'place')}
          </Text>
          <Text style={[styles.sentence, { color: p.ink }]}>{sentence}</Text>
          <Pressable
            onPress={() => showOnMap()}
            accessibilityRole="button"
            style={({ pressed }) => [styles.mapButton, { backgroundColor: p.ink, transform: [{ scale: pressed ? 0.97 : 1 }] }]}
          >
            <Icon name="map-outline" size={18} color={p.bg} />
            <Text style={[styles.mapButtonText, { color: p.bg }]}>See {person.name}’s map</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push({ pathname: '/plan/new', params: { with: person.id } })}
            hitSlop={8}
            accessibilityRole="button"
            style={styles.planLink}
          >
            <Text style={[styles.planLinkText, { color: p.ink }]}>Plan something with {person.name}</Text>
          </Pressable>
        </View>

        <SectionLabel>
          {person.name} loves, you haven&apos;t been
        </SectionLabel>
        {view.loves.length === 0 && <Empty>You&apos;ve been everywhere {person.name} loves.</Empty>}
        {view.loves.slice(0, 15).map((v) => {
          const on = view.listed.has(v.placeId);
          const open = scoring === v.placeId;
          return (
            <View key={v.placeId}>
              <PlaceRow
                place={places.get(v.placeId)!}
                trailing={v.score}
                onPress={() => showOnMap(v.placeId)}
                accessory={
                  <View style={styles.accessories}>
                    <Pressable
                      onPress={() => setScoring(open ? null : v.placeId)}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: open }}
                      accessibilityLabel={`Been to ${places.get(v.placeId)?.name}? Score it`}
                      style={[styles.been, open ? { backgroundColor: p.ink } : { borderColor: p.hairline, borderWidth: StyleSheet.hairlineWidth }]}
                    >
                      <Text style={[styles.beenText, { color: open ? p.bg : p.ink }]}>Been?</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => toggleList(v.placeId)}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      accessibilityLabel={on ? 'On your list. Tap to remove.' : 'Add to your list'}
                      style={[styles.save, on ? { backgroundColor: p.ink } : { borderColor: p.hairline, borderWidth: StyleSheet.hairlineWidth }]}
                    >
                      <Icon name={on ? 'bookmark' : 'bookmark-outline'} size={16} color={on ? p.bg : p.ink} />
                    </Pressable>
                  </View>
                }
              />
              {open && (
                <View style={[styles.scoreBox, { backgroundColor: p.fill }]}>
                  <Text style={[styles.scoreAsk, { color: p.ink }]}>How was it?</Text>
                  <ScoreRow value={undefined} compact onCommit={(s) => scoreIt(v.placeId, s)} />
                </View>
              )}
            </View>
          );
        })}

        {view.both.length > 0 && <SectionLabel>You both went</SectionLabel>}
        {view.both.slice(0, 15).map(({ v, my }) => {
          const place = places.get(v.placeId)!;
          return (
            <PlaceRow
              key={v.placeId}
              place={place}
              trailing={v.score}
              subtitle={[`You gave it ${my !== null ? formatScore(my) : '?'}`, neighborhoodById(place.neighborhoodId)?.name].filter(Boolean).join(' · ')}
              onPress={() => showOnMap(v.placeId)}
            />
          );
        })}
      </ScrollView>
      <TopEdge below={8} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  top: { flexDirection: 'row', justifyContent: 'space-between', marginHorizontal: 14 },
  planLink: { marginTop: 14, paddingVertical: 4 },
  planLinkText: { fontSize: 15, textDecorationLine: 'underline' },
  backGlass: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  head: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 6 },
  name: { ...fonts.display, fontSize: 44, lineHeight: 48, letterSpacing: -1.4, marginTop: 14 },
  handle: { fontSize: 15, marginTop: 2 },
  sentence: { ...fonts.quote, fontSize: 21, lineHeight: 28, letterSpacing: -0.3, marginTop: 14 },
  mapButton: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 8, height: 44, paddingHorizontal: 18, borderRadius: radius.pill, marginTop: 18 },
  mapButtonText: { fontSize: 16 },
  save: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginLeft: 2 },
  accessories: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  been: { height: 32, paddingHorizontal: 11, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  beenText: { fontSize: 13.5 },
  scoreBox: { marginLeft: 66, marginRight: 16, marginBottom: 8, padding: 12, borderRadius: radius.md, gap: 8 },
  scoreAsk: { fontSize: 15 },
});
