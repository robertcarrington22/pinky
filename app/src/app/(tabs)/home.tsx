// Home: what your New York is up to right now. A greeting for the moment, then only what's
// worth doing: places waiting for your score, the friends' visits that matter to you, one
// thing you wrote brought back, your diary (filter it by neighborhood or kind), the
// neighborhoods at the edges of your map, and last, a Pinky+ plan for right now (locked
// until you subscribe). Every section hides when it has nothing to say. Empty map: one clear way to start, then your friends' feed and To try. Logic: lib/home.ts.
import { BlurView } from 'expo-blur';
import * as Location from 'expo-location';
import { router, useScrollToTop } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { CategoryGlyph, Icon } from '@/components/Glyph';
import { Photo } from '@/components/Photo';
import { ScoreRow } from '@/components/ScoreRow';
import { Postmark, Quote, ScoreChip } from '@/components/Signature';
import { Text } from '@/components/Text';
import { shareInvite } from '@/data/invite';
import { PAYWALL_ON, PLUS_ON, usePlus } from '@/data/plus';
import { api, useStore } from '@/data/store';
import { FromPhotos } from '@/features/home/FromPhotos';
import { PlaceSheet, showPlace } from '@/features/home/PlaceSheet';
import { SentToYou } from '@/features/home/SentToYou';
import { YoureAt } from '@/features/home/YoureAt';
import { openOnMap } from '@/features/map/openOnMap';
import { YouMenu } from '@/features/menu/YouMenu';
import { Paywall } from '@/features/plus/Paywall';
import { useTabBarHeight } from '@/features/tabs/TabBar';
import { TopEdge } from '@/features/chrome/TopEdge';
import { CITY } from '@/lib/city';
import { monthName, shortDate, weekLabel } from '@/lib/dates';
import { edgesOfMap, filterOptions, friendsAt, friendsFeed, greeting, matchesFilter, rememberThis, toTry, tonightAsk, waitingForScore, type DiaryFilter, type FeedItem, type TryItem } from '@/lib/home';
import { kindLabel } from '@/lib/kinds';
import { usePlaceDetails } from '@/data/details';
import { formatMiles } from '@/lib/list';
import { NEIGHBORHOODS, neighborhoodAt, neighborhoodById } from '@/lib/neighborhoods';
import { lastMonth, monthRecap, showRecapCard } from '@/lib/recap';
import { formatScore } from '@/lib/score';
import type { LatLng, Place, PlaceList } from '@/lib/types';
import { count } from '@/lib/words';
import { categoryColor, categoryLabel, fonts, radius, usePalette } from '@/theme';

type Entry = { key: string; place: Place; score: number | null; on: string; said?: string; photo?: string };

const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];

function monthsSince(iso: string, now = new Date()): number {
  const [y, m] = iso.split('-').map(Number);
  return Math.max(1, (now.getFullYear() - y) * 12 + now.getMonth() + 1 - m);
}

