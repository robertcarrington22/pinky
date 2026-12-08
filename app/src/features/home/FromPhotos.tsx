// "From your photos" on Home (proposal 2, Oct 21, 2026): "Looks like you were at Lilia on
// Sunday." Slide a score and it's on your map, with the photo. First it asks, plainly, and
// only if you say yes does the phone look (features/photos/fromPhotos). Nothing about your
// photos is saved; "Not here" forgets that moment for good.
import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { ScoreRow } from '@/components/ScoreRow';
import { Postmark } from '@/components/Signature';
import { Text } from '@/components/Text';
import { storage } from '@/data/storage';
import { api, getState } from '@/data/store';
import { useSlot } from '@/features/home/slot';
import { askPhotoAccess, dismissMoment, findPlacesInPhotos, photoAccess, type PhotoSuggestion } from '@/features/photos/fromPhotos';
import { storePhoto } from '@/features/photo/pickPhoto';
import { CITY } from '@/lib/city';
import { kindLabel } from '@/lib/kinds';
import { dayIn, momentDay } from '@/lib/moments';
import { formatScore } from '@/lib/score';
import { categoryLabel, fonts, radius, usePalette } from '@/theme';

const INVITE_NO = 'places.photosInviteNo';
// One look per app session; Home remounts often.
const session: { found: PhotoSuggestion[] | null } = { found: null };
const remember = (list: PhotoSuggestion[]) => {
  session.found = list;
  return list;
};

