// What the sheet shows for each lens when nothing is selected.
import { useMemo } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Text } from '@/components/Text';
import { Avatar } from '@/components/Avatar';
import { CategoryGlyph, Icon } from '@/components/Glyph';
import { PlaceRow } from '@/components/PlaceRow';
import type { State } from '@/data/store';
import { monthName, shortDate } from '@/lib/dates';
import type { MapItem } from '@/lib/lens';
import { expertLine, whoKnows } from '@/lib/experts';
import { distanceM } from '@/lib/geo';
import { NEIGHBORHOODS, neighborhoodAt, neighborhoodById } from '@/lib/neighborhoods';
import { highlight, searchPeople, searchPlaces } from '@/lib/search';
import { useCitySearch, withoutMine } from '@/data/citySearch';
import { usePlaceDetails } from '@/data/details';
import { useDirectorySearch } from '@/data/directorySearch';
import { CITY } from '@/lib/city';
import { hoursAt, hoursLine, openLate, parseHours, whenIn } from '@/lib/hours';
import { kindLabel } from '@/lib/kinds';
import { fitsType, isStructured, parseQuery, withoutTag, type Query } from '@/lib/query';
import { heat } from '@/lib/heat';
import { formatScore } from '@/lib/score';
import { formatMiles } from '@/lib/list';
import type { Poi } from '@/lib/poi';
import type { FriendPick } from '@/lib/picks';
import { overlap } from '@/lib/taste';
import { count } from '@/lib/words';
import { scoresFor } from '@/lib/lens';
import type { LatLng, Neighborhood, Person, Place } from '@/lib/types';
import { categoryColor, categoryLabel, fonts, radius, usePalette } from '@/theme';

import { api } from '@/data/store';
import { removeWithUndo } from '@/features/undo/UndoBar';

import { Empty, SectionLabel, SheetTitle } from './ui';

type Select = (placeId: string) => void;

export function YouPanel({ s, onSelect, onOpenList }: { s: State; onSelect: Select; onOpenList: () => void }) {
  const p = usePalette();
  const mine = s.visits.filter((v) => v.userId === s.meId);
  const been = mine.filter((v) => v.status === 'been');
  const want = mine.filter((v) => v.status === 'want').sort((a, b) => (b.listedOn ?? '').localeCompare(a.listedOn ?? ''));
  const checkedOff = mine.filter((v) => v.status === 'been' && v.checkedOffOn).length;
  const hoods = new Set(been.map((v) => s.places.get(v.placeId)?.neighborhoodId).filter(Boolean));
  const thoughts = s.thoughts
    .filter((t) => t.userId === s.meId)
    .sort((a, b) => b.visitedOn.localeCompare(a.visitedOn))
    .slice(0, 12);

  return (
    <View>
      <SheetTitle
        title="Your New York"
        subtitle={`${count(been.length, 'place')} · ${count(hoods.size, 'neighborhood')}${s.movedIn ? ` · since ${monthName(s.movedIn)}` : ''}`}
      />
      <Pressable
        onPress={onOpenList}
        style={({ pressed }) => [styles.listButton, { backgroundColor: p.fill, borderColor: p.hairline, opacity: pressed ? 0.7 : 1 }]}
        accessibilityRole="button"
        accessibilityLabel={`Your list, ${want.length} to try`}
      >
        <View style={[styles.listIcon, { backgroundColor: p.ink }]}>
          <Icon name="format-list-checks" size={20} color={p.bg} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.listTitle, { color: p.ink }]}>Your list</Text>
          <Text style={[styles.listSub, { color: p.ink2 }]} numberOfLines={1}>
            {want.length} to try
            {checkedOff > 0 ? ` · ${checkedOff} checked off` : ''}
            {want.length > 0 ? ` · ${want.slice(0, 2).map((v) => s.places.get(v.placeId)?.name).filter(Boolean).join(', ')}` : ''}
          </Text>
        </View>
        <Icon name="chevron-right" size={22} color={p.ink3} />
      </Pressable>
      <SectionLabel>What you thought</SectionLabel>
      {thoughts.length === 0 && <Empty>Press and hold anywhere on the map to add the first place you loved.</Empty>}
      {thoughts.map((t) => {
        const place = s.places.get(t.placeId);
        if (!place) return null;
        return (
          <Pressable key={t.id} onPress={() => onSelect(t.placeId)} style={({ pressed }) => [styles.thought, pressed && { backgroundColor: p.fill }]}>
            <View style={[styles.quoteBar, { backgroundColor: categoryColor[place.category] }]} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.quote, { color: p.ink }]}>{t.body}</Text>
              <Text style={[styles.meta, { color: p.ink2 }]}>
                <Text style={{ fontWeight: '600', color: p.ink }}>{place.name}</Text> · {shortDate(t.visitedOn)}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * The sheet pulled up on your map: the places in view right now, your best first, like
 * a map app's list of what's on screen. Your list is one tap away.
 */
export function InViewPanel({
  s,
  title,
  items,
  onSelect,
  onOpenList,
}: {
  s: State;
  title: string;
  items: MapItem[];
  onSelect: Select;
  onOpenList: () => void;
}) {
  const p = usePalette();
  const want = s.visits.filter((v) => v.userId === s.meId && v.status === 'want').length;
  const been = items.filter((i) => i.role === 'mine').sort((a, b) => (b.myScore ?? -1) - (a.myScore ?? -1) || a.place.name.localeCompare(b.place.name));
  return (
    <View>
      <SheetTitle title={title} subtitle={been.length ? `${been.length} of your places here` : 'None of your places here yet'} />
      <Pressable
        onPress={onOpenList}
        style={({ pressed }) => [styles.listButton, { backgroundColor: p.fill, borderColor: p.hairline, opacity: pressed ? 0.7 : 1, marginTop: 0, marginBottom: 6 }]}
        accessibilityRole="button"
        accessibilityLabel={`Your list, ${want} to try`}
      >
        <View style={[styles.listIcon, { backgroundColor: p.ink }]}>
          <Icon name="format-list-checks" size={20} color={p.bg} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.listTitle, { color: p.ink }]}>Your list</Text>
          <Text style={[styles.listSub, { color: p.ink2 }]}>{want} to try</Text>
        </View>
        <Icon name="chevron-right" size={22} color={p.ink3} />
      </Pressable>
      {been.length === 0 && <Empty>Press and hold anywhere on the map to add a place you went.</Empty>}
      {been.map((i) => (
        <PlaceRow key={i.place.id} place={i.place} trailing={i.myScore ?? '?'} onPress={() => onSelect(i.place.id)} />
      ))}
    </View>
  );
}

