// "You're at Lilia" at the top of Home (proposal 4, Oct 20, 2026): open Pinky in a place and it's
// on your map in two taps. Where you are is read once when Home opens (and when you come back
// to the app), on the phone, only if location is already on; it's sent nowhere but the same
// "What's here?" lookup press and hold uses, and never kept. Not the right place? "Not here?"
// opens press and hold at your spot. Already yours: "Been again". On your list: score it.
import * as Haptics from 'expo-haptics';
import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { ScoreRow } from '@/components/ScoreRow';
import { Postmark } from '@/components/Signature';
import { Text } from '@/components/Text';
import { usePlaceDetails } from '@/data/details';
import { fetchDirectoryPois } from '@/data/nearby';
import { storage } from '@/data/storage';
import { api, getState, useStore } from '@/data/store';
import { useSlot } from '@/features/home/slot';
import { openOnMap } from '@/features/map/openOnMap';
import { kindLabel } from '@/lib/kinds';
import { formatDistance, mergeNearby, type Poi } from '@/lib/poi';
import { formatScore } from '@/lib/score';
import type { LatLng } from '@/lib/types';
import { placeYoureAt } from '@/lib/youreAt';
import { categoryLabel, fonts, radius, usePalette } from '@/theme';

// "Not now" holds for this place until the app restarts.
const dismissed = new Set<string>();

/** Where you are, once. The web preview has no GPS: `places.devHere` = "lat,lng" stands in. */
async function readHere(): Promise<{ coord: LatLng; accuracyM: number | null } | null> {
  if (Platform.OS === 'web') {
    const dev = __DEV__ ? storage.get('places.devHere') : null;
    const m = dev?.match(/^(-?\d+\.\d+),(-?\d+\.\d+)$/);
    return m ? { coord: { latitude: Number(m[1]), longitude: Number(m[2]) }, accuracyM: 10 } : null;
  }
  const perm = await Location.getForegroundPermissionsAsync();
  if (!perm.granted) return null;
  const pos = await Promise.race([
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
    new Promise<null>((r) => setTimeout(() => r(null), 8000)),
  ]).catch(() => null);
  return pos ? { coord: { latitude: pos.coords.latitude, longitude: pos.coords.longitude }, accuracyM: pos.coords.accuracy ?? null } : null;
}

export function YoureAt() {
  const p = usePalette();
  const meId = useStore((s) => s.meId);
  const visits = useStore((s) => s.visits);
  const [at, setAt] = useState<{ poi: Poi; coord: LatLng } | null>(null);
  const [done, setDone] = useState<{ id: string; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    const look = async () => {
      const here = await readHere().catch(() => null);
      if (!here || !live) return;
      const dir = await fetchDirectoryPois(here.coord);
      if (!live) return;
      const mine = [...getState().places.values()].filter((pl) => getState().visits.some((v) => v.userId === getState().meId && v.placeId === pl.id));
      const guess = placeYoureAt(mergeNearby(here.coord, mine, dir ?? []), here.accuracyM);
      if (guess && !dismissed.has(guess.id)) setAt({ poi: guess, coord: here.coord });
    };
    look();
    const sub = AppState.addEventListener('change', (st) => st === 'active' && look());
    return () => {
      live = false;
      sub.remove();
    };
  }, []);

  // Its type ("Moroccan"), from the free directory details.
  const detail = usePlaceDetails(at ? [{ key: at.poi.id, name: at.poi.name, coord: at.poi.coord, category: at.poi.category, poiId: at.poi.id.startsWith('fsq:') ? at.poi.id : undefined }] : []).get(at?.poi.id ?? '')?.detail;

  // Home shows one card at a time (features/home/slot): this one comes first.
  const shows = useSlot('youreAt', !!done || !!at);
  if (!shows) return null;
  if (done) {
    return (
      <Animated.View entering={FadeIn.duration(240)} style={[styles.card, { backgroundColor: p.fill }]}>
        <Text style={[styles.doneText, { color: p.ink }]}>{done.text}</Text>
        <Pressable onPress={() => openOnMap({ place: done.id })} hitSlop={8} accessibilityRole="button">
          <Text style={[styles.link, { color: p.ink2 }]}>Add a note or a photo</Text>
        </Pressable>
      </Animated.View>
    );
  }
  if (!at) return null;
  const { poi } = at;
  const mine = poi.placeId ? visits.find((v) => v.userId === meId && v.placeId === poi.placeId) : undefined;
  const success = () => Platform.OS !== 'web' && Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  const save = (score: number) => {
    let id: string;
    if (poi.placeId && mine) {
      api.rescore(poi.placeId, score);
      id = poi.placeId;
    } else {
      id = api.pinPlace({ name: poi.name, category: poi.category, kind: poi.kind, coord: poi.coord, address: poi.address, score, existingPlaceId: poi.placeId, poiId: poi.placeId ? undefined : poi.id });
    }
    success();
    setDone({ id, text: `${poi.name} is on your map: ${formatScore(score)}.` });
  };
  const notNow = () => {
    dismissed.add(poi.id);
    setAt(null);
  };

  return (
    <Animated.View entering={FadeInDown.duration(300)} style={[styles.card, { backgroundColor: p.fill }]}>
      <Postmark>{mine?.status === 'been' ? 'Back again?' : mine?.status === 'want' ? 'On your list' : 'You’re at'}</Postmark>
      <View style={styles.row}>
        <Text style={[styles.name, { color: p.ink }]} numberOfLines={2}>
          {poi.name}
        </Text>
        <Text style={[styles.meta, { color: p.ink2 }]} numberOfLines={1}>
          {[detail ?? kindLabel(poi.kind, poi.category, categoryLabel), formatDistance(poi.distanceM)].join(' · ')}
        </Text>
      </View>
      {mine?.status === 'been' ? (
        <Pressable
          onPress={() => {
            api.beenAgain(poi.placeId!);
            success();
            setDone({ id: poi.placeId!, text: `Another visit to ${poi.name}.` });
          }}
          accessibilityRole="button"
          style={({ pressed }) => [styles.again, { backgroundColor: p.ink, opacity: pressed ? 0.8 : 1 }]}
        >
          <Text style={[styles.againText, { color: p.bg }]}>Been again</Text>
        </Pressable>
      ) : (
        <View style={{ marginTop: 6 }}>
          <ScoreRow compact value={undefined} onCommit={(v) => v !== null && save(v)} />
        </View>
      )}
      <View style={styles.foot}>
        <Pressable onPress={() => openOnMap({ add: at.coord })} hitSlop={8} accessibilityRole="button">
          <Text style={[styles.link, { color: p.ink2 }]}>Not here?</Text>
        </Pressable>
        <Pressable onPress={notNow} hitSlop={8} accessibilityRole="button">
          <Text style={[styles.link, { color: p.ink3 }]}>Not now</Text>
        </Pressable>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 16, marginTop: 22, padding: 16, borderRadius: radius.lg, gap: 4 },
  row: { gap: 2, marginTop: 4 },
  name: { ...fonts.display, fontSize: 26, lineHeight: 30, letterSpacing: -0.6 },
  meta: { fontSize: 14 },
  again: { alignSelf: 'flex-start', height: 38, paddingHorizontal: 18, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  againText: { fontSize: 15 },
  foot: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  link: { fontSize: 14, textDecorationLine: 'underline' },
  doneText: { ...fonts.display, fontSize: 20, lineHeight: 26 },
});
