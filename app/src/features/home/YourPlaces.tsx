// Home's "Your places" (Robert, Dec 8, 2026): every place on your map, filtered from one short
// dropdown. Been or To try, Open now, then Cuisine, Neighborhood, Your score, Price and Friends
// went; each row opens its options with how many places each leaves. Filter shows how many
// things are set; Clear undoes them all; "Show these on the map" lays just those pins on the
// map. Sort is Newest or Best. The math is lib/placeFilter.
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Glyph';
import { ScoreChip } from '@/components/Signature';
import { Text } from '@/components/Text';
import { usePlaceDetails } from '@/data/details';
import { useStore } from '@/data/store';
import { showPlace } from '@/features/home/PlaceSheet';
import { openOnMap } from '@/features/map/openOnMap';
import { CITY } from '@/lib/city';
import { hoursAt, parseHours, whenIn } from '@/lib/hours';
import { kindLabel } from '@/lib/kinds';
import { neighborhoodById } from '@/lib/neighborhoods';
import {
  activeCount,
  choices,
  clearGroup,
  filterPlaces,
  filterRows,
  groupApplies,
  NO_FILTER,
  PRICE_LABELS,
  toggle,
  type FilterRow,
  type Group,
  type PlaceFilter,
  type SortBy,
} from '@/lib/placeFilter';
import { count as countOf } from '@/lib/words';
import { categoryLabel, fonts, radius, usePalette } from '@/theme';

const GROUPS: { g: Group; label: string }[] = [
  { g: 'cuisine', label: 'Cuisine' },
  { g: 'hood', label: 'Neighborhood' },
  { g: 'score', label: 'Your score' },
  { g: 'price', label: 'Price' },
  { g: 'friends', label: 'Friends went' },
];
const FIRST = 6;