export function PersonPanel({ s, person, items, onSelect, onFitShared }: {
  s: State;
  person: Person;
  items: MapItem[];
  onSelect: Select;
  onFitShared: () => void;
}) {
  const p = usePalette();
  const o = useMemo(() => overlap(scoresFor(s.meId, s.visits), scoresFor(person.id, s.visits)), [s.visits, s.meId, person.id]);
  const discoveries = items
    .filter((i) => i.role === 'theirs' && (i.theirScore ?? 0) >= 8)
    .sort((a, b) => (b.theirScore ?? 0) - (a.theirScore ?? 0));
  const shared = items.filter((i) => i.role === 'both').sort((a, b) => (b.myScore ?? 0) + (b.theirScore ?? 0) - (a.myScore ?? 0) - (a.theirScore ?? 0));
  return (
    <View>
      <Pressable onPress={onFitShared}>
        <SheetTitle
          title={person.name}
          subtitle={
            <Text>
              <Text style={{ color: p.accent, fontWeight: '600' }}>{o.inCommon} in common</Text>
              {' · '}
              {o.match === null ? 'match after 3 shared' : `${o.match}% match`}
            </Text>
          }
        />
      </Pressable>
      <SectionLabel>{person.name} loves, you haven&apos;t been</SectionLabel>
      {discoveries.length === 0 && <Empty>You&apos;ve been everywhere {person.name} loves.</Empty>}
      {discoveries.slice(0, 12).map((i) => (
        <PlaceRow key={i.place.id} place={i.place} trailing={i.theirScore} onPress={() => onSelect(i.place.id)} />
      ))}
      {shared.length > 0 && <SectionLabel>You both went</SectionLabel>}
      {shared.slice(0, 12).map((i) => (
        <PlaceRow
          key={i.place.id}
          place={i.place}
          trailing={i.theirScore}
          subtitle={`You gave it ${i.myScore !== null ? formatScore(i.myScore) : '?'}`}
          onPress={() => onSelect(i.place.id)}
        />
      ))}
    </View>
  );
}

export function FriendsPanel({ s, items, onSelect }: { s: State; items: MapItem[]; onSelect: Select }) {
  const top = items
    .filter((i) => i.role !== 'context')
    .sort((a, b) => b.friendIds.length - a.friendIds.length || (b.theirScore ?? 0) - (a.theirScore ?? 0))
    .slice(0, 15);
  const name = (id: string) => s.people.find((x) => x.id === id)?.name ?? '';
  return (
    <View>
      <SheetTitle title="Your friends' New York" subtitle={`${count(s.people.length - 1, 'friend')} · ${count(items.filter((i) => i.role !== 'context').length, 'place')}`} />
      <SectionLabel>Most loved by your friends</SectionLabel>
      {top.map((i) => (
        <PlaceRow
          key={i.place.id}
          place={i.place}
          trailing={i.theirScore}
          trailingAccent={i.role === 'both'}
          subtitle={`${name(i.friendIds[0])}${i.friendIds.length > 1 ? ` +${i.friendIds.length - 1}` : ''} · ${neighborhoodById(i.place.neighborhoodId)?.name ?? ''}`}
          onPress={() => onSelect(i.place.id)}
        />
      ))}
    </View>
  );
}