/** Where the phone last knew you were, once, without watching (the Map tab does that). */
function useLastKnownHere(): LatLng | null {
  const [here, setHere] = useState<LatLng | null>(null);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let live = true;
    Location.getForegroundPermissionsAsync()
      .then((p) => (p.granted ? Location.getLastKnownPositionAsync() : null))
      .then((pos) => {
        if (live && pos) setHere({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return here;
}

/**
 * Pinky+ on Home: a plan for right now, built from your map and your friends'. It's paid, so it
 * comes after all of your own things. Until you subscribe it's blurred with a lock in the middle
 * and nothing written under it; tapping opens what Pinky+ is (the paywall), right here on Home
 * (Robert, Oct 12, 2026). Subscribed, it's the plain idea and opens the plan on the map.
 */
function PlanCard({ ask }: { ask: string }) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const { active } = usePlus();
  const locked = PAYWALL_ON && !active;
  const [about, setAbout] = useState(false);
  return (
    <>
      <Label>Plan with Pinky+</Label>
      <Pressable
        onPress={() => (locked ? setAbout(true) : openOnMap({ ask }))}
        style={({ pressed }) => [styles.tonight, { borderColor: p.hairline, opacity: pressed ? 0.7 : 1 }]}
        accessibilityRole="button"
        accessibilityLabel={locked ? 'Pinky+, locked. See what it does' : `Plan: ${ask}`}
      >
        <Icon name="creation" size={18} color={p.ink} />
        <Text style={[styles.tonightText, { color: p.ink }]} numberOfLines={2}>
          “{ask}?”
        </Text>
        <Icon name="chevron-right" size={20} color={p.ink3} />
        {locked && (
          <>
            <BlurView intensity={26} tint={p.blurTint} style={[StyleSheet.absoluteFill, styles.planBlur]} />
            <View style={styles.planLock} pointerEvents="none">
              <View style={[styles.planLockDot, { backgroundColor: p.ink }]}>
                <Icon name="lock" size={18} color={p.bg} />
              </View>
            </View>
          </>
        )}
      </Pressable>
      <Modal visible={about} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal onRequestClose={() => setAbout(false)}>
        <ScrollView style={{ backgroundColor: p.bg }} contentContainerStyle={{ paddingTop: Platform.OS === 'ios' ? 14 : insets.top + 14, paddingBottom: insets.bottom + 24 }}>
          <Paywall
            query={ask}
            onClose={() => setAbout(false)}
            onContinue={() => {
              setAbout(false);
              openOnMap({ ask });
            }}
          />
        </ScrollView>
      </Modal>
    </>
  );
}

/**
 * One moment in the feed: who, when (by the week), the place, what they said or showed, and
 * what it is to you. Tap to open the place; places new to you save to your list in one tap.
 */
function FeedRow({ item, now }: { item: FeedItem; now: Date }) {
  const p = usePalette();
  const { person, place, visit, note, you } = item;
  const hood = neighborhoodById(place.neighborhoodId)?.name;
  return (
    <View style={[styles.feedRow, { borderBottomColor: p.hairline }]}>
      <Avatar person={person} size={34} />
      <Pressable onPress={() => showPlace(place.id)} style={({ pressed }) => [styles.feedBody, pressed && { opacity: 0.7 }]} accessibilityRole="button">
        <Text style={[styles.feedWho, { color: p.ink2 }]}>
          <Text style={{ color: p.ink }}>{person.name}</Text> · {weekLabel(visit.firstVisitedOn!, now)}
        </Text>
        <Text style={[styles.feedPlace, { color: p.ink }]} numberOfLines={2}>
          {place.name}
        </Text>
        <Text style={[styles.feedMeta, { color: p.ink2 }]} numberOfLines={1}>
          {[kindLabel(place.kind, place.category, categoryLabel), hood].filter(Boolean).join(' · ')}
        </Text>
        {note?.body ? (
          <Quote style={styles.feedQuote} lines={3}>
            {note.body}
          </Quote>
        ) : null}
        {note?.photo ? <Photo uri={note.photo} size={112} style={{ marginTop: 10 }} /> : null}
        {you.kind === 'list' && <Postmark tone="accent">On your list</Postmark>}
        {you.kind === 'been' && you.score !== null && <Postmark>{`You gave it ${formatScore(you.score)}`}</Postmark>}
      </Pressable>
      <View style={styles.feedSide}>
        <ScoreChip score={visit.score} />
        {you.kind === 'new' && (
          <Pressable onPress={() => api.wantToGo(place.id)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Add ${place.name} to your list`}>
            <Icon name="bookmark-outline" size={20} color={p.ink2} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

/**
 * Your own lists (proposal 1, Oct 21, 2026): a card each, with the first places' icons, the
 * title and how many; then "New list". Tap one to open it, rename it or share its link.
 */
function ListsRow({ lists, places }: { lists: PlaceList[]; places: Map<string, Place> }) {
  const p = usePalette();
  return (
    <>
      <Text style={[styles.label, { color: p.ink3 }]}>Your lists</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tryRow}>
        {lists.map((l) => {
          const firsts = l.placeIds.map((id) => places.get(id)).filter((pl): pl is Place => !!pl).slice(0, 4);
          return (
            <Pressable
              key={l.id}
              onPress={() => router.push({ pathname: '/list/[id]', params: { id: l.id } })}
              style={({ pressed }) => [styles.tryCard, { backgroundColor: p.fill, opacity: pressed ? 0.75 : 1 }]}
              accessibilityRole="button"
              accessibilityLabel={`${l.title}, ${count(l.placeIds.length, 'place')}`}
            >
              <View style={styles.listGlyphs}>
                {firsts.length === 0 && <Icon name="playlist-plus" size={20} color={p.ink3} />}
                {firsts.map((pl, i) => {
                  const c = categoryColor[pl.category];
                  return (
                    <View key={pl.id} style={[styles.listGlyph, { backgroundColor: p.fill, marginLeft: i ? -8 : 0 }]}>
                      <View style={[styles.listGlyphIn, { backgroundColor: c + '1F' }]}>
                        <CategoryGlyph category={pl.category} kind={pl.kind} size={13} color={c} />
                      </View>
                    </View>
                  );
                })}
              </View>
              <Text style={[styles.tryName, { color: p.ink }]} numberOfLines={3}>
                {l.title}
              </Text>
              <View style={styles.tryFoot}>
                <Text style={[styles.tryFootText, { color: p.ink3 }]}>{count(l.placeIds.length, 'place')}</Text>
              </View>
            </Pressable>
          );
        })}
        <Pressable
          onPress={() => router.push({ pathname: '/list/[id]', params: { id: 'new' } })}
          style={({ pressed }) => [styles.tryCard, styles.tryMore, { borderColor: p.hairline, borderStyle: 'dashed', opacity: pressed ? 0.75 : 1 }]}
          accessibilityRole="button"
        >
          <Icon name="plus" size={20} color={p.ink2} />
          <Text style={[styles.tryName, { color: p.ink }]}>{lists.length ? 'New list' : 'Start a list'}</Text>
          {lists.length === 0 && <Text style={[styles.tryMeta, { color: p.ink2 }]}>Coffee to work from, date spots, when your parents visit. Share it as a link.</Text>}
        </Pressable>
      </ScrollView>
    </>
  );
}

/**
 * Your list, given a real place on Home (Robert, Oct 13, 2026): a row of cards, nearest first
 * when we know where you are, each with the friend who loved it most, then "See all".
 * Empty, it says how to start one.
 */
function ToTryRow({ items, total }: { items: TryItem[]; total: number }) {
  const p = usePalette();
  return (
    <>
      <View style={styles.tryHead}>
        <Text style={[styles.label, styles.tryLabel, { color: p.ink3 }]}>{total > 0 ? `To try · ${total}` : 'To try'}</Text>
        {total > 0 && (
          <Pressable onPress={() => openOnMap({ list: true })} hitSlop={10} accessibilityRole="button">
            <Text style={[styles.rowLink, { color: p.ink2 }]}>See all</Text>
          </Pressable>
        )}
      </View>
      {total === 0 ? (
        <Text style={[styles.tryEmpty, { color: p.ink2 }]}>Places you want to go land here. Tap Add to your list on any place, or on one a friend loves.</Text>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tryRow}>
          {items.map((t) => {
            const c = categoryColor[t.place.category];
            const hood = neighborhoodById(t.place.neighborhoodId)?.name;
            return (
              <Pressable
                key={t.place.id}
                onPress={() => showPlace(t.place.id)}
                style={({ pressed }) => [styles.tryCard, { backgroundColor: p.fill, opacity: pressed ? 0.75 : 1 }]}
                accessibilityRole="button"
                accessibilityLabel={`${t.place.name}${hood ? `, ${hood}` : ''}`}
              >
                <View style={[styles.tryGlyph, { backgroundColor: c + '1F' }]}>
                  <CategoryGlyph category={t.place.category} kind={t.place.kind} size={17} color={c} />
                </View>
                <Text style={[styles.tryName, { color: p.ink }]} numberOfLines={2}>
                  {t.place.name}
                </Text>
                <Text style={[styles.tryMeta, { color: p.ink2 }]} numberOfLines={1}>
                  {[kindLabel(t.place.kind, t.place.category, categoryLabel), hood].filter(Boolean).join(' · ')}
                </Text>
                <View style={styles.tryFoot}>
                  {t.friend ? (
                    <>
                      <ScoreChip score={t.friend.score} size="sm" />
                      <Text style={[styles.tryFootText, { color: p.ink2 }]} numberOfLines={1}>
                        {t.friend.name}
                      </Text>
                    </>
                  ) : (
                    <Text style={[styles.tryFootText, { color: p.ink3 }]} numberOfLines={1}>
                      {t.away !== null ? `${formatMiles(t.away)} away` : t.listedOn ? `Saved ${shortDate(t.listedOn)}` : 'On your list'}
                    </Text>
                  )}
                </View>
              </Pressable>
            );
          })}
          {total > items.length && (
            <Pressable onPress={() => openOnMap({ list: true })} style={({ pressed }) => [styles.tryCard, styles.tryMore, { borderColor: p.hairline, opacity: pressed ? 0.75 : 1 }]} accessibilityRole="button">
              <Text style={[styles.tryName, { color: p.ink }]}>See all {total}</Text>
              <Icon name="chevron-right" size={20} color={p.ink3} />
            </Pressable>
          )}
        </ScrollView>
      )}
    </>
  );
}

function Label({ children }: { children: string }) {
  const p = usePalette();
  return <Text style={[styles.label, { color: p.ink3 }]}>{children}</Text>;
}

export default function Home() {
  const p = usePalette();
  const scrollRef = useRef<ScrollView>(null);
  useScrollToTop(scrollRef);
  // The ⋯ menu: you, From Beli, invite, settings, help (features/menu/YouMenu).
  const [menu, setMenu] = useState(false);
  const { active: plusActive } = usePlus();
  const insets = useSafeAreaInsets();
  const bottom = useTabBarHeight();
  const meId = useStore((s) => s.meId);
  // When you moved here: your profile in live mode, the demo's move-in day otherwise.
  const movedIn = useStore((s) => s.movedIn);
  const people = useStore((s) => s.people);
  const places = useStore((s) => s.places);
  const visits = useStore((s) => s.visits);
  const thoughts = useStore((s) => s.thoughts);
  const lists = useStore((s) => s.lists);
  const here = useLastKnownHere();
  const [now] = useState(() => new Date());
  const [filter, setFilter] = useState<DiaryFilter>({ hood: null, category: null });

  const view = useMemo(() => {
    const mine = visits.filter((v) => v.userId === meId && places.has(v.placeId));
    const been = mine.filter((v) => v.status === 'been');
    const want = mine.filter((v) => v.status === 'want').map((v) => places.get(v.placeId)!);
    const score = new Map(been.map((v) => [v.placeId, v.score]));
    const latest = [...been].sort((a, b) => (b.firstVisitedOn ?? '').localeCompare(a.firstVisitedOn ?? ''))[0];
    const known = new Set(been.map((v) => places.get(v.placeId)!.neighborhoodId));
    const faves = visits
      .filter((v) => v.userId !== meId && v.status === 'been' && (v.score ?? 0) >= 8 && places.has(v.placeId))
      .map((v) => ({
        hoodId: places.get(v.placeId)!.neighborhoodId,
        friend: people.find((x) => x.id === v.userId)?.name ?? '',
        place: places.get(v.placeId)!.name,
        score: v.score ?? 0,
      }));
    return {
      been,
      want,
      score,
      latestHood: latest ? neighborhoodById(places.get(latest.placeId)!.neighborhoodId)?.name ?? null : null,
      known,
      waiting: waitingForScore(meId, visits, places),
      feed: friendsFeed(meId, visits, thoughts, people, places, now),
      memory: rememberThis(meId, thoughts, now),
      edges: edgesOfMap(known, NEIGHBORHOODS, faves),
      options: filterOptions(meId, visits, places, (id) => neighborhoodById(id)?.name),
    };
  }, [visits, places, thoughts, people, meId, now]);

  const hood = (here && neighborhoodAt(here)?.name) || view.latestHood;
  const tryList = useMemo(() => toTry(meId, visits, places, people, here ?? null), [meId, visits, places, people, here]);
  const [allFeed, setAllFeed] = useState(false);
  const meHandle = people.find((x) => x.id === meId)?.handle;

  // The diary: one entry per thing you wrote, plus places scored without a word; filtered.
  const diary = useMemo(() => {
    const entries: Entry[] = thoughts
      .filter((t) => t.userId === meId && places.has(t.placeId) && view.score.has(t.placeId))
      .map((t) => ({ key: t.id, place: places.get(t.placeId)!, score: view.score.get(t.placeId) ?? null, on: t.visitedOn, said: t.body || undefined, photo: t.photo }));
    const wrote = new Set(entries.map((e) => e.place.id));
    for (const v of view.been) {
      if (wrote.has(v.placeId)) continue;
      entries.push({ key: `v:${v.placeId}`, place: places.get(v.placeId)!, score: v.score, on: (v.firstVisitedOn ?? v.updatedAt).slice(0, 10) });
    }
    const shown = entries.filter((e) => matchesFilter(e.place, filter)).sort((a, b) => b.on.localeCompare(a.on));
    const months: { key: string; name: string; entries: Entry[] }[] = [];
    for (const e of shown.slice(0, 40)) {
      const key = e.on.slice(0, 7);
      const last = months[months.length - 1];
      if (last?.key === key) last.entries.push(e);
      else months.push({ key, name: monthName(e.on), entries: [e] });
    }
    // "8 places in Williamsburg. Your best: Lilia, a 10."
    const placesShown = new Map(shown.map((e) => [e.place.id, e]));
    const best = [...placesShown.values()].sort((a, b) => (b.score ?? -1) - (a.score ?? -1))[0];
    return { months, count: placesShown.size, best };
  }, [thoughts, places, meId, view.score, view.been, filter]);
  // The cuisine or type in a word or two ("Ukrainian", "Wine bar"), as on the place card.
  const diaryDetails = usePlaceDetails(
    [...new Map(diary.months.flatMap((m) => m.entries).map((e) => [e.place.id, e.place])).values()].map((pl) => ({
      key: pl.id,
      name: pl.name,
      coord: pl.coord,
      category: pl.category,
    })),
  );

  const months = monthsSince(movedIn ?? new Date().toISOString().slice(0, 10));
  // The month that just ended, in the first week of the next (lib/recap).
  const recapCard = useMemo(() => {
    const today = now.toISOString().slice(0, 10);
    const r = monthRecap(meId, visits, thoughts, places, lastMonth(today), (id) => neighborhoodById(id)?.name);
    return showRecapCard(today, r) ? r : null;
  }, [meId, visits, thoughts, places, now]);
  const empty = view.been.length === 0;
  const ask = tonightAsk(now, hood ?? null);
  const filtered = !!(filter.hood || filter.category);
  const filterWords = [filter.category ? categoryLabel[filter.category].toLowerCase() : null, filter.hood ? `in ${neighborhoodById(filter.hood)?.name}` : null]
    .filter(Boolean)
    .join(' ');

  return (
    <>
    <PlaceSheet />
    <YouMenu visible={menu} onClose={() => setMenu(false)} />
    {/* Tap Home again to come back to the top (useScrollToTop). */}
    <View style={styles.screen}>
      <ScrollView ref={scrollRef} style={{ backgroundColor: p.bg }} contentContainerStyle={{ paddingTop: insets.top + 18, paddingBottom: bottom + 36 }}>
        <View style={styles.head}>
          <View style={styles.topLine}>
            <Postmark>{now.toLocaleDateString('en-US', { weekday: 'long' }) + ' · ' + now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</Postmark>
            <Pressable
              onPress={() => setMenu(true)}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="More: you, From Beli, invite, settings and help"
              style={({ pressed }) => [styles.dots, { backgroundColor: p.fill, opacity: pressed ? 0.6 : 1 }]}
            >
              <Icon name="dots-horizontal" size={20} color={p.ink} />
            </Pressable>
          </View>
          <Text style={[styles.title, { color: p.ink }]}>{empty ? 'Your New York' : greeting(now, hood ?? null)}</Text>
          {!empty && (
            <Text style={[styles.lede, { color: p.ink2 }]}>
              {NUMBERS[months] ?? months} {months === 1 ? 'month' : 'months'} here, {count(view.been.length, 'place')}, {count(view.known.size, 'neighborhood')}.
            </Text>
          )}
        </View>

        {/* Where you are right now, if location is on: score it in two taps. */}
        {recapCard && (
          <Pressable
            onPress={() => router.push({ pathname: '/recap', params: { month: recapCard.month } })}
            style={({ pressed }) => [styles.recap, { backgroundColor: p.fill, opacity: pressed ? 0.85 : 1 }]}
            accessibilityRole="button"
          >
            <Text style={[styles.recapKicker, { color: p.ink2 }]}>Your month</Text>
            <Text style={[styles.recapTitle, { color: p.ink }]}>
              {monthName(`${recapCard.month}-01`)} in {CITY.name}
            </Text>
            <Text style={[styles.recapSub, { color: p.ink2 }]}>
              {count(recapCard.newPlaces, 'new place')}
              {recapCard.best ? ` · your best, ${recapCard.best.place.name}` : ''}
            </Text>
          </Pressable>
        )}
        <YoureAt />
        <FromPhotos />

        {/* Places friends sent you, and the ones you sent that they went to. */}
        <SentToYou />

        {empty ? (
          <View style={styles.empty}>
            <Text style={[styles.emptyTitle, { color: p.ink }]}>starts with one place.</Text>
            <Text style={[styles.emptyBody, { color: p.ink2 }]}>Add a few you already love. Score them, say a word, and your map starts to look like you.</Text>
            <Pressable
              onPress={() => router.push({ pathname: '/welcome', params: { step: 'places' } })}
              style={({ pressed }) => [styles.primary, { backgroundColor: p.ink, transform: [{ scale: pressed ? 0.98 : 1 }] }]}
              accessibilityRole="button"
            >
              <Text style={[styles.primaryText, { color: p.bg }]}>Add places you love</Text>
            </Pressable>
            <Pressable onPress={() => router.navigate('/')} hitSlop={8} accessibilityRole="button">
              <Text style={[styles.link, { color: p.ink2 }]}>Or press and hold anywhere on the map</Text>
            </Pressable>
          </View>
        ) : null}
        {/* Friends show up from day one: an empty map still gets the feed and To try, so an
            invited friend's first look is their friend's New York, not one button. */}
        {!empty && view.waiting.length > 0 && (
          <>
            <Label>Waiting for your score</Label>
            {view.waiting.slice(0, 3).map((place) => {
              const v = visits.find((x) => x.userId === meId && x.placeId === place.id);
              return (
                <View key={place.id} style={[styles.card, { backgroundColor: p.fill }]}>
                  <Pressable onPress={() => showPlace(place.id)}>
                    <Text style={[styles.cardTitle, { color: p.ink }]}>{place.name}</Text>
                    <Text style={[styles.cardBody, { color: p.ink2 }]}>
                      You were here{v?.firstVisitedOn ? ` ${shortDate(v.firstVisitedOn)}` : ''}. How was it?
                    </Text>
                  </Pressable>
                  <View style={{ marginTop: 10 }}>
                    <ScoreRow compact value={undefined} onCommit={(s) => s !== null && api.rescore(place.id, s)} />
                  </View>
                </View>
              );
            })}
          </>
        )}

        {/* The feed: what friends have been up to, newest first; your list sits between the first few and the rest. */}
        <Label>Lately</Label>
        {view.feed.length === 0 ? (
          <View style={styles.feedEmpty}>
            <Text style={[styles.feedEmptyText, { color: p.ink2 }]}>When friends add places, they show up here: where they went, what they gave it, what they said.</Text>
            <Pressable onPress={() => shareInvite(meHandle)} hitSlop={8} accessibilityRole="button">
              <Text style={[styles.rowLink, { color: p.ink }]}>Invite a friend</Text>
            </Pressable>
          </View>
        ) : (
          view.feed.slice(0, 3).map((f) => <FeedRow key={f.key} item={f} now={now} />)
        )}

        <ToTryRow items={tryList} total={view.want.length} />

        <ListsRow lists={lists ?? []} places={places} />

        {view.feed.length > 3 && (
          <>
            <View style={styles.feedGap} />
            {view.feed.slice(3, allFeed ? undefined : 10).map((f) => (
              <FeedRow key={f.key} item={f} now={now} />
            ))}
            {!allFeed && view.feed.length > 10 && (
              <Pressable onPress={() => setAllFeed(true)} style={styles.feedMore} hitSlop={8} accessibilityRole="button">
                <Text style={[styles.rowLink, { color: p.ink2 }]}>More from friends</Text>
              </Pressable>
            )}
          </>
        )}

        {!empty && (
          <>
            {view.memory && places.has(view.memory.thought.placeId) && (
              <>
                <Label>Remember this</Label>
                <Pressable
                  onPress={() => showPlace(view.memory!.thought.placeId)}
                  style={({ pressed }) => [styles.memory, { opacity: pressed ? 0.8 : 1 }]}
                >
                  {view.memory.thought.photo && <Photo uri={view.memory.thought.photo} size={92} />}
                  <View style={{ flex: 1 }}>
                    <Postmark>
                      {view.memory.when} at {places.get(view.memory.thought.placeId)!.name}
                    </Postmark>
                    {view.memory.thought.body ? <Quote style={styles.memoryQuote}>{view.memory.thought.body}</Quote> : null}
                  </View>
                </Pressable>
              </>
            )}

            <Label>Your New York</Label>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
              <Chip on={!filtered} label="All" onPress={() => setFilter({ hood: null, category: null })} />
              {view.options.hoods.slice(0, 8).map((h) => (
                <Chip key={h.id} on={filter.hood === h.id} label={h.name} count={h.count} onPress={() => setFilter((f) => ({ ...f, hood: f.hood === h.id ? null : h.id }))} />
              ))}
              <View style={[styles.chipDivider, { backgroundColor: p.hairline }]} />
              {view.options.categories.map((c) => (
                <Chip
                  key={c.category}
                  on={filter.category === c.category}
                  label={categoryLabel[c.category]}
                  onPress={() => setFilter((f) => ({ ...f, category: f.category === c.category ? null : c.category }))}
                />
              ))}
            </ScrollView>
            {filtered && (
              <Text style={[styles.summary, { color: p.ink }]}>
                {diary.count} {diary.count === 1 ? 'place' : 'places'}
                {filterWords ? ` ${filterWords}` : ''}.
                {diary.best?.score !== null && diary.best ? ` Your best: ${diary.best.place.name}, a ${formatScore(diary.best.score!)}.` : ''}
              </Text>
            )}
            {diary.months.length === 0 && <Text style={[styles.none, { color: p.ink2 }]}>Nothing here yet.</Text>}
            {diary.months.map((m) => (
              <View key={m.key}>
                {/* Tap a month for its recap (app/recap): the card you can share. */}
                <Pressable
                  onPress={() => router.push({ pathname: '/recap', params: { month: m.key } })}
                  hitSlop={6}
                  style={styles.monthRow}
                  accessibilityRole="button"
                  accessibilityLabel={`Your ${m.name}`}
                >
                  <Text style={[styles.month, styles.monthText, { color: p.ink3 }]}>{m.name}</Text>
                  <View style={styles.monthChevron}>
                    <Icon name="chevron-right" size={15} color={p.ink3} />
                  </View>
                </Pressable>
                {m.entries.map((e) => {
                  const takes = friendsAt(e.place.id, meId, visits, thoughts, people);
                  // One tap opens the place itself: your notes, its hours and links, and what
                  // friends who went shared. Closing the card comes back here.
                  return (
                  <View key={e.key} style={[styles.entry, { borderBottomColor: p.hairline }]}>
                  <Pressable
                    onPress={() => showPlace(e.place.id)}
                    style={({ pressed }) => [pressed && { opacity: 0.7 }]}
                    accessibilityRole="button"
                    accessibilityHint="Opens the place: your notes, its hours, and the friends who went."
                  >
                    <View style={styles.entryRow}>
                      <View style={{ flex: 1 }}>
                        <View style={styles.entryHead}>
                          <ScoreChip score={e.score} size="sm" />
                          <Text style={[styles.entryName, { color: p.ink }]} numberOfLines={1}>
                            {e.place.name}
                          </Text>
                          <Postmark>{shortDate(e.on)}</Postmark>
                        </View>
                        {/* What it is and where, always; your note under it (Robert, Oct 22, 2026). */}
                        <Text style={[styles.entryMeta, { color: p.ink2 }]}>
                          {[diaryDetails.get(e.place.id)?.detail ?? kindLabel(e.place.kind, e.place.category, categoryLabel), neighborhoodById(e.place.neighborhoodId)?.name]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                        {e.said ? <Quote style={styles.entryQuote}>{e.said}</Quote> : null}
                      </View>
                      {e.photo && <Photo uri={e.photo} size={56} />}
                    </View>
                    {takes.length > 0 && (
                      <View style={styles.faces}>
                        {takes.slice(0, 3).map((t, i) => (
                          <View key={t.person.id} style={[styles.face, { marginLeft: i ? -6 : 0, borderColor: p.bg }]}>
                            <Avatar person={t.person} size={20} glow={false} />
                          </View>
                        ))}
                        <Text style={[styles.facesText, { color: p.ink3 }]}>
                          {takes.length === 1 ? `${takes[0].person.name} went` : `${takes.length} friends went`}
                        </Text>
                      </View>
                    )}
                  </Pressable>
                  </View>
                  );
                })}
              </View>
            ))}

            {view.edges.length > 0 && !filtered && (
              <>
                <Label>The edges of your map</Label>
                {view.edges.map((e) => (
                  <Pressable
                    key={e.hood.id}
                    onPress={() => openOnMap({ hood: e.hood.id })}
                    style={({ pressed }) => [styles.row, { borderBottomColor: p.hairline }, pressed && { backgroundColor: p.fill }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.edgeName, { color: p.ink }]}>{e.hood.name}</Text>
                      <Text style={[styles.rowMeta, { color: p.ink2 }]}>
                        {e.friend ? `${e.friend.name}’s ${formatScore(e.friend.score)} is there: ${e.friend.place}.` : `Next to ${e.next}, where you’ve been.`}
                      </Text>
                    </View>
                    {/* Pinky+ plans a first afternoon there, shown only once you subscribe (Robert,
                        Oct 12, 2026). The row itself always shows the neighborhood. */}
                    {PLUS_ON && (!PAYWALL_ON || plusActive) && (
                      <Pressable
                        onPress={() => openOnMap({ ask: `A first afternoon in ${e.hood.name}: somewhere to start, somewhere to eat` })}
                        hitSlop={8}
                        style={({ pressed }) => [styles.planHere, { borderColor: p.hairline, opacity: pressed ? 0.6 : 1 }]}
                        accessibilityRole="button"
                        accessibilityLabel={`Plan an afternoon in ${e.hood.name}`}
                      >
                        <Icon name="creation" size={14} color={p.ink} />
                        <Text style={[styles.planHereText, { color: p.ink }]}>Plan it</Text>
                      </Pressable>
                    )}
                  </Pressable>
                ))}
              </>
            )}
            {/* Pinky+ goes last: Home is about your own map first (Robert, Oct 12, 2026). */}
            {PLUS_ON && <PlanCard ask={ask} />}
          </>
        )}
      </ScrollView>
      <TopEdge />
    </View>
    </>
  );
}

function Chip({ on, label, count, onPress }: { on: boolean; label: string; count?: number; onPress: () => void }) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={({ pressed }) => [styles.chip, on ? { backgroundColor: p.ink } : { borderColor: p.hairline, borderWidth: StyleSheet.hairlineWidth }, { opacity: pressed ? 0.7 : 1 }]}
    >
      <Text style={[styles.chipText, { color: on ? p.bg : p.ink }]}>{label}</Text>
      {count !== undefined && <Text style={[styles.chipCount, { color: on ? p.bg : p.ink3 }]}>{count}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  head: { paddingHorizontal: 20 },
  title: { ...fonts.display, fontSize: 36, lineHeight: 40, letterSpacing: -1.2 },
  lede: { fontSize: 16, lineHeight: 22, marginTop: 6 },
  label: { paddingHorizontal: 20, marginTop: 30, marginBottom: 8, fontSize: 13.5 },
  tryHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingRight: 20 },
  tryLabel: { flex: 1 },
  tryRow: { paddingHorizontal: 16, gap: 10 },
  tryCard: { width: 158, minHeight: 150, padding: 14, borderRadius: radius.lg },
  tryMore: { alignItems: 'flex-start', justifyContent: 'center', gap: 6, borderWidth: StyleSheet.hairlineWidth, backgroundColor: 'transparent' },
  tryGlyph: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  tryName: { ...fonts.display, fontSize: 18, lineHeight: 22, letterSpacing: -0.3 },
  tryMeta: { fontSize: 13, marginTop: 4 },
  tryFoot: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 'auto', paddingTop: 10 },
  tryFootText: { fontSize: 13, flexShrink: 1 },
  listGlyphs: { flexDirection: 'row', alignItems: 'center', height: 34, marginBottom: 10 },
  listGlyph: { width: 30, height: 30, borderRadius: 15, padding: 2 },
  listGlyphIn: { flex: 1, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  tryEmpty: { paddingHorizontal: 20, fontSize: 14.5, lineHeight: 20 },
  faces: { flexDirection: 'row', alignItems: 'center', marginTop: 8 },
  face: { borderWidth: 1.5, borderRadius: 12 },
  facesText: { fontSize: 12.5, marginLeft: 8 },
  topLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  dots: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  empty: { paddingHorizontal: 20 },
  emptyTitle: { ...fonts.display, fontSize: 36, lineHeight: 40, letterSpacing: -1.2, marginTop: -2 },
  emptyBody: { fontSize: 16.5, lineHeight: 23, marginTop: 12 },
  primary: { height: 50, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', marginTop: 22 },
  primaryText: { fontSize: 16.5 },
  link: { fontSize: 14.5, textAlign: 'center', marginTop: 16, textDecorationLine: 'underline' },
  card: { marginHorizontal: 16, marginBottom: 10, padding: 16, borderRadius: radius.lg },
  cardTitle: { ...fonts.display, fontSize: 22, letterSpacing: -0.5 },
  cardBody: { fontSize: 14.5, marginTop: 2 },
  tonight: {
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tonightText: { ...fonts.quote, flex: 1, fontSize: 18, lineHeight: 24 },
  planBlur: { borderRadius: radius.lg, overflow: 'hidden' },
  planLock: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  planLockDot: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 20, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  rowName: { ...fonts.display, fontSize: 20, letterSpacing: -0.4, marginTop: 3 },
  rowMeta: { fontSize: 13.5, marginTop: 2 },
  rowLink: { fontSize: 14, textDecorationLine: 'underline' },
  feedRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginHorizontal: 20, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  feedBody: { flex: 1, gap: 2 },
  feedWho: { fontSize: 13.5 },
  feedPlace: { ...fonts.display, fontSize: 20, lineHeight: 25, letterSpacing: -0.4, marginTop: 2 },
  feedMeta: { fontSize: 13.5, marginBottom: 2 },
  feedQuote: { fontSize: 16.5, lineHeight: 23, marginTop: 6, marginBottom: 4 },
  feedSide: { alignItems: 'center', gap: 14, paddingTop: 2 },
  feedGap: { height: 8 },
  feedMore: { paddingHorizontal: 20, paddingVertical: 14 },
  feedEmpty: { paddingHorizontal: 20, gap: 10 },
  feedEmptyText: { fontSize: 14.5, lineHeight: 20 },
  memory: { flexDirection: 'row', gap: 14, marginHorizontal: 20 },
  memoryQuote: { fontSize: 19, lineHeight: 26, marginTop: 6 },
  filters: { paddingHorizontal: 16, gap: 8, alignItems: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 13, borderRadius: radius.pill },
  chipText: { fontSize: 14.5 },
  chipCount: { fontSize: 13 },
  chipDivider: { width: StyleSheet.hairlineWidth, height: 20, marginHorizontal: 4 },
  summary: { ...fonts.quote, fontSize: 18, lineHeight: 25, paddingHorizontal: 20, marginTop: 14 },
  none: { paddingHorizontal: 20, paddingVertical: 16, fontSize: 15 },
  month: { paddingHorizontal: 20, marginTop: 20, marginBottom: 2, fontSize: 13.5 },
  monthRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start' },
  monthText: { paddingRight: 2 },
  monthChevron: { marginTop: 20, marginBottom: 2 },
  recap: { marginHorizontal: 16, marginTop: 22, padding: 18, borderRadius: radius.lg },
  recapKicker: { fontSize: 13.5 },
  recapTitle: { ...fonts.display, fontSize: 30, lineHeight: 34, letterSpacing: -0.9, marginTop: 2 },
  recapSub: { fontSize: 14.5, marginTop: 4 },
  entry: { marginHorizontal: 20, paddingVertical: 13, borderBottomWidth: StyleSheet.hairlineWidth },
  entryRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  entryHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  entryName: { flex: 1, fontSize: 17, letterSpacing: -0.2 },
  entryQuote: { marginTop: 6 },
  entryMeta: { fontSize: 13.5, marginTop: 4 },
  edgeName: { ...fonts.display, fontSize: 21, letterSpacing: -0.5 },
  planHere: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, height: 30, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth },
  planHereText: { fontSize: 13.5 },
});