export function YourPlaces() {
  const p = usePalette();
  const meId = useStore((s) => s.meId);
  const visits = useStore((s) => s.visits);
  const places = useStore((s) => s.places);
  const people = useStore((s) => s.people);
  const [f, setF] = useState<PlaceFilter>(NO_FILTER);
  const [sort, setSort] = useState<SortBy>('newest');
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState<Group | null>(null);
  const [all, setAll] = useState(false);

  const mine = useMemo(() => visits.filter((v) => v.userId === meId && places.has(v.placeId)).map((v) => places.get(v.placeId)!), [visits, places, meId]);
  // The cuisine or type in a word or two ("Ukrainian", "Wine bar") and hours, as on the place card.
  const details = usePlaceDetails(mine.map((pl) => ({ key: pl.id, name: pl.name, coord: pl.coord, category: pl.category })));
  const [now] = useState(() => whenIn(new Date(), CITY.timeZone));
  const rows = useMemo(
    () =>
      filterRows(
        meId,
        visits,
        places,
        (pl) => details.get(pl.id)?.detail ?? kindLabel(pl.kind, pl.category, categoryLabel),
        (pl) => {
          const week = parseHours(details.get(pl.id)?.hours);
          return week ? hoursAt(week, now).open : null;
        },
      ),
    [meId, visits, places, details, now],
  );
  const shown = useMemo(() => filterPlaces(rows, f, sort), [rows, f, sort]);
  const total = rows.filter((r) => r.visit.status === f.status).length;
  const active = activeCount(f);
  const narrowed = active > 0 && !(active === 1 && f.status === 'want');
  const name = (id: string) => people.find((x) => x.id === id)?.name ?? 'A friend';

  const label = (g: Group, v: string | number): string =>
    g === 'hood' ? (neighborhoodById(String(v))?.name ?? String(v)) : g === 'score' ? `${v} and up` : g === 'price' ? PRICE_LABELS[Number(v) - 1] : g === 'friends' ? name(String(v)) : String(v);
  const picked = (g: Group): (string | number)[] => (g === 'score' ? (f.score === null ? [] : [f.score]) : (f[g] as (string | number)[]));
  const change = (next: PlaceFilter) => {
    setF(next);
    setAll(false);
  };

  if (rows.length === 0) return null;

  return (
    <View>
      <View style={styles.head}>
        <Text style={[styles.label, { color: p.ink3 }]}>Your places</Text>
        <Text style={[styles.headCount, { color: p.ink3 }]}>{narrowed ? `${shown.length} of ${total}` : total}</Text>
      </View>
      <View style={styles.bar}>
        <Pressable
          onPress={() => {
            setOpen((o) => !o);
            setGroup(null);
          }}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={active ? `Filter, ${active} set` : 'Filter'}
          style={({ pressed }) => [styles.pill, active ? { backgroundColor: p.ink } : { borderColor: p.hairline, borderWidth: StyleSheet.hairlineWidth }, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Icon name="tune-variant" size={16} color={active ? p.bg : p.ink} />
          <Text style={[styles.pillText, { color: active ? p.bg : p.ink }]}>{active ? `Filter · ${active}` : 'Filter'}</Text>
          <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} color={active ? p.bg : p.ink2} />
        </Pressable>
        <Pressable
          onPress={() => setSort((s) => (s === 'newest' ? 'best' : 'newest'))}
          accessibilityRole="button"
          accessibilityLabel={`Sort: ${sort === 'newest' ? 'newest first' : 'best first'}. Tap to change`}
          style={({ pressed }) => [styles.pill, { borderColor: p.hairline, borderWidth: StyleSheet.hairlineWidth, opacity: pressed ? 0.7 : 1 }]}
        >
          <Icon name="swap-vertical" size={16} color={p.ink} />
          <Text style={[styles.pillText, { color: p.ink }]}>{sort === 'newest' ? 'Newest' : 'Best'}</Text>
        </Pressable>
        <View style={{ flex: 1 }} />
        {active > 0 && (
          <Pressable onPress={() => change(NO_FILTER)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear the filter">
            <Text style={[styles.link, { color: p.ink2 }]}>Clear</Text>
          </Pressable>
        )}
      </View>

      {open && (
        <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(140)} style={[styles.panel, { backgroundColor: p.fill }]}>
          <View style={[styles.seg, { backgroundColor: p.bg }]}>
            {(['been', 'want'] as const).map((st) => (
              <Pressable
                key={st}
                onPress={() => change({ ...f, status: st })}
                accessibilityRole="button"
                accessibilityState={{ selected: f.status === st }}
                style={[styles.segItem, f.status === st && { backgroundColor: p.ink }]}
              >
                <Text style={[styles.segText, { color: f.status === st ? p.bg : p.ink2 }]}>{st === 'been' ? 'Been' : 'To try'}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: p.ink }]}>Open now</Text>
            <Switch value={f.openNow} onValueChange={(v) => change({ ...f, openNow: v })} trackColor={{ true: p.ink, false: p.hairline }} accessibilityLabel="Open now" />
          </View>
          {GROUPS.filter(({ g }) => groupApplies(g, f)).map(({ g, label: title }) => {
            const set = picked(g);
            const expanded = group === g;
            const opts = expanded ? choices(rows, f, g) : [];
            return (
              <View key={g}>
                <Pressable
                  onPress={() => setGroup(expanded ? null : g)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded }}
                  accessibilityLabel={`${title}: ${set.length ? set.map((v) => label(g, v)).join(', ') : 'any'}`}
                  style={({ pressed }) => [styles.row, { borderTopColor: p.hairline, borderTopWidth: StyleSheet.hairlineWidth }, pressed && { opacity: 0.7 }]}
                >
                  <Text style={[styles.rowLabel, { color: p.ink }]}>{title}</Text>
                  <Text style={[styles.rowValue, { color: set.length ? p.ink : p.ink3 }]} numberOfLines={1}>
                    {set.length ? set.map((v) => label(g, v)).join(', ') : 'Any'}
                  </Text>
                  <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={p.ink3} />
                </Pressable>
                {expanded && (
                  <Animated.View entering={FadeIn.duration(160)} style={styles.opts}>
                    <Option text="Any" on={set.length === 0} onPress={() => change(clearGroup(f, g))} />
                    {opts.map((o) => (
                      <Option
                        key={String(o.value)}
                        text={label(g, o.value)}
                        count={o.count}
                        on={set.includes(o.value)}
                        face={g === 'friends' ? people.find((x) => x.id === o.value) : undefined}
                        onPress={() => change(toggle(f, g, o.value))}
                      />
                    ))}
                    {opts.length === 0 && <Text style={[styles.optNone, { color: p.ink3 }]}>{g === 'price' ? 'Add what places cost on their cards to filter by price.' : 'Nothing to pick with this filter.'}</Text>}
                  </Animated.View>
                )}
              </View>
            );
          })}
        </Animated.View>
      )}

      {narrowed && shown.length > 0 && (
        <Pressable
          onPress={() => openOnMap({ only: shown.map((r) => r.place.id) })}
          hitSlop={8}
          accessibilityRole="button"
          style={styles.mapLink}
        >
          <Icon name="map-outline" size={16} color={p.ink} />
          <Text style={[styles.link, { color: p.ink }]}>Show {shown.length === 1 ? 'it' : `these ${shown.length}`} on the map</Text>
        </Pressable>
      )}
      {shown.length === 0 && (
        <Text style={[styles.none, { color: p.ink2 }]}>{total === 0 ? (f.status === 'want' ? 'Nothing on your list yet.' : 'Nothing here yet.') : 'Nothing matches. Clear a filter to see more.'}</Text>
      )}
      {(all ? shown : shown.slice(0, FIRST)).map((r) => (
        <PlaceRow key={r.place.id} row={r} want={f.status === 'want'} friendName={name} />
      ))}
      {shown.length > FIRST && (
        <Pressable onPress={() => setAll((a) => !a)} hitSlop={8} accessibilityRole="button" style={styles.more}>
          <Text style={[styles.link, { color: p.ink2 }]}>{all ? 'Show fewer' : `See all ${shown.length}`}</Text>
        </Pressable>
      )}
    </View>
  );
}