/**
 * Friends' picks, nearest first: what friends gave 8 or more that you haven't been to, with
 * who loved it and how far it is. One tap adds one to your list; tap the row for the card.
 */
export function PicksPanel({ s, picks, onSelect }: { s: State; picks: FriendPick[]; onSelect: Select }) {
  const p = usePalette();
  const name = (id: string) => s.people.find((x) => x.id === id)?.name ?? '';
  return (
    <View>
      <SheetTitle title="Nearest first" subtitle="Places friends gave 8 or more that you haven’t been to" />
      {picks.length === 0 && <Empty>No picks yet. When friends score a place 8 or more, it shows up here.</Empty>}
      {picks.slice(0, 30).map((pk) => (
        <PlaceRow
          key={pk.place.id}
          place={pk.place}
          trailing={pk.best}
          subtitle={[
            pk.lovers
              .slice(0, 2)
              .map((l) => `${name(l.userId)} ${formatScore(l.score)}`)
              .join(' · ') + (pk.lovers.length > 2 ? ` +${pk.lovers.length - 2}` : ''),
            formatMiles(pk.distanceM),
            pk.listed ? 'on your list' : null,
          ]
            .filter(Boolean)
            .join(' · ')}
          onPress={() => onSelect(pk.place.id)}
          accessory={
            <Pressable
              onPress={() => (pk.listed ? removeWithUndo(pk.place.id, pk.place.name) : api.wantToGo(pk.place.id))}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityState={{ selected: pk.listed }}
              accessibilityLabel={pk.listed ? 'On your list. Tap to remove.' : `Add ${pk.place.name} to your list`}
              style={[styles.pickSave, pk.listed ? { backgroundColor: p.ink } : { borderColor: p.hairline, borderWidth: StyleSheet.hairlineWidth }]}
            >
              <Icon name={pk.listed ? 'bookmark' : 'bookmark-outline'} size={16} color={pk.listed ? p.bg : p.ink} />
            </Pressable>
          }
        />
      ))}
    </View>
  );
}

/**
 * A bubble opened up: every place in it, your best first, with the thought you left
 * there. The map flies in alongside so the places spring out of the bubble.
 */
export function HoodPanel({
  s,
  name,
  alsoIn,
  items,
  noun,
  onSelect,
  onClose,
}: {
  s: State;
  name: string;
  /** Neighborhoods folded into this bubble at the zoom it was tapped. */
  alsoIn: string[];
  items: MapItem[];
  noun: string;
  onSelect: Select;
  onClose: () => void;
}) {
  const p = usePalette();
  const score = (i: MapItem) => i.myScore ?? i.theirScore ?? -1;
  const rows = [...items].sort((a, b) => score(b) - score(a) || a.place.name.localeCompare(b.place.name));
  const lastThought = (placeId: string) =>
    s.thoughts
      .filter((t) => t.userId === s.meId && t.placeId === placeId)
      .sort((a, b) => b.visitedOn.localeCompare(a.visitedOn))[0]?.body;
  return (
    <View>
      <SheetTitle
        title={name}
        subtitle={[
          `${rows.length} ${noun}`,
          alsoIn.length ? `with ${alsoIn.slice(0, 2).join(', ')}${alsoIn.length > 2 ? ` +${alsoIn.length - 2}` : ''}` : null,
        ]
          .filter(Boolean)
          .join(' · ')}
        right={
          <Pressable onPress={onClose} hitSlop={12} style={[styles.close, { backgroundColor: p.fill }]} accessibilityLabel="Close">
            <Icon name="close" size={18} color={p.ink2} />
          </Pressable>
        }
      />
      {rows.map((i) => {
        const thought = lastThought(i.place.id);
        const hood = neighborhoodById(i.place.neighborhoodId)?.name;
        return (
          <PlaceRow
            key={i.place.id}
            place={i.place}
            trailing={i.myScore ?? i.theirScore ?? undefined}
            hollow={i.role === 'want'}
            subtitle={thought ? `“${thought}”` : [hood !== name ? hood : null, i.role === 'want' ? 'on your list' : null].filter(Boolean).join(' · ') || hood}
            onPress={() => onSelect(i.place.id)}
          />
        );
      })}
    </View>
  );
}

export function NycPanel({ items, neighborhoodId, onSelect }: { items: MapItem[]; neighborhoodId: string | null; onSelect: Select }) {
  const ranked = items.filter((i) => i.role === 'rank').sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
  const local = neighborhoodId ? ranked.filter((i) => i.place.neighborhoodId === neighborhoodId) : [];
  const hood = neighborhoodId ? neighborhoodById(neighborhoodId)?.name : null;
  return (
    <View>
      <SheetTitle title={hood && local.length > 0 ? `Top in ${hood}` : 'Top in New York'} subtitle="Ranked by everyone's scores · refreshed every 10 min" />
      {hood && local.length > 0 && (
        <>
          {local.map((i, k) => (
            <PlaceRow key={i.place.id} place={i.place} leading={k + 1} trailing={i.myScore ?? undefined} onPress={() => onSelect(i.place.id)} />
          ))}
          <SectionLabel>Citywide</SectionLabel>
        </>
      )}
      {ranked.slice(0, 20).map((i) => (
        <PlaceRow key={i.place.id} place={i.place} leading={i.rank} trailing={i.myScore ?? undefined} onPress={() => onSelect(i.place.id)} />
      ))}
    </View>
  );
}

