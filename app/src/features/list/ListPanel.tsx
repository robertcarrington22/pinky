// Your list: everything you've saved to try. Check one off by scoring it, right in
// the row; it joins your map and moves down to "Checked off". "Open now" keeps only the
// places open this minute (hours from OpenStreetMap, in the city's time), each with until when.
import * as Haptics from 'expo-haptics';
import { useMemo, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Switch, View } from 'react-native';

import { Text } from '@/components/Text';
import { CategoryGlyph, Icon } from '@/components/Glyph';
import { ScoreRow } from '@/components/ScoreRow';
import { usePlaceDetails } from '@/data/details';
import { api, type State } from '@/data/store';
import { disableAutopin, enableAutopin, isAutopinOn } from '@/features/autopin/autopin';
import { removeWithUndo } from '@/features/undo/UndoBar';
import { shortDate } from '@/lib/dates';
import { CITY } from '@/lib/city';
import { heat } from '@/lib/heat';
import { openNowLabel, whenIn } from '@/lib/hours';
import { formatScore } from '@/lib/score';
import { formatMiles, listView, type ListEntry, type ListSort } from '@/lib/list';
import { neighborhoodById } from '@/lib/neighborhoods';
import type { LatLng } from '@/lib/types';
import { categoryColor, fonts, radius, usePalette } from '@/theme';

import { Empty, SectionLabel } from '../sheet/ui';

type Props = { s: State; from: LatLng; onSelect: (placeId: string) => void; onClose: () => void };

export function ListPanel({ s, from, onSelect, onClose }: Props) {
  const p = usePalette();
  const [sort, setSort] = useState<ListSort>('nearest');
  const [checking, setChecking] = useState<string | null>(null);
  const [autoOn, setAutoOn] = useState(isAutopinOn);
  const [autoBlocked, setAutoBlocked] = useState(false);
  const toggleAuto = async (on: boolean) => {
    if (!on) {
      setAutoOn(false);
      await disableAutopin();
      return;
    }
    // iOS can refuse (no "Always" permission, or Expo Go): never leave the switch stuck.
    const ok = await enableAutopin(from).catch(() => false);
    setAutoOn(ok);
    setAutoBlocked(!ok);
  };
  const { toTry, done } = useMemo(
    () => listView({ meId: s.meId, visits: s.visits, places: s.places, sort, from }),
    [s.meId, s.visits, s.places, sort, from],
  );
  const [openOnly, setOpenOnly] = useState(false);
  const details = usePlaceDetails(toTry.map((e) => ({ key: e.place.id, name: e.place.name, coord: e.place.coord, category: e.place.category })));
  const now = whenIn(new Date(), CITY.timeZone);
  const openLabel = (id: string) => openNowLabel(details.get(id)?.hours, now);
  const shown = openOnly ? toTry.filter((e) => openLabel(e.place.id)) : toTry;

  const checkOff = (placeId: string, score: number | null) => {
    if (score === null) return;
    api.rescore(placeId, score);
    setChecking(null);
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  return (
    <View>
      <View style={styles.header}>
        <Pressable onPress={onClose} hitSlop={12} style={[styles.back, { backgroundColor: p.fill }]} accessibilityLabel="Back">
          <Icon name="chevron-left" size={22} color={p.ink} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: p.ink }]}>Your list</Text>
          <Text style={[styles.subtitle, { color: p.ink2 }]}>
            {toTry.length} to try{done.length > 0 ? ` · ${done.length} checked off` : ''}
          </Text>
        </View>
      </View>

      <View style={styles.sorts}>
        {(['nearest', 'recent'] as const).map((k) => (
          <Pressable
            key={k}
            onPress={() => setSort(k)}
            style={[styles.sort, { backgroundColor: sort === k ? p.ink : p.fill }]}
            accessibilityRole="button"
            accessibilityState={{ selected: sort === k }}
          >
            <Text style={[styles.sortText, { color: sort === k ? p.bg : p.ink }]}>{k === 'nearest' ? 'Nearest' : 'Recently added'}</Text>
          </Pressable>
        ))}
        <Pressable
          onPress={() => setOpenOnly((o) => !o)}
          style={[styles.sort, styles.openChip, { backgroundColor: openOnly ? p.ink : p.fill }]}
          accessibilityRole="switch"
          accessibilityState={{ checked: openOnly }}
        >
          <Icon name="clock-outline" size={15} color={openOnly ? p.bg : p.ink} />
          <Text style={[styles.sortText, { color: openOnly ? p.bg : p.ink }]}>Open now</Text>
        </Pressable>
      </View>

      <View style={[styles.auto, { backgroundColor: p.fill, borderColor: p.hairline }]}>
        <Icon name="map-marker-radius" size={22} color={autoOn ? p.accent : p.ink2} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.autoTitle, { color: p.ink }]}>Auto check-in</Text>
          <Text style={[styles.autoSub, { color: p.ink2 }]}>
            {Platform.OS === 'web'
              ? 'On your iPhone: spend 10 minutes at a place on your list and it pins itself.'
              : autoBlocked
                ? 'Needs “Always” location for Pinky.'
                : 'Spend 10 minutes at a place on your list and it pins itself. Only the visit is saved, never your route.'}
          </Text>
          {autoBlocked && (
            <Pressable onPress={() => Linking.openSettings()} hitSlop={8}>
              <Text style={[styles.autoLink, { color: p.accent }]}>Open Settings</Text>
            </Pressable>
          )}
        </View>
        <Switch
          value={autoOn}
          onValueChange={toggleAuto}
          disabled={Platform.OS === 'web'}
          trackColor={{ true: p.accent, false: p.ink3 }}
          accessibilityLabel="Auto check-in"
        />
      </View>

      {toTry.length === 0 && (
        <Empty>Nothing to try yet. Tap Add to your list on any place, or on one a friend loves.</Empty>
      )}
      {openOnly && toTry.length > 0 && shown.length === 0 && (
        <Empty>Nothing on your list is open right now, as far as we know. Hours come from OpenStreetMap, so some places have none.</Empty>
      )}
      {shown.map((e) => (
        <View key={e.place.id}>
          <Row entry={e} onSelect={onSelect} checked={false} open={openOnly ? openLabel(e.place.id) : null} onCheck={() => setChecking(checking === e.place.id ? null : e.place.id)} />
          {checking === e.place.id && (
            <View style={[styles.checkIn, { backgroundColor: p.fill, borderColor: p.hairline }]}>
              <Text style={[styles.checkInTitle, { color: p.ink }]}>You went! How was it?</Text>
              <ScoreRow value={undefined} compact onCommit={(v) => checkOff(e.place.id, v)} />
              <Pressable onPress={() => removeWithUndo(e.place.id, e.place.name)} hitSlop={8} style={{ alignSelf: 'flex-start' }}>
                <Text style={[styles.remove, { color: p.ink2 }]}>Remove from list</Text>
              </Pressable>
            </View>
          )}
        </View>
      ))}

      {done.length > 0 && <SectionLabel>Checked off · {done.length}</SectionLabel>}
      {done.map((e) => (
        <Row key={e.place.id} entry={e} onSelect={onSelect} checked />
      ))}
    </View>
  );
}

