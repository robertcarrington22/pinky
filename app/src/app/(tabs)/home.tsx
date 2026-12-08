// Home, top to bottom (Robert, Dec 8, 2026): who and where you are; one thing to do, only when
// there is one (features/home/slot); To try; what friends are saying; your places, filtered from
// one dropdown (features/home/YourPlaces); your lists; one thing you wrote, brought back; and the
// month that just ended. Every section hides when it has nothing to say. Logic: lib/home.ts.
import * as Location from 'expo-location';
import { router, useScrollToTop } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { CategoryGlyph, Icon } from '@/components/Glyph';
import { Photo } from '@/components/Photo';
import { ScoreRow } from '@/components/ScoreRow';
import { Postmark, Quote, ScoreChip } from '@/components/Signature';
import { Text } from '@/components/Text';
import { usePlaceDetails } from '@/data/details';
import { shareInvite } from '@/data/invite';
import { usePlaceSummary } from '@/data/summaries';
import { api, useStore } from '@/data/store';
import { FromPhotos } from '@/features/home/FromPhotos';
import { PlaceSheet, showPlace } from '@/features/home/PlaceSheet';
import { ContextSlot, useSlot } from '@/features/home/slot';
import { YourPlaces } from '@/features/home/YourPlaces';
import { SentToYou } from '@/features/home/SentToYou';
import { YoureAt } from '@/features/home/YoureAt';
import { openOnMap } from '@/features/map/openOnMap';
import { YouMenu } from '@/features/menu/YouMenu';
import { useTabBarHeight } from '@/features/tabs/TabBar';
import { TopEdge } from '@/features/chrome/TopEdge';
import { monthName, shortDate, weekLabel } from '@/lib/dates';
import { friendsFeed, greeting, rememberThis, toTry, waitingForScore, type FeedItem, type TryItem } from '@/lib/home';
import { kindLabel } from '@/lib/kinds';
import { formatMiles } from '@/lib/list';
import { neighborhoodAt, neighborhoodById } from '@/lib/neighborhoods';
import { cardModel } from '@/lib/placeCard';
import { lastMonth, monthRecap, showRecapCard } from '@/lib/recap';
import { formatScore } from '@/lib/score';
import type { LatLng, Place, PlaceList } from '@/lib/types';
import { count } from '@/lib/words';
import { categoryColor, categoryLabel, fonts, onPhoto, radius, usePalette } from '@/theme';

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
 * Each card wears the place's cover from its directory card (the same photo or logo the place
 * sheet opens with, credited); without one it keeps the category icon (Robert, Dec 8, 2026).
 * Empty, it says how to start one.
 */