/** A friend in search: face, name with what you typed in bold, how your maps meet. */
function FriendSuggestion({ s, person, query, onPress }: { s: State; person: Person; query: string; onPress: () => void }) {
  const p = usePalette();
  const o = useMemo(() => overlap(scoresFor(s.meId, s.visits), scoresFor(person.id, s.visits)), [s.visits, s.meId, person.id]);
  const been = s.visits.filter((v) => v.userId === person.id && v.status === 'been').length;
  const h = highlight(person.name, query);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.suggest, pressed && { backgroundColor: p.fill }]}>
      <Avatar person={person} size={34} />
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={[styles.suggestName, { color: p.ink2 }]}>
          {h.before}
          <Text style={{ color: p.ink, fontWeight: '600' }}>{h.match}</Text>
          {h.after}
          {!h.match && <Text style={{ color: p.ink }}>{''}</Text>}
        </Text>
        <Text numberOfLines={1} style={[styles.suggestMeta, { color: p.ink3 }]}>
          {[`@${person.handle}`, `${been} ${been === 1 ? 'place' : 'places'}`, o.inCommon > 0 ? `${o.inCommon} in common` : null].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <Icon name="layers-outline" size={20} color={p.accent} />
    </Pressable>
  );
}

/** A search suggestion: glyph, name with what you typed in bold, where it is. */
function Suggestion({
  name,
  category,
  kind,
  query,
  meta,
  trailing,
  hollow,
  onPress,
}: {
  name: string;
  category: Place['category'];
  kind?: string;
  query: string;
  meta: string;
  trailing?: React.ReactNode;
  hollow?: boolean;
  onPress: () => void;
}) {
  const p = usePalette();
  const c = categoryColor[category];
  const h = highlight(name, query);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.suggest, pressed && { backgroundColor: p.fill }]}>
      <View
        style={[
          styles.suggestGlyph,
          hollow ? { borderColor: c, borderWidth: 1.5, borderStyle: 'dashed' } : { backgroundColor: c },
        ]}
      >
        <CategoryGlyph category={category} kind={kind} size={16} color={hollow ? c : '#FFFFFF'} />
      </View>
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={[styles.suggestName, { color: p.ink2 }]}>
          {h.before}
          <Text style={{ color: p.ink, fontWeight: '600' }}>{h.match}</Text>
          {h.after}
          {!h.match && <Text style={{ color: p.ink, fontWeight: '600' }} />}
        </Text>
        <Text numberOfLines={1} style={[styles.suggestMeta, { color: p.ink3 }]}>
          {meta}
        </Text>
      </View>
      {trailing}
    </Pressable>
  );
}

const BOROUGHS = ['Manhattan', 'Brooklyn', 'Queens', 'Bronx', 'Staten Island'];
/** "near me": a walk away. */
const NEAR_ME_M = 1000;
/** The middle of a borough's neighborhoods, for searching the city there. */
function centerOf(borough: string): LatLng | null {
  const hs = NEIGHBORHOODS.filter((h) => h.borough === borough);
  if (!hs.length) return null;
  return { latitude: hs.reduce((a, h) => a + h.center.latitude, 0) / hs.length, longitude: hs.reduce((a, h) => a + h.center.longitude, 0) / hs.length };
}

export function SearchResults({
  s,
  query,
  near,
  me,
  onSelect,
  onPickCity,
  onSelectPerson,
  onChangeQuery,
}: {
  s: State;
  query: string;
  near: LatLng;
  /** Where you are, when we know: "near me" uses it. */
  me?: LatLng | null;
  onSelect: Select;
  onPickCity: (poi: Poi) => void;
  /** Open a friend's map over yours. */
  onSelectPerson: (personId: string) => void;
  /** Change what's in the search box (tapping a tag off). */
  onChangeQuery?: (q: string) => void;
}) {
  const friendsList = useMemo(() => s.people.filter((x) => x.id !== s.meId), [s.people, s.meId]);
  // Names of places you know: their words are never spell-corrected ("Raman's" stays a name).
  const known = useMemo(() => [...s.places.values()].map((pl) => pl.name), [s.places]);
  const understood = useMemo(() => parseQuery(query, { hoods: NEIGHBORHOODS, people: friendsList, boroughs: BOROUGHS, known }), [query, friendsList, known]);
  // More than a name ("ramen east village sam open late"): filter by what it understood.
  if (isStructured(understood)) {
    return <UnderstoodResults s={s} raw={query} q={understood} near={understood.nearMe && me ? me : near} onSelect={onSelect} onPickCity={onPickCity} onChangeQuery={onChangeQuery} />;
  }
  return <NameResults s={s} query={query} near={near} onSelect={onSelect} onPickCity={onPickCity} onSelectPerson={onSelectPerson} />;
}

