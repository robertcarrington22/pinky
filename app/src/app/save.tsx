// "Share → Pinky" lands here (Robert, Oct 19, 2026: "i love the save from instagram or tik
// tok feature"). A TikTok, Instagram or maps link, a web page or plain text: we guess the place
// (lib/shared, data/shared), you confirm it in one tap, and it goes on your list with a private
// note of where you saw it ("Saved from TikTok", the caption and the link), so searching
// "tiktok" or a word from the caption finds it later. No paid data: the directory search we
// already run, TikTok's public captions, and nothing fetched from Instagram.
// Opening it in the browser preview: /save?text=...&url=...
import * as Haptics from 'expo-haptics';
import * as Location from 'expo-location';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useShareIntentContext } from 'expo-share-intent';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CloseButton } from '@/components/CloseButton';
import { CategoryGlyph, Icon } from '@/components/Glyph';
import { Postmark, Quote } from '@/components/Signature';
import { Text, TextInput } from '@/components/Text';
import { useCitySearch } from '@/data/citySearch';
import { LIVE } from '@/data/live/config';
import { useSession } from '@/data/live/session';
import { onboarding } from '@/data/onboarding';
import { readShared, shares, type SharedPayload } from '@/data/shared';
import { api, useStore } from '@/data/store';
import { openOnMap } from '@/features/map/openOnMap';
import { distanceM } from '@/lib/geo';
import { kindLabel } from '@/lib/kinds';
import { NEIGHBORHOODS } from '@/lib/neighborhoods';
import type { Poi } from '@/lib/poi';
import { formatMiles } from '@/lib/list';
import { CITY } from '@/lib/city';
import { bestFirst, hoodMentioned, savedNote, sourceLabel, type Shared } from '@/lib/shared';
import type { LatLng } from '@/lib/types';
import { categoryColor, categoryLabel, fonts, radius, usePalette } from '@/theme';

// Until we know better: the middle of the city.
const CITY_CENTER: LatLng = CITY.center;

/** Leave: the map with the place open, or back where you were (Home when there's nothing to go back to). */
function leave(place?: string) {
  if (place) openOnMap({ place });
  else if (router.canGoBack()) router.back();
  else if (router.canDismiss()) {
    router.dismissAll();
    router.navigate('/home');
  } else router.replace('/home');
}