function ToTryRow({ items, total }: { items: TryItem[]; total: number }) {
  const p = usePalette();
  const details = usePlaceDetails(items.map((t) => ({ key: t.place.id, name: t.place.name, coord: t.place.coord, category: t.place.category })));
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
          {items.map((t) => (
            <TryCard key={t.place.id} t={t} poiId={details.get(t.place.id)?.poiId} />
          ))}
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

/** One place on your To try row: its cover when the directory has one, else its category icon. */
function TryCard({ t, poiId }: { t: TryItem; poiId: string | undefined }) {
  const p = usePalette();
  const cover = cardModel(usePlaceSummary(poiId), { day: 0, minute: 0 }).cover;
  const c = categoryColor[t.place.category];
  const hood = neighborhoodById(t.place.neighborhoodId)?.name;
  return (
    <Pressable
      onPress={() => showPlace(t.place.id)}
      style={({ pressed }) => [styles.tryCard, { backgroundColor: p.fill, opacity: pressed ? 0.75 : 1 }]}
      accessibilityRole="button"
      accessibilityLabel={`${t.place.name}${hood ? `, ${hood}` : ''}`}
    >
      {cover ? (
        <View style={[styles.tryCover, { backgroundColor: cover.tint ?? p.hairline }]}>
          <Image source={{ uri: cover.url }} style={cover.fill ? StyleSheet.absoluteFill : styles.tryBadge} resizeMode={cover.fill ? 'cover' : 'contain'} accessibilityLabel={cover.credit} />
          <View style={[styles.tryCredit, { backgroundColor: onPhoto.scrim }]}>
            <Text style={[styles.tryCreditText, { color: onPhoto.ink }]} numberOfLines={1}>
              {cover.credit}
            </Text>
          </View>
        </View>
      ) : (
        <View style={[styles.tryGlyph, { backgroundColor: c + '1F' }]}>
          <CategoryGlyph category={t.place.category} kind={t.place.kind} size={17} color={c} />
        </View>
      )}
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
}

function Label({ children }: { children: string }) {
  const p = usePalette();
  return <Text style={[styles.label, { color: p.ink3 }]}>{children}</Text>;
}

/** A visit waiting for your score, one at a time; the next shows once you score this one. */
function WaitingCard({ place, on }: { place: Place | null; on: string | null }) {
  const p = usePalette();
  // Home shows one card at a time (features/home/slot): this one comes last.
  const shows = useSlot('score', !!place);
  if (!shows || !place) return null;
  return (
    <View style={[styles.card, styles.slotCard, { backgroundColor: p.fill }]}>
      <Pressable onPress={() => showPlace(place.id)} accessibilityRole="button">
        <Postmark>{on ? `Waiting for your score · went ${shortDate(on)}` : 'Waiting for your score'}</Postmark>
        <Text style={[styles.cardTitle, { color: p.ink }]}>{place.name}</Text>
      </Pressable>
      <View style={{ marginTop: 10 }}>
        <ScoreRow key={place.id} compact value={undefined} onCommit={(s) => s !== null && api.rescore(place.id, s)} />
      </View>
    </View>
  );
}

export default function Home() {
  const p = usePalette();
  const scrollRef = useRef<ScrollView>(null);
  useScrollToTop(scrollRef);
  // The ⋯ menu: you, From Beli, invite, settings, help (features/menu/YouMenu).
  const [menu, setMenu] = useState(false);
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

  const view = useMemo(() => {
    const mine = visits.filter((v) => v.userId === meId && places.has(v.placeId));
    const been = mine.filter((v) => v.status === 'been');
    const want = mine.filter((v) => v.status === 'want');
    const latest = [...been].sort((a, b) => (b.firstVisitedOn ?? '').localeCompare(a.firstVisitedOn ?? ''))[0];
    const known = new Set(been.map((v) => places.get(v.placeId)!.neighborhoodId));
    const waiting = waitingForScore(meId, visits, places)[0] ?? null;
    return {
      been,
      want,
      latestHood: latest ? neighborhoodById(places.get(latest.placeId)!.neighborhoodId)?.name ?? null : null,
      known,
      waiting,
      waitingOn: waiting ? (mine.find((v) => v.placeId === waiting.id)?.firstVisitedOn ?? null) : null,
      feed: friendsFeed(meId, visits, thoughts, people, places, now),
      memory: rememberThis(meId, thoughts, now),
    };
  }, [visits, places, thoughts, people, meId, now]);

  const hood = (here && neighborhoodAt(here)?.name) || view.latestHood;
  const tryList = useMemo(() => toTry(meId, visits, places, people, here ?? null), [meId, visits, places, people, here]);
  const [allFeed, setAllFeed] = useState(false);
  const meHandle = people.find((x) => x.id === meId)?.handle;

  const months = monthsSince(movedIn ?? new Date().toISOString().slice(0, 10));
  // The month that just ended, in the first week of the next (lib/recap).
  const recapCard = useMemo(() => {
    const today = now.toISOString().slice(0, 10);
    const r = monthRecap(meId, visits, thoughts, places, lastMonth(today), (id) => neighborhoodById(id)?.name);
    return showRecapCard(today, r) ? r : null;
  }, [meId, visits, thoughts, places, now]);
  const empty = view.been.length === 0;
  const feedShown = allFeed ? view.feed : view.feed.slice(0, 3);

  return (
    <>
    <PlaceSheet />
    <YouMenu visible={menu} onClose={() => setMenu(false)} />
    {/* Tap Home again to come back to the top (useScrollToTop). */}
    <View style={styles.screen}>
      <ScrollView ref={scrollRef} style={{ backgroundColor: p.bg }} contentContainerStyle={{ paddingTop: insets.top + 18, paddingBottom: bottom + 36 }}>
        {/* 1. Who and where you are. */}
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

        {/* 2. One thing to do, only when there is one: where you are, your photos, something
            sent to you, a visit to score (features/home/slot picks the first that has something). */}
        <ContextSlot>
          <YoureAt />
          <FromPhotos />
          <SentToYou />
          <WaitingCard place={empty ? null : view.waiting} on={view.waitingOn} />
        </ContextSlot>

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

        {/* 3. To try. Friends show up from day one: an empty map still gets To try and the feed,
            so an invited friend's first look is their friend's New York, not one button. */}
        <ToTryRow items={tryList} total={view.want.length} />

        {/* 4. What friends are saying: the newest three, the rest one tap away. */}
        <View style={styles.tryHead}>
          <Text style={[styles.label, styles.tryLabel, { color: p.ink3 }]}>What friends are saying</Text>
          {view.feed.length > 3 && (
            <Pressable onPress={() => setAllFeed((a) => !a)} hitSlop={10} accessibilityRole="button">
              <Text style={[styles.rowLink, { color: p.ink2 }]}>{allFeed ? 'Less' : 'All'}</Text>
            </Pressable>
          )}
        </View>
        {view.feed.length === 0 ? (
          <View style={styles.feedEmpty}>
            <Text style={[styles.feedEmptyText, { color: p.ink2 }]}>When friends add places, they show up here: where they went, what they gave it, what they said.</Text>
            <Pressable onPress={() => shareInvite(meHandle)} hitSlop={8} accessibilityRole="button">
              <Text style={[styles.rowLink, { color: p.ink }]}>Invite a friend</Text>
            </Pressable>
          </View>
        ) : (
          feedShown.map((f) => <FeedRow key={f.key} item={f} now={now} />)
        )}

        {/* 5. Your places, with the one dropdown filter (features/home/YourPlaces). */}
        <YourPlaces />

        {/* 6. Your lists. */}
        <ListsRow lists={lists ?? []} places={places} />

        {/* 7. One thing you wrote, brought back. */}
        {!empty && view.memory && places.has(view.memory.thought.placeId) && (
          <>
            <Label>Remember this</Label>
            <Pressable onPress={() => showPlace(view.memory!.thought.placeId)} style={({ pressed }) => [styles.memory, { opacity: pressed ? 0.8 : 1 }]}>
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

        {/* 8. The month that just ended, the first week of the next: tap for the card you can share. */}
        {recapCard && (
          <Pressable
            onPress={() => router.push({ pathname: '/recap', params: { month: recapCard.month } })}
            style={({ pressed }) => [styles.recap, { backgroundColor: p.ink, opacity: pressed ? 0.85 : 1 }]}
            accessibilityRole="button"
          >
            <View style={{ flex: 1 }}>
              <Text style={[styles.recapKicker, { color: p.bg, opacity: 0.7 }]}>Your {monthName(`${recapCard.month}-01`)}</Text>
              <Text style={[styles.recapTitle, { color: p.bg }]}>
                {count(recapCard.newPlaces, 'new place')}
                {recapCard.best ? `, your best ${recapCard.best.place.name}` : ''}
              </Text>
            </View>
            <Icon name="arrow-right" size={20} color={p.bg} />
          </Pressable>
        )}
      </ScrollView>
      <TopEdge />
    </View>
    </>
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
  tryCard: { width: 158, minHeight: 150, padding: 14, borderRadius: radius.lg, overflow: 'hidden' },
  tryMore: { alignItems: 'flex-start', justifyContent: 'center', gap: 6, borderWidth: StyleSheet.hairlineWidth, backgroundColor: 'transparent' },
  tryCover: { height: 96, marginTop: -14, marginHorizontal: -14, marginBottom: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  tryBadge: { width: 96, height: 64 },
  tryCredit: { position: 'absolute', left: 6, bottom: 6, maxWidth: 146, paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.pill },
  tryCreditText: { fontSize: 9.5, lineHeight: 12 },
  tryGlyph: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  tryName: { ...fonts.display, fontSize: 18, lineHeight: 22, letterSpacing: -0.3 },
  tryMeta: { fontSize: 13, marginTop: 4 },
  tryFoot: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 'auto', paddingTop: 10 },
  tryFootText: { fontSize: 13, flexShrink: 1 },
  listGlyphs: { flexDirection: 'row', alignItems: 'center', height: 34, marginBottom: 10 },
  listGlyph: { width: 30, height: 30, borderRadius: 15, padding: 2 },
  listGlyphIn: { flex: 1, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  tryEmpty: { paddingHorizontal: 20, fontSize: 14.5, lineHeight: 20 },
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
  rowLink: { fontSize: 14, textDecorationLine: 'underline' },
  feedRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginHorizontal: 20, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  feedBody: { flex: 1, gap: 2 },
  feedWho: { fontSize: 13.5 },
  feedPlace: { ...fonts.display, fontSize: 20, lineHeight: 25, letterSpacing: -0.4, marginTop: 2 },
  feedMeta: { fontSize: 13.5, marginBottom: 2 },
  feedQuote: { fontSize: 16.5, lineHeight: 23, marginTop: 6, marginBottom: 4 },
  feedSide: { alignItems: 'center', gap: 14, paddingTop: 2 },
  feedEmpty: { paddingHorizontal: 20, gap: 10 },
  feedEmptyText: { fontSize: 14.5, lineHeight: 20 },
  memory: { flexDirection: 'row', gap: 14, marginHorizontal: 20 },
  memoryQuote: { fontSize: 19, lineHeight: 26, marginTop: 6 },
  recap: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 16, marginTop: 30, padding: 18, borderRadius: radius.lg },
  slotCard: { marginTop: 22, marginBottom: 0 },
  recapKicker: { fontSize: 13.5 },
  recapTitle: { ...fonts.display, fontSize: 21, lineHeight: 26, letterSpacing: -0.5, marginTop: 2 },
});
