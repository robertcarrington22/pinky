// What the sheet shows for each lens when nothing is selected.
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Glyph';
import { PlaceRow } from '@/components/PlaceRow';
import { MOVED_IN } from '@/data/seed';
import type { State } from '@/data/store';
import { monthName, shortDate } from '@/lib/dates';
import type { MapItem } from '@/lib/lens';
import { neighborhoodById } from '@/lib/neighborhoods';
import { searchPlaces } from '@/lib/search';
import { overlap } from '@/lib/taste';
import { scoresFor } from '@/lib/lens';
import type { Person } from '@/lib/types';
import { categoryColor, fonts, radius, usePalette } from '@/theme';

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
        subtitle={`${been.length} places · ${hoods.size} neighborhoods · since ${monthName(MOVED_IN)}`}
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
                <Text style={{ fontWeight: '700', color: p.ink }}>{place.name}</Text> · {shortDate(t.visitedOn)}
              </Text>
            </View>
          </Pressable>
        );
      })}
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
              <Text style={{ color: p.accent, fontWeight: '800' }}>{o.inCommon} in common</Text>
              {' · '}
              {o.match === null ? 'match after 3 shared' : `${o.match}% match`}
            </Text>
          }
        />
      </Pressable>
      <SectionLabel>{person.name} loves, you haven&apos;t been</SectionLabel>
      {discoveries.length === 0 && <Empty>You&apos;ve been everywhere {person.name} loves. Dare them somewhere new.</Empty>}
      {discoveries.slice(0, 12).map((i) => (
        <PlaceRow key={i.place.id} place={i.place} trailing={i.theirScore} onPress={() => onSelect(i.place.id)} />
      ))}
      {shared.length > 0 && <SectionLabel>You both went</SectionLabel>}
      {shared.slice(0, 12).map((i) => (
        <PlaceRow
          key={i.place.id}
          place={i.place}
          trailing={`${i.myScore}·${i.theirScore}`}
          trailingAccent
          subtitle={`You ${i.myScore} · ${person.name} ${i.theirScore}`}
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
      <SheetTitle title="Your friends' New York" subtitle={`${s.people.length - 1} friends · ${items.filter((i) => i.role !== 'context').length} places`} />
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

export function SearchResults({ s, query, onSelect }: { s: State; query: string; onSelect: Select }) {
  const p = usePalette();
  const known = useMemo(() => {
    const mine = new Set(s.visits.filter((v) => v.userId === s.meId).map((v) => v.placeId));
    return [...s.places.values()].filter((pl) => mine.has(pl.id));
  }, [s.places, s.visits, s.meId]);
  const hits = searchPlaces(query, known, s.thoughts.filter((t) => t.userId === s.meId));
  const score = (id: string) => s.visits.find((v) => v.userId === s.meId && v.placeId === id)?.score ?? null;
  return (
    <View>
      {hits.length === 0 && <Empty>Nothing yet for “{query}”. Search covers your places and everything you wrote about them.</Empty>}
      {hits.map((h) => {
        const place = s.places.get(h.placeId)!;
        return (
          <View key={h.placeId}>
            <PlaceRow place={place} trailing={score(h.placeId)} hollow={score(h.placeId) === null} onPress={() => onSelect(h.placeId)} />
            {h.snippet && (
              <Text style={[styles.snippet, { color: p.ink2 }]}>
                {h.snippet.before}
                <Text style={{ color: p.ink, fontWeight: '800', backgroundColor: p.accent + '2A' }}>{h.snippet.match}</Text>
                {h.snippet.after}
              </Text>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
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
  listTitle: { fontSize: 17, fontWeight: '800' },
  listSub: { fontSize: 13.5, marginTop: 1 },
  thought: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 14 },
  quoteBar: { width: 3, borderRadius: 2 },
  quote: { fontFamily: fonts.displayMedium, fontSize: 16.5, lineHeight: 22, letterSpacing: -0.2 },
  meta: { marginTop: 5, fontSize: 13 },
  snippet: { marginLeft: 64, marginRight: 16, marginTop: -4, marginBottom: 8, fontSize: 13.5, lineHeight: 19 },
});
