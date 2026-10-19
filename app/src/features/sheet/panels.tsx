// What the sheet shows for each lens when nothing is selected.
import { useMemo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/Text';
import { Avatar } from '@/components/Avatar';
import { CategoryGlyph, Icon } from '@/components/Glyph';
import { PlaceRow } from '@/components/PlaceRow';
import type { State } from '@/data/store';
import { monthName, shortDate } from '@/lib/dates';
import type { MapItem } from '@/lib/lens';
import { neighborhoodAt, neighborhoodById } from '@/lib/neighborhoods';
import { highlight, searchPeople, searchPlaces } from '@/lib/search';
import { useCitySearch, withoutMine } from '@/data/citySearch';
import { heat } from '@/lib/heat';
import { formatScore } from '@/lib/score';
import { formatMiles } from '@/lib/list';
import type { Poi } from '@/lib/poi';
import type { FriendPick } from '@/lib/picks';
import { overlap } from '@/lib/taste';
import { count } from '@/lib/words';
import { scoresFor } from '@/lib/lens';
import type { LatLng, Person, Place } from '@/lib/types';
import { categoryColor, fonts, radius, usePalette } from '@/theme';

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

export function SearchResults({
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
  /** Open a friend's map over yours. */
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

const styles = StyleSheet.create({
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