/** Search by a name or your own words: friends, your places, friends' places, then the city. */
function NameResults({
  s,
  query,
  near,
  onSelect,
  onPickCity,
  onSelectPerson,
}: {
  s: State;
  query: string;
  near: LatLng;
  onSelect: Select;
  onPickCity: (poi: Poi) => void;
  onSelectPerson: (personId: string) => void;
}) {
  const p = usePalette();
  const known = useMemo(() => {
    const mine = new Set(s.visits.filter((v) => v.userId === s.meId).map((v) => v.placeId));
    return [...s.places.values()].filter((pl) => mine.has(pl.id));
  }, [s.places, s.visits, s.meId]);
  const hits = searchPlaces(query, known, s.thoughts.filter((t) => t.userId === s.meId)).slice(0, 6);
  const city = useCitySearch(query, near);
  const cityHits = withoutMine(city.results, known);
  const visit = (id: string) => s.visits.find((v) => v.userId === s.meId && v.placeId === id);
  const q = query.trim();
  const friends = searchPeople(q, s.people, s.meId);
  // Places your friends have been that you haven't: "lucali" finds the one Mo gave a 10.
  const theirs = useMemo(() => {
    const mineIds = new Set(known.map((pl) => pl.id));
    const best = new Map<string, { score: number; personId: string }>();
    for (const v of s.visits) {
      if (v.userId === s.meId || v.status !== 'been' || v.score === null || mineIds.has(v.placeId)) continue;
      const cur = best.get(v.placeId);
      if (!cur || v.score > cur.score) best.set(v.placeId, { score: v.score, personId: v.userId });
    }
    const places = [...best.keys()].map((id) => s.places.get(id)).filter((pl): pl is Place => !!pl);
    return { best, places };
  }, [s.visits, s.places, s.meId, known]);
  const friendHits = searchPlaces(q, theirs.places, []).slice(0, 4);
  const personOf = (id: string) => s.people.find((x) => x.id === id);

  return (
    <View>
      {friends.length > 0 && <SectionLabel>Friends</SectionLabel>}
      {friends.map((f) => (
        <FriendSuggestion key={f.id} s={s} person={f} query={q} onPress={() => onSelectPerson(f.id)} />
      ))}

      {hits.length > 0 && <SectionLabel>Your places</SectionLabel>}
      {hits.map((h) => {
        const place = s.places.get(h.placeId)!;
        const v = visit(h.placeId);
        const sc = v?.score ?? null;
        const hh = sc !== null ? heat(sc) : null;
        return (
          <View key={h.placeId}>
            <Suggestion
              name={place.name}
              category={place.category}
              kind={place.kind}
              query={q}
              hollow={v?.status === 'want'}
              meta={[neighborhoodById(place.neighborhoodId)?.name, v?.status === 'want' ? 'on your list' : null].filter(Boolean).join(' \u00b7 ')}
              trailing={hh ? <Text style={[styles.suggestScore, { color: sc! >= 6 || sc === 4 ? hh.fill : hh.edge }]}>{sc}</Text> : undefined}
              onPress={() => onSelect(h.placeId)}
            />
            {h.snippet && (
              <Text style={[styles.snippet, { color: p.ink2 }]}>
                {h.snippet.before}
                <Text style={{ color: p.ink, fontWeight: '600', backgroundColor: p.accent + '2A' }}>{h.snippet.match}</Text>
                {h.snippet.after}
              </Text>
            )}
          </View>
        );
      })}

      {friendHits.length > 0 && <SectionLabel>Friends’ places</SectionLabel>}
      {friendHits.map((h) => {
        const place = s.places.get(h.placeId)!;
        const b = theirs.best.get(h.placeId)!;
        const who = personOf(b.personId);
        const hh = heat(b.score);
        return (
          <Suggestion
            key={h.placeId}
            name={place.name}
            category={place.category}
            kind={place.kind}
            query={q}
            meta={[who ? `${who.name}’s ${formatScore(b.score)}` : null, neighborhoodById(place.neighborhoodId)?.name].filter(Boolean).join(' · ')}
            trailing={who ? <Avatar person={who} size={24} /> : <Text style={[styles.suggestScore, { color: hh.fill }]}>{formatScore(b.score)}</Text>}
            onPress={() => onSelect(h.placeId)}
          />
        );
      })}

      {q.length >= 3 && (
        <View style={styles.cityHead}>
          <SectionLabel>In New York</SectionLabel>
          {city.loading && <ActivityIndicator size="small" color={p.ink3} style={{ marginTop: 12, marginRight: 16 }} />}
        </View>
      )}
      {cityHits.map((poi) => (
        <Suggestion
          key={poi.id}
          name={poi.name}
          category={poi.category}
          kind={poi.kind}
          query={q}
          meta={[neighborhoodAt(poi.coord)?.name, formatMiles(poi.distanceM), poi.address].filter(Boolean).join(' \u00b7 ')}
          trailing={<Icon name="plus-circle-outline" size={22} color={p.accent} />}
          onPress={() => onPickCity(poi)}
        />
      ))}

      {q.length < 3 && hits.length === 0 && friends.length === 0 && friendHits.length === 0 && (
        <Empty>Keep typing: friends and your places show first, then every place in New York.</Empty>
      )}
      {q.length >= 3 && !city.loading && hits.length === 0 && friends.length === 0 && friendHits.length === 0 && cityHits.length === 0 && (
        <Empty>Nothing for “{q}”. Try fewer letters, or press and hold on the map where it is.</Empty>
      )}
    </View>
  );
}