export default function Save() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ text?: string; url?: string }>();
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  const session = useSession();
  const meId = useStore((s) => s.meId);
  const places = useStore((s) => s.places);
  const visits = useStore((s) => s.visits);

  // What was shared: from the share sheet, a preview link, or kept from before signing in.
  const [kept] = useState<SharedPayload | null>(() => {
    const fromParams = params.text || params.url ? { text: params.text ?? null, url: params.url ?? null } : null;
    const p0 = fromParams ?? shares.pending();
    if (p0) shares.remember(p0);
    return p0;
  });
  const fromSheet = useMemo<SharedPayload | null>(
    () => (hasShareIntent ? { text: shareIntent.text ?? null, url: shareIntent.webUrl ?? null, title: shareIntent.meta?.title ?? null } : null),
    [hasShareIntent, shareIntent],
  );
  const payload = fromSheet ?? kept;
  // Kept on the phone until it's saved, so signing in first doesn't lose it.
  useEffect(() => {
    if (fromSheet) shares.remember(fromSheet);
  }, [fromSheet]);
  const finish = () => {
    shares.forget();
    resetShareIntent();
  };

  const signedIn = !LIVE || session.status === 'ready';
  const onboarded = onboarding.done();
  const [shared, setShared] = useState<(Shared & { author?: string }) | null>(null);
  const [query, setQuery] = useState('');
  const [here, setHere] = useState<LatLng | null>(null);
  const [saved, setSaved] = useState<{ id: string; name: string; already: boolean } | null>(null);

  useEffect(() => {
    if (!payload) return;
    let live = true;
    readShared(payload).then((s) => {
      if (!live) return;
      setShared(s);
      setQuery((q) => q || s.names[0] || '');
    });
    return () => {
      live = false;
    };
  }, [payload]);

  // Where to search from: the spot a maps link names, a neighborhood the caption names, where
  // you are (read once, never kept), or the middle of the city.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    Location.getForegroundPermissionsAsync()
      .then((perm) => (perm.granted ? Location.getLastKnownPositionAsync() : null))
      .then((pos) => pos && setHere({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }))
      .catch(() => undefined);
  }, []);
  const hood = useMemo(() => hoodMentioned(shared?.caption, NEIGHBORHOODS), [shared?.caption]);
  const near = shared?.coord ?? hood?.center ?? here ?? CITY_CENTER;
  const search = useCitySearch(query, near);
  const results = useMemo(() => bestFirst(search.results, query), [search.results, query]);
  const loading = search.loading;

  // Already yours? Same name, same spot.
  const mineAt = (poi: Poi) => {
    for (const v of visits) {
      if (v.userId !== meId) continue;
      const pl = places.get(v.placeId);
      if (pl && pl.name.toLowerCase() === poi.name.toLowerCase() && distanceM(pl.coord, poi.coord) < 150) return { place: pl, visit: v };
    }
    return null;
  };

  if (LIVE && session.status === 'loading') return null;
  if (!signedIn) return <Redirect href="/sign-in" />;
  if (!onboarded) return <Redirect href="/welcome" />;
  if (!payload && !saved && !shared) return <Redirect href="/home" />;

  const done = () => {
    finish();
    leave();
  };
  const save = (poi: Poi) => {
    const mine = mineAt(poi);
    finish();
    if (mine) return setSaved({ id: mine.place.id, name: mine.place.name, already: true });
    const id = api.pinPlace({
      name: poi.name,
      category: poi.category,
      kind: poi.kind,
      coord: poi.coord,
      address: poi.address,
      score: null,
      thought: shared ? savedNote(shared) : undefined,
      existingPlaceId: poi.placeId,
      poiId: poi.id,
    });
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setSaved({ id, name: poi.name, already: false });
  };

  const from = shared ? [`From ${sourceLabel(shared.source)}`, shared.author ? `@${shared.author}` : null].filter(Boolean).join(' · ') : '';

  return (
    <View style={[styles.root, { backgroundColor: p.bg, paddingTop: insets.top + 12 }]}>
      <View style={[styles.pad, styles.head]}>
        <Postmark>{from || 'Shared with Pinky'}</Postmark>
        <CloseButton onPress={done} label="Done" />
      </View>

      {saved ? (
        <Animated.View entering={FadeInDown.duration(320)} style={[styles.flex, styles.pad]}>
          <Text style={[styles.title, { color: p.ink, marginTop: 28 }]}>
            {saved.already ? `${saved.name} is already yours.` : `${saved.name} is on your list.`}
          </Text>
          <Text style={[styles.body, { color: p.ink2 }]}>
            {saved.already
              ? 'It was already on your map or your list, so nothing changed.'
              : `We kept a private note of where you saw it, so searching “${shared ? sourceLabel(shared.source) : 'saved'}” finds it again.`}
          </Text>
          <View style={styles.flex} />
          <View style={{ paddingBottom: insets.bottom + 16 }}>
            <Pressable onPress={() => leave(saved.id)} accessibilityRole="button" style={({ pressed }) => [styles.primary, { backgroundColor: p.ink, transform: [{ scale: pressed ? 0.98 : 1 }] }]}>
              <Text style={[styles.primaryText, { color: p.bg }]}>See it on the map</Text>
            </Pressable>
            <Pressable onPress={() => leave()} hitSlop={8} accessibilityRole="button" style={styles.secondary}>
              <Text style={[styles.secondaryText, { color: p.ink2 }]}>Done</Text>
            </Pressable>
          </View>
        </Animated.View>
      ) : (
        <View style={styles.flex}>
          <View style={styles.pad}>
            <Text style={[styles.title, { color: p.ink }]}>Save it to your list</Text>
            {shared?.caption ? (
              <Quote style={styles.caption} lines={3}>
                {shared.caption}
              </Quote>
            ) : shared?.source === 'instagram' ? (
              <Text style={[styles.body, { color: p.ink2 }]}>Instagram doesn’t say which place a post is about. Type its name and we’ll find it.</Text>
            ) : null}
            {shared && shared.names.length > 1 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
                {shared.names.map((n) => (
                  <Pressable
                    key={n}
                    onPress={() => setQuery(n)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: query === n }}
                    style={[styles.chip, query === n ? { backgroundColor: p.ink } : { borderColor: p.hairline, borderWidth: StyleSheet.hairlineWidth }]}
                  >
                    <Text style={[styles.chipText, { color: query === n ? p.bg : p.ink }]}>{n}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}
            <View style={[styles.search, { backgroundColor: p.fill }]}>
              <Icon name="magnify" size={20} color={p.ink2} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="The place’s name"
                placeholderTextColor={p.ink3}
                style={[styles.searchInput, { color: p.ink }]}
                autoCorrect={false}
                autoFocus={!!shared && shared.names.length === 0}
                returnKeyType="search"
              />
              {(loading || !shared) && <ActivityIndicator color={p.ink3} />}
            </View>
            {hood && <Text style={[styles.near, { color: p.ink3 }]}>Looking around {hood.name} first.</Text>}
          </View>

          <ScrollView style={styles.flex} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>
            {results.map((poi, i) => {
              const c = categoryColor[poi.category];
              const mine = mineAt(poi);
              return (
                <Animated.View key={poi.id} entering={FadeIn.delay(30 * i).duration(200)}>
                  <Pressable
                    onPress={() => save(poi)}
                    accessibilityRole="button"
                    accessibilityLabel={mine ? `${poi.name}, already yours` : `Add ${poi.name} to your list`}
                    style={({ pressed }) => [styles.result, { borderBottomColor: p.hairline }, pressed && { backgroundColor: p.fill }]}
                  >
                    <View style={[styles.glyph, { backgroundColor: c + '1F' }]}>
                      <CategoryGlyph category={poi.category} kind={poi.kind} size={16} color={c} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.resultName, { color: p.ink }]} numberOfLines={1}>
                        {poi.name}
                      </Text>
                      <Text style={[styles.resultMeta, { color: p.ink2 }]} numberOfLines={1}>
                        {[kindLabel(poi.kind, poi.category, categoryLabel), poi.address, formatMiles(distanceM(near, poi.coord))].filter(Boolean).join(' · ')}
                      </Text>
                    </View>
                    {mine ? (
                      <Text style={[styles.yours, { color: p.ink3 }]}>{mine.visit.status === 'want' ? 'On your list' : 'On your map'}</Text>
                    ) : (
                      <View style={[styles.add, { borderColor: p.hairline }]}>
                        <Icon name="bookmark-plus-outline" size={17} color={p.ink} />
                      </View>
                    )}
                  </Pressable>
                </Animated.View>
              );
            })}
            {query.trim().length >= 3 && !loading && results.length === 0 && (
              <Text style={[styles.none, { color: p.ink2 }]}>Nothing by that name yet. Try fewer letters, or just the first word.</Text>
            )}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  pad: { paddingHorizontal: 22 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { ...fonts.display, fontSize: 34, lineHeight: 38, letterSpacing: -1.1, marginTop: 14 },
  body: { fontSize: 16.5, lineHeight: 23, marginTop: 10 },
  caption: { fontSize: 17, lineHeight: 24, marginTop: 12 },
  chips: { gap: 8, paddingTop: 14 },
  chip: { height: 32, paddingHorizontal: 12, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontSize: 14 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16, paddingHorizontal: 12, height: 48, borderRadius: radius.md },
  searchInput: { flex: 1, fontSize: 17, height: 46 },
  near: { fontSize: 13, marginTop: 8 },
  result: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 22, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  glyph: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  resultName: { ...fonts.display, fontSize: 19, letterSpacing: -0.4 },
  resultMeta: { fontSize: 13.5, marginTop: 1 },
  yours: { fontSize: 13 },
  add: { width: 34, height: 34, borderRadius: 17, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  none: { paddingHorizontal: 22, paddingVertical: 16, fontSize: 15 },
  primary: { height: 54, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 17, letterSpacing: -0.2 },
  secondary: { alignItems: 'center', paddingVertical: 14 },
  secondaryText: { fontSize: 15.5, textDecorationLine: 'underline' },
});