export function FromPhotos() {
  const p = usePalette();
  const [access, setAccess] = useState<Awaited<ReturnType<typeof photoAccess>> | null>(null);
  const [list, setList] = useState<PhotoSuggestion[] | null>(session.found);
  const [today] = useState(() => dayIn(Date.now(), CITY.timeZone));
  const [looking, setLooking] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [invited, setInvited] = useState(() => storage.get(INVITE_NO) !== '1');

  const look = async () => {
    setLooking(true);
    setList(remember(await findPlacesInPhotos().catch(() => [])));
    setLooking(false);
  };
  useEffect(() => {
    let live = true;
    photoAccess().then((a) => {
      if (!live) return;
      setAccess(a);
      if (a === 'granted' && !session.found) void look();
    });
    return () => {
      live = false;
    };
  }, []);

  // Home shows one card at a time (features/home/slot): this one comes second.
  const usable = !!access && access !== 'unavailable' && access !== 'denied';
  const shows = useSlot('photos', usable && (access === 'undetermined' ? invited : !!done || (!looking && !!list && list.length > 0)));
  if (!shows || !access || access === 'unavailable' || access === 'denied') return null;

  if (access === 'undetermined') {
    if (!invited) return null;
    return (
      <Animated.View entering={FadeInDown.duration(300)} style={[styles.card, { backgroundColor: p.fill }]}>
        <Postmark>From your photos</Postmark>
        <Text style={[styles.title, { color: p.ink }]}>Add the places in your camera roll</Text>
        <Text style={[styles.body, { color: p.ink2 }]}>
          Pinky can look at where your photos from the last two weeks were taken and suggest the places. Nothing about your photos is saved, only the places you add.
        </Text>
        <View style={styles.inviteRow}>
          <Pressable
            onPress={async () => {
              const ok = await askPhotoAccess();
              setAccess(ok ? 'granted' : 'denied');
              if (ok) void look();
            }}
            accessibilityRole="button"
            style={({ pressed }) => [styles.button, { backgroundColor: p.ink, opacity: pressed ? 0.8 : 1 }]}
          >
            <Text style={[styles.buttonText, { color: p.bg }]}>Look at my photos</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              storage.set(INVITE_NO, '1');
              setInvited(false);
            }}
            hitSlop={8}
            accessibilityRole="button"
          >
            <Text style={[styles.link, { color: p.ink3 }]}>Not now</Text>
          </Pressable>
        </View>
      </Animated.View>
    );
  }

  if (done) {
    return (
      <Animated.View entering={FadeIn.duration(240)} style={[styles.card, { backgroundColor: p.fill }]}>
        <Text style={[styles.doneText, { color: p.ink }]}>{done}</Text>
      </Animated.View>
    );
  }
  if (looking || !list || list.length === 0) return null;

  const drop = (key: string) => setList(remember((session.found ?? []).filter((x) => x.key !== key)));
  const add = async (sg: PhotoSuggestion, score: number) => {
    const { poi } = sg;
    const photo = sg.photo ? await storePhoto(sg.photo.uri, sg.photo.width, sg.photo.height).catch(() => null) : null;
    const s = getState();
    const mine = poi.placeId ? s.visits.find((v) => v.userId === s.meId && v.placeId === poi.placeId) : undefined;
    if (poi.placeId && mine) {
      api.rescore(poi.placeId, score);
      if (photo) api.addThought(poi.placeId, '', photo);
    } else {
      api.pinPlace({ name: poi.name, category: poi.category, kind: poi.kind, coord: poi.coord, address: poi.address, score, existingPlaceId: poi.placeId, poiId: poi.placeId ? undefined : poi.id, photo: photo ?? undefined });
    }
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    drop(sg.key);
    setDone(`${poi.name} is on your map: ${formatScore(score)}.`);
    setTimeout(() => setDone(null), 2500);
  };

  return (
    <View style={styles.wrap}>
      <Text style={[styles.label, { color: p.ink3 }]}>From your photos</Text>
      {list.map((sg) => (
        <Animated.View key={sg.key} entering={FadeInDown.duration(260)} style={[styles.row, { borderBottomColor: p.hairline }]}>
          <View style={styles.top}>
            {sg.photo ? <Image source={{ uri: sg.photo.uri }} style={[styles.thumb, { backgroundColor: p.fill }]} /> : null}
            <View style={{ flex: 1 }}>
              <Text style={[styles.lede, { color: p.ink2 }]}>Looks like you were at</Text>
              <Text style={[styles.name, { color: p.ink }]} numberOfLines={2}>
                {sg.poi.name}
              </Text>
              <Text style={[styles.meta, { color: p.ink2 }]} numberOfLines={1}>
                {[momentDay(sg.day, today), kindLabel(sg.poi.kind, sg.poi.category, categoryLabel), sg.photos > 1 ? `${sg.photos} photos` : null].filter(Boolean).join(' · ')}
              </Text>
            </View>
          </View>
          <ScoreRow compact value={undefined} onCommit={(v) => v !== null && void add(sg, v)} />
          <Pressable
            onPress={() => {
              dismissMoment(sg.key);
              drop(sg.key);
            }}
            hitSlop={8}
            accessibilityRole="button"
            style={{ alignSelf: 'flex-start' }}
          >
            <Text style={[styles.link, { color: p.ink3 }]}>Not here</Text>
          </Pressable>
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 16, marginTop: 22, padding: 16, borderRadius: radius.lg, gap: 6 },
  title: { ...fonts.display, fontSize: 22, lineHeight: 27, letterSpacing: -0.4, marginTop: 2 },
  body: { fontSize: 14.5, lineHeight: 20 },
  inviteRow: { flexDirection: 'row', alignItems: 'center', gap: 18, marginTop: 8 },
  button: { height: 40, paddingHorizontal: 18, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 15 },
  link: { fontSize: 14, textDecorationLine: 'underline' },
  doneText: { ...fonts.display, fontSize: 20, lineHeight: 26 },
  wrap: {},
  // Home's section label.
  label: { paddingHorizontal: 20, marginTop: 30, marginBottom: 8, fontSize: 13.5 },
  row: { paddingHorizontal: 20, paddingVertical: 14, gap: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  top: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  thumb: { width: 60, height: 75, borderRadius: radius.sm },
  lede: { fontSize: 13.5 },
  name: { ...fonts.display, fontSize: 22, lineHeight: 26, letterSpacing: -0.4 },
  meta: { fontSize: 13.5, marginTop: 2 },
});