function Row({ entry, checked, open, onSelect, onCheck }: { entry: ListEntry; checked: boolean; open?: string | null; onSelect: (id: string) => void; onCheck?: () => void }) {
  const p = usePalette();
  const { place, visit, distanceM } = entry;
  const h = visit.score !== null ? heat(visit.score) : null;
  const meta = [
    open ?? null,
    neighborhoodById(place.neighborhoodId)?.name,
    !checked && distanceM !== null ? formatMiles(distanceM) : null,
    checked && visit.checkedOffOn ? `checked off ${shortDate(visit.checkedOffOn)}` : visit.listedOn ? `added ${shortDate(visit.listedOn)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <View style={styles.row}>
      <Pressable
        onPress={onCheck}
        disabled={checked}
        hitSlop={10}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        accessibilityLabel={checked ? `${place.name}, checked off` : `Check off ${place.name}`}
        style={[
          styles.box,
          checked ? (h ? { backgroundColor: h.fill, borderColor: h.fill } : { backgroundColor: p.accent, borderColor: p.accent }) : { borderColor: p.ink3 },
        ]}
      >
        {checked && <Icon name="check-bold" size={15} color={h?.ink ?? p.bg} />}
      </Pressable>
      <Pressable onPress={() => onSelect(place.id)} style={({ pressed }) => [styles.rowBody, pressed && { opacity: 0.6 }]}>
        <View style={[styles.glyph, { borderColor: categoryColor[place.category] }]}>
          <CategoryGlyph category={place.category} kind={place.kind} size={14} color={categoryColor[place.category]} />
        </View>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={[styles.name, { color: checked ? p.ink2 : p.ink }]}>
            {place.name}
          </Text>
          <Text numberOfLines={1} style={[styles.meta, { color: p.ink2 }]}>
            {meta}
          </Text>
        </View>
        {checked && visit.score !== null && <Text style={[styles.score, { color: h?.edge ?? p.ink }]}>{formatScore(visit.score)}</Text>}
        {checked && visit.score === null && (
          <View style={[styles.scoreIt, { backgroundColor: p.accent }]}>
            <Text style={[styles.scoreItText, { color: p.accentInk }]}>Score it</Text>
          </View>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 4 },
  back: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  title: { ...fonts.display, fontSize: 28, lineHeight: 32, letterSpacing: -0.8 },
  subtitle: { fontSize: 14.5, marginTop: 1 },
  auto: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 16, marginTop: 8, marginBottom: 6, padding: 12, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  autoTitle: { fontSize: 15.5, fontWeight: '600' },
  autoSub: { fontSize: 13, marginTop: 2, lineHeight: 18 },
  autoLink: { fontSize: 13.5, fontWeight: '600', marginTop: 4 },
  sorts: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, marginTop: 14, marginBottom: 6 },
  sort: { height: 32, paddingHorizontal: 14, borderRadius: radius.pill, justifyContent: 'center' },
  sortText: { fontSize: 13.5, fontWeight: '600' },
  openChip: { flexDirection: 'row', alignItems: 'center', gap: 5, marginLeft: 'auto' },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 12, minHeight: 56 },
  box: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  rowBody: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  glyph: { width: 30, height: 30, borderRadius: 15, borderWidth: 1.5, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 16, fontWeight: '600' },
  meta: { fontSize: 13, marginTop: 1 },
  score: { ...fonts.displayBold, fontSize: 22 },
  scoreIt: { height: 28, paddingHorizontal: 12, borderRadius: radius.pill, justifyContent: 'center' },
  scoreItText: { fontSize: 13, fontWeight: '600' },
  checkIn: { marginLeft: 54, marginRight: 16, marginBottom: 8, padding: 12, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, gap: 10 },
  checkInTitle: { fontSize: 15, fontWeight: '600' },
  remove: { fontSize: 13.5, fontWeight: '600', textDecorationLine: 'underline' },
});