/**
 * The search understood more than a name: tags for what it read (tap one off), then your places,
 * what friends loved, and the city, each filtered by kind, neighborhood, friend and hours.
 * Hours come from OpenStreetMap where it has them; a place with unknown hours stays, after the rest.
 */
function UnderstoodResults({
  s,
  raw,
  q,
  near,
  onSelect,
  onPickCity,
  onChangeQuery,
}: {
  s: State;
  raw: string;
  q: Query<Neighborhood, Person>;
  near: LatLng;
  onSelect: Select;
  onPickCity: (poi: Poi) => void;
  onChangeQuery?: (q: string) => void;
}) {
  const p = usePalette();
  const now = whenIn(new Date(), CITY.timeZone);
  const mine = useMemo(() => new Map(s.visits.filter((v) => v.userId === s.meId).map((v) => [v.placeId, v])), [s.visits, s.meId]);
  // Friends' best score per place (only the named friend's, when there is one).
  const theirs = useMemo(() => {
    const best = new Map<string, { score: number; personId: string }>();
    for (const v of s.visits) {
      if (v.userId === s.meId || v.status !== 'been' || v.score === null) continue;
      if (q.person && v.userId !== q.person.id) continue;
      const cur = best.get(v.placeId);
      if (!cur || v.score > cur.score) best.set(v.placeId, { score: v.score, personId: v.userId });
    }
    return best;
  }, [s.visits, s.meId, q.person]);
  const candidates = useMemo(
    () => [...new Set([...mine.keys(), ...theirs.keys()])].map((id) => s.places.get(id)).filter((pl): pl is Place => !!pl),
    [mine, theirs, s.places],
  );
  const details = usePlaceDetails(candidates.map((pl) => ({ key: pl.id, name: pl.name, coord: pl.coord, category: pl.category })));

  const text = q.text.toLowerCase();
  const myWords = (placeId: string) => s.thoughts.filter((t) => t.userId === s.meId && t.placeId === placeId).map((t) => t.body.toLowerCase()).join(' ');
  const inHood = (pl: Place) =>
    (!q.hood || pl.neighborhoodId === q.hood.id || neighborhoodById(pl.neighborhoodId)?.area === q.hood.name) &&
    (!q.borough || neighborhoodById(pl.neighborhoodId)?.borough === q.borough) &&
    (!q.nearMe || distanceM(near, pl.coord) <= NEAR_ME_M);
  /** Facts asked for ("outdoor", "takeout", "vegan"): only places OpenStreetMap says have them. */
  const hasFeatures = (d?: { outdoor?: string; takeaway?: string; vegetarian?: string; vegan?: string }) =>
    q.features.every((f) =>
      f === 'outdoor' ? d?.outdoor === 'yes' : f === 'takeaway' ? d?.takeaway === 'yes' || d?.takeaway === 'only' : ['yes', 'only'].includes(d?.vegetarian ?? '') || ['yes', 'only'].includes(d?.vegan ?? ''),
    );
  /** 2 open as asked, 0 unknown hours, -1 known closed then. */
  const whenFit = (hours?: string) => {
    if (!q.when) return 1;
    const w = parseHours(hours);
    if (!w) return 0;
    return (q.when === 'now' ? hoursAt(w, now).open : openLate(w, now.day)) ? 2 : -1;
  };
  const said = (pl: Place) => !text || pl.name.toLowerCase().includes(text) || myWords(pl.id).includes(text);
  // Once a kind of place is understood, leftover words ("spicy") only put matches first: they're
  // rarely in a name, and requiring them would leave nothing.
  const keep = (pl: Place) =>
    (!q.type || fitsType(q.type, pl, details.get(pl.id)?.detail)) &&
    inHood(pl) &&
    (!!q.type || said(pl)) &&
    whenFit(details.get(pl.id)?.hours) >= 0 &&
    hasFeatures(details.get(pl.id));
  // What you typed, if it's in a name or your words, comes first; near you, nearest first.
  const first = (a: Place, b: Place) => Number(said(b)) - Number(said(a));
  const byNear = (a: Place, b: Place) => (q.nearMe ? distanceM(near, a.coord) - distanceM(near, b.coord) : 0);
  // Yours (been or on your list; with a friend named, only where they went too), then the rest.
  // Whose places: "friends loved" is friends' 8+ only; "new to you" and "your list" leave out
  // where you've been.
  const yours = candidates
    .filter((pl) => mine.has(pl.id) && (!q.person || theirs.has(pl.id)))
    .filter((pl) => q.scope !== 'friends' && (q.scope === undefined || mine.get(pl.id)?.status === 'want'))
    .filter(keep)
    .sort((a, b) => first(a, b) || byNear(a, b) || whenFit(details.get(b.id)?.hours) - whenFit(details.get(a.id)?.hours) || (mine.get(b.id)?.score ?? -1) - (mine.get(a.id)?.score ?? -1));
  const loved = candidates
    .filter((pl) => !mine.has(pl.id) && theirs.has(pl.id))
    .filter((pl) => q.scope !== 'list' && (q.scope !== 'friends' || theirs.get(pl.id)!.score >= 8))
    .filter(keep)
    .sort((a, b) => first(a, b) || byNear(a, b) || whenFit(details.get(b.id)?.hours) - whenFit(details.get(a.id)?.hours) || theirs.get(b.id)!.score - theirs.get(a.id)!.score);

  // The city: not for a friend's map, "friends loved" or your list. Once a type was understood,
  // the leftover words aren't a name to match ("cheap"), so the type alone asks.
  const askCity = !q.person && q.scope !== 'friends' && q.scope !== 'list';
  const boroughCenter = q.borough ? centerOf(q.borough) : null;
  const city = useDirectorySearch(
    askCity
      ? { text: q.type ? '' : q.text, type: q.type, near: q.hood?.center ?? boroughCenter ?? near, radiusM: q.hood ? 1300 : q.nearMe ? NEAR_ME_M : boroughCenter ? 7000 : 3000 }
      : null,
  );
  const cityDetails = usePlaceDetails(
    q.features.length ? city.results.slice(0, 30).map((h) => ({ key: h.id, name: h.name, coord: h.coord, category: h.category, poiId: h.id })) : [],
  );
  const shownIds = [...yours, ...loved];
  const cityHits = withoutMine(city.results, shownIds)
    .filter((h) => whenFit(h.hours) >= 0)
    .filter((h) => !q.features.length || hasFeatures(cityDetails.get(h.id)))
    .filter((h) => !q.borough || neighborhoodAt(h.coord)?.borough === q.borough)
    .sort((a, b) => (q.nearMe ? a.distanceM - b.distanceM : 0) || whenFit(b.hours) - whenFit(a.hours));

  const describe = (detail: string | undefined, pl: { kind?: Place['kind']; category: Place['category'] }, hood?: string, hours?: string) => {
    const w = parseHours(hours);
    return [detail ?? kindLabel(pl.kind, pl.category, categoryLabel), hood, w ? hoursLine(w, now) : null].filter(Boolean).join(' · ');
  };
  const name = (id: string) => s.people.find((x) => x.id === id)?.name ?? '';
  const where = q.hood?.name ?? CITY.name;
  // "Ask Sam about Flushing": the friend who knows this best (lib/experts). Tapping it adds
  // them to the search, so the results become their places.
  const expert =
    !q.person && (q.hood || q.type)
      ? whoKnows(s.visits, s.meId, (id) => {
          const pl = s.places.get(id);
          return !!pl && (!q.type || fitsType(q.type, pl, details.get(id)?.detail)) && inHood(pl);
        })
      : null;
  const expertPerson = expert ? s.people.find((x) => x.id === expert.personId) : undefined;
  const about = q.type && q.hood ? `${q.type.label.toLowerCase()} in ${q.hood.name}` : (q.hood?.name ?? q.type?.label.toLowerCase() ?? '');

  return (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tags} keyboardShouldPersistTaps="handled">
        {q.tags.map((t) => (
          <Pressable
            key={`${t.kind}:${t.phrase}`}
            onPress={() => onChangeQuery?.(withoutTag(raw, t))}
            accessibilityRole="button"
            accessibilityLabel={`${t.label}. Tap to remove.`}
            style={({ pressed }) => [styles.tag, { backgroundColor: p.ink, opacity: pressed ? 0.7 : 1 }]}
          >
            <Text style={[styles.tagText, { color: p.bg }]}>{t.label}</Text>
            <Icon name="close" size={13} color={p.bg} />
          </Pressable>
        ))}
      </ScrollView>

      {expert && expertPerson && (
        <Pressable
          onPress={() => onChangeQuery?.(`${raw.trim()} ${expertPerson.name}`)}
          style={({ pressed }) => [styles.expert, { borderColor: p.hairline, opacity: pressed ? 0.7 : 1 }]}
          accessibilityRole="button"
          accessibilityHint={`Shows ${expertPerson.name}’s places`}
        >
          <Avatar person={expertPerson} size={34} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.expertTitle, { color: p.ink }]}>
              Ask {expertPerson.name} about {about}
            </Text>
            <Text style={[styles.expertSub, { color: p.ink2 }]}>{expertLine(expert, q.type ? `${q.type.label.toLowerCase()} places` : 'places there')}</Text>
          </View>
          <Icon name="chevron-right" size={18} color={p.ink3} />
        </Pressable>
      )}

      {yours.length > 0 && <SectionLabel>Yours</SectionLabel>}
      {yours.slice(0, 8).map((pl) => {
        const v = mine.get(pl.id)!;
        const d = details.get(pl.id);
        const hood = neighborhoodById(pl.neighborhoodId)?.name;
        return (
          <PlaceRow
            key={pl.id}
            place={pl}
            hollow={v.status === 'want'}
            trailing={v.status === 'been' ? v.score : undefined}
            subtitle={[describe(d?.detail, pl, hood, d?.hours), q.person && theirs.has(pl.id) ? `${q.person.name} went too` : v.status === 'want' ? 'on your list' : null].filter(Boolean).join(' · ')}
            onPress={() => onSelect(pl.id)}
          />
        );
      })}

      {loved.length > 0 && <SectionLabel>{q.person ? `${q.person.name}’s` : 'Friends loved'}</SectionLabel>}
      {loved.slice(0, 8).map((pl) => {
        const b = theirs.get(pl.id)!;
        const d = details.get(pl.id);
        return (
          <PlaceRow
            key={pl.id}
            place={pl}
            trailing={b.score}
            subtitle={[`${name(b.personId)}’s ${formatScore(b.score)}`, describe(d?.detail, pl, neighborhoodById(pl.neighborhoodId)?.name, d?.hours)].join(' · ')}
            onPress={() => onSelect(pl.id)}
          />
        );
      })}

      {askCity && (
        <View style={styles.cityHead}>
          <SectionLabel>{q.nearMe ? 'Near you' : `In ${q.borough ?? where}`}</SectionLabel>
          {city.loading && <ActivityIndicator size="small" color={p.ink3} style={{ marginTop: 12, marginRight: 16 }} />}
        </View>
      )}
      {cityHits.slice(0, 15).map((h) => (
        <Suggestion
          key={h.id}
          name={h.name}
          category={h.category}
          kind={h.kind}
          query={q.text}
          meta={[describe(h.detail, h, neighborhoodAt(h.coord)?.name, h.hours), formatMiles(h.distanceM)].filter(Boolean).join(' · ')}
          trailing={<Icon name="plus-circle-outline" size={22} color={p.accent} />}
          onPress={() => onPickCity(h)}
        />
      ))}

      {yours.length === 0 && loved.length === 0 && cityHits.length === 0 && !city.loading && (
        <Empty>Nothing for that yet. Take a tag off, or try fewer words.</Empty>
      )}
      {q.when && (
        <Text style={[styles.osm, { color: p.ink3 }]}>Hours © OpenStreetMap contributors, where it has them; places with unknown hours come last.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  expert: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 16, marginTop: 10, marginBottom: 2, padding: 12, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  expertTitle: { fontSize: 15.5 },
  expertSub: { fontSize: 13, marginTop: 1 },
  tags: { paddingHorizontal: 16, gap: 8, paddingTop: 4, paddingBottom: 4 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 30, paddingLeft: 12, paddingRight: 9, borderRadius: radius.pill },
  tagText: { fontSize: 13.5 },
  osm: { fontSize: 11, paddingHorizontal: 16, paddingTop: 14 },
  pickSave: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginLeft: 2 },
  close: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  listButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    marginTop: 8,
    padding: 12,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  listIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  listTitle: { fontSize: 17, fontWeight: '600' },
  listSub: { fontSize: 13.5, marginTop: 1 },
  thought: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 14 },
  quoteBar: { width: 3, borderRadius: 2 },
  quote: { ...fonts.displayMedium, fontSize: 16.5, lineHeight: 22, letterSpacing: -0.2 },
  meta: { marginTop: 5, fontSize: 13 },
  suggest: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 9, borderRadius: 14 },
  suggestGlyph: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  suggestName: { fontSize: 16.5, fontWeight: '600', letterSpacing: -0.2 },
  suggestMeta: { fontSize: 13, marginTop: 1 },
  suggestScore: { ...fonts.displayBold, fontSize: 22, minWidth: 26, textAlign: 'right' },
  cityHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  snippet: { marginLeft: 64, marginRight: 16, marginTop: -4, marginBottom: 8, fontSize: 13.5, lineHeight: 19 },
});