function Option({ text, count, on, face, onPress }: { text: string; count?: number; on: boolean; face?: Parameters<typeof Avatar>[0]['person']; onPress: () => void }) {
  const p = usePalette();
  return (
    <Pressable onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={({ pressed }) => [styles.opt, pressed && { opacity: 0.6 }]}>
      {face && <Avatar person={face} size={20} glow={false} />}
      <Text style={[styles.optText, { color: p.ink }]} numberOfLines={1}>
        {text}
        {count !== undefined && <Text style={{ color: p.ink3 }}>{`  ${count}`}</Text>}
      </Text>
      {on && <Icon name="check" size={18} color={p.ink} />}
    </Pressable>
  );
}

/** One place: name, what it is and where, your score (or, on your list, a friend's). */
function PlaceRow({ row, want, friendName }: { row: FilterRow; want: boolean; friendName: (id: string) => string }) {
  const p = usePalette();
  const { place, visit } = row;
  const hood = neighborhoodById(place.neighborhoodId)?.name;
  const friend = row.friends[0];
  const meta = [row.cuisine, hood, row.open === false ? 'closed now' : null, want && friend?.score != null ? `${friendName(friend.id)} gave it` : null].filter(Boolean).join(' · ');
  return (
    <Pressable
      onPress={() => showPlace(place.id)}
      style={({ pressed }) => [styles.place, { borderBottomColor: p.hairline }, pressed && { opacity: 0.7 }]}
      accessibilityRole="button"
      accessibilityLabel={`${place.name}${hood ? `, ${hood}` : ''}`}
    >
      <View style={{ flex: 1 }}>
        <Text style={[styles.placeName, { color: p.ink }]} numberOfLines={1}>
          {place.name}
        </Text>
        <Text style={[styles.placeMeta, { color: p.ink2 }]} numberOfLines={1}>
          {meta}
        </Text>
        {!want && row.friends.length > 0 && (
          <Text style={[styles.placeFriends, { color: p.ink3 }]} numberOfLines={1}>
            {row.friends.length === 1 ? `${friendName(row.friends[0].id)} went` : `${countOf(row.friends.length, 'friend')} went`}
          </Text>
        )}
      </View>
      {want ? friend?.score != null && <ScoreChip score={friend.score} size="sm" /> : <ScoreChip score={visit.score} size="sm" />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 20, marginTop: 30, marginBottom: 10 },
  label: { fontSize: 13.5 },
  headCount: { fontSize: 13.5 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 13, borderRadius: radius.pill },
  pillText: { fontSize: 14.5 },
  link: { fontSize: 14, textDecorationLine: 'underline' },
  panel: { marginHorizontal: 16, marginTop: 10, borderRadius: radius.lg, overflow: 'hidden', paddingBottom: 4 },
  seg: { flexDirection: 'row', margin: 12, marginBottom: 4, borderRadius: radius.pill, padding: 3 },
  segItem: { flex: 1, height: 32, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  segText: { fontSize: 14.5 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 16 },
  rowLabel: { fontSize: 15.5, flex: 1 },
  rowValue: { fontSize: 14.5, maxWidth: '55%', textAlign: 'right' },
  opts: { paddingBottom: 6 },
  opt: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40, paddingLeft: 28, paddingRight: 16 },
  optText: { flex: 1, fontSize: 15 },
  optNone: { paddingLeft: 28, paddingRight: 16, paddingVertical: 8, fontSize: 13.5, lineHeight: 19 },
  mapLink: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 20, paddingTop: 14 },
  none: { paddingHorizontal: 20, paddingVertical: 16, fontSize: 15 },
  place: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 20, paddingVertical: 13, borderBottomWidth: StyleSheet.hairlineWidth },
  placeName: { ...fonts.display, fontSize: 19, lineHeight: 24, letterSpacing: -0.3 },
  placeMeta: { fontSize: 13.5, marginTop: 2 },
  placeFriends: { fontSize: 12.5, marginTop: 3 },
  more: { paddingHorizontal: 20, paddingVertical: 14 },
});
