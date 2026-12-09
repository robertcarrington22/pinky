// First run. No tutorial: the point lands when your own map appears. Four short steps:
// what this is, location (it starts where you are), your favorite places (search, slide a
// score; as many as you like), and one friend: Invite is the big button, and a small link skips it,
// since Apple doesn't allow making people invite others to get in (guideline 3.2.2; Robert,
// Dec 9, 2026). Then Home; the map's short guide shows what
// you can do the first time you open it (features/map/MapGuide). `?step=places` jumps straight to adding (Home's empty state).
// Arriving from a friend's invite (data/invite), the first screen says who invited you; saying
// yes makes you friends, then location, then straight onto their map: no places or invite steps.
import * as Haptics from 'expo-haptics';
import * as Location from 'expo-location';
import { router, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useEffect, useState } from 'react';
import Animated, { Easing, FadeIn, FadeInDown, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Logo } from '@/components/Logo';
import { SwipeBack } from '@/features/sheet/SwipeBack';
import { CategoryGlyph, Icon } from '@/components/Glyph';
import { ScoreRow } from '@/components/ScoreRow';
import { ScoreChip } from '@/components/Signature';
import { Text, TextInput } from '@/components/Text';
import { useCitySearch } from '@/data/citySearch';
import { invites, shareInvite, type Inviter } from '@/data/invite';
import { onboarding } from '@/data/onboarding';
import { requestOnMap } from '@/features/map/openOnMap';
import { api, useStore } from '@/data/store';
import { CITY } from '@/lib/city';
import { distanceM } from '@/lib/geo';
import { heat } from '@/lib/heat';
import { isKind, kindLabel } from '@/lib/kinds';
import type { Poi } from '@/lib/poi';
import type { LatLng } from '@/lib/types';
import { count } from '@/lib/words';
import { categoryColor, categoryLabel, fonts, radius, usePalette } from '@/theme';

type Step = 'hello' | 'location' | 'places' | 'friend';
const STARTER_DETAIL = new Map(CITY.starters.map((st) => [st.id, st.detail]));
const NYC: LatLng = { latitude: 40.7306, longitude: -73.9866 };

const success = () => {
  if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
};

export default function Welcome() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ step?: string }>();
  const meId = useStore((s) => s.meId);
  const people = useStore((s) => s.people);
  const me = people.find((x) => x.id === meId);
  const [step, setStep] = useState<Step>(params.step === 'places' ? 'places' : 'hello');
  const [near, setNear] = useState<LatLng>(NYC);
  const [added, setAdded] = useState<{ id: string; name: string; score: number }[]>([]);
  // An invite you opened: who sent it (undefined while asking), and the friend once you said yes.
  const [code] = useState(() => invites.pending());
  const [inviter, setInviter] = useState<Inviter | null | undefined>(code ? undefined : null);
  const [friend, setFriend] = useState<Inviter | null>(null);
  const [joining, setJoining] = useState(false);
  // The invite step: sending, and whether you closed the share sheet without sending (then it
  // says so and waits: Invite again, or the small skip).
  const [sharing, setSharing] = useState(false);
  const [unsent, setUnsent] = useState(false);
  useEffect(() => {
    if (!code) return;
    let live = true;
    invites.preview(code).then((who) => {
      if (!live) return;
      setInviter(who);
      if (!who) invites.forget();
    });
    return () => {
      live = false;
    };
  }, [code]);

  const finish = () => {
    onboarding.finish();
    // Replace first run with the tabs (so swiping back can't return here). First run ends on
    // Home, never on a place card (Robert, Oct 12, 2026); after an invite, on your friend's map.
    if (friend) {
      requestOnMap({ person: friend.id });
      router.replace('/');
    } else router.replace('/home');
  };

  const join = async () => {
    if (!code) return;
    setJoining(true);
    const who = await invites.accept(code).catch(() => null);
    invites.forget();
    setJoining(false);
    if (!who) return setInviter(null); // gone stale: the usual first run
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setFriend(who);
    setStep('location');
  };
  // After location: your friend's map if you came by invite, otherwise your favorite places.
  const afterLocation = () => (friend ? finish() : setStep('places'));

  const askLocation = async () => {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.granted) {
        const pos = await Location.getLastKnownPositionAsync();
        if (pos) setNear({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
      }
    } catch {
      // Carry on: search still works from the middle of the city.
    }
    afterLocation();
  };

  // Swipe in from the left edge to go back a step (Robert, Oct 12, 2026). Opened straight
  // at "places" from Home, going back from there leaves first run.
  const stepBack = () => {
    if (step === 'friend') setStep('places');
    else if (step === 'places') {
      if (params.step === 'places') router.back();
      else setStep('location');
    } else if (step === 'location') setStep('hello');
  };

  return (
    <View style={[styles.root, { backgroundColor: p.bg, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16 }]}>
      {step !== 'hello' && !friend && (
        <View style={styles.dots}>
          {(['location', 'places', 'friend'] as Step[]).map((s) => (
            <View key={s} style={[styles.dot, { backgroundColor: s === step ? p.ink : p.hairline }]} />
          ))}
        </View>
      )}

      {step === 'hello' && inviter === undefined && (
        <View style={[styles.flex, styles.center]}>
          <ActivityIndicator color={p.ink3} />
        </View>
      )}

      {step === 'hello' && inviter && (
        <Animated.View entering={FadeIn.duration(400)} style={styles.flex}>
          <Pins />
          <View style={styles.pad}>
            <Logo size={34} />
            <Text style={[styles.hero, { color: p.ink }]}>{inviter.name} invited you.</Text>
            <Text style={[styles.body, { color: p.ink2 }]}>
              Say yes and you’re friends on Pinky: you’ll see {inviter.name}’s map, and {inviter.name} will see yours. Places you mark Just me stay yours.
            </Text>
          </View>
          <View style={styles.flex} />
          <View style={styles.pad}>
            <Primary label={joining ? '…' : `See ${inviter.name}’s map`} onPress={join} />
            <Secondary
              label="Not now"
              onPress={() => {
                invites.forget();
                setInviter(null);
              }}
            />
          </View>
        </Animated.View>
      )}

      {step === 'hello' && inviter === null && (
        <Animated.View entering={FadeIn.duration(400)} style={styles.flex}>
          <Pins />
          <View style={styles.pad}>
            <Logo size={34} />
            <Text style={[styles.hero, { color: p.ink }]}>Your New York.</Text>
            <Text style={[styles.body, { color: p.ink2 }]}>
              Every place you’ve been, what you thought of it, and where your friends go. Built by you, one pin at a time.
            </Text>
          </View>
          <View style={styles.flex} />
          <View style={styles.pad}>
            <Primary label="Get started" onPress={() => setStep('location')} />
          </View>
        </Animated.View>
      )}

      {step === 'location' && (
        <Animated.View entering={FadeInDown.duration(320)} style={styles.flex}>
          <View style={styles.pad}>
            <Text style={[styles.title, { color: p.ink }]}>Start where you are.</Text>
            <Text style={[styles.body, { color: p.ink2 }]}>
              Pinky opens the map where you’re standing, and a pin you drop lands right there. It never saves where you go, only the places you add.
            </Text>
          </View>
          <View style={[styles.flex, styles.center]}>
            <Here />
          </View>
          <View style={styles.pad}>
            <Primary label="Turn on location" onPress={askLocation} />
            <Secondary
              label="Not now"
              onPress={() => {
                onboarding.skipLocation();
                afterLocation();
              }}
            />
          </View>
        </Animated.View>
      )}

      {/* Opened from Home's empty state you're already in, so adding places ends there. */}
      {step === 'places' && <AddLoved near={near} added={added} onAdded={(a) => setAdded((x) => [...x, a])} onNext={() => (params.step === 'places' ? finish() : setStep('friend'))} />}

      {step === 'friend' && (
        <Animated.View entering={FadeInDown.duration(320)} style={styles.flex}>
          <View style={styles.pad}>
            <Text style={[styles.title, { color: p.ink }]}>Bring one friend.</Text>
            <Text style={[styles.body, { color: p.ink2 }]}>
              Pinky is better with someone whose taste you trust. Send one friend an invite. When they join, you’ll see the places you both love.
            </Text>
          </View>
          <View style={styles.flex} />
          <View style={styles.pad}>
            {unsent && (
              <Animated.View entering={FadeIn.duration(200)}>
                <Text style={[styles.unsent, { color: p.ink2 }]}>Not sent yet. One friend is all it takes.</Text>
              </Animated.View>
            )}
            <Primary
              label={sharing ? 'Opening…' : 'Invite a friend'}
              onPress={async () => {
                if (sharing) return;
                setSharing(true);
                const sent = await shareInvite(me?.handle);
                setSharing(false);
                if (sent) finish();
                else setUnsent(true);
              }}
            />
            <Secondary label="I’ll invite someone later" onPress={finish} />
          </View>
        </Animated.View>
      )}
      {step !== 'hello' && <SwipeBack onBack={stepBack} />}
    </View>
  );
}

/** Step three: search, tap, slide a score. As many as you like; one is enough to go on. */
function AddLoved({ near, added, onAdded, onNext }: { near: LatLng; added: { id: string; name: string; score: number }[]; onAdded: (a: { id: string; name: string; score: number }) => void; onNext: () => void }) {
  const p = usePalette();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Poi | null>(null);
  const { results, loading } = useCitySearch(q, near);
  const searching = q.trim().length >= 3;
  // Before you type: places most people here have been, nearest first, one tap to score.
  const starters: Poi[] = CITY.starters
    .filter((st) => !added.some((a) => a.name === st.name))
    .map((st) => ({ id: st.id, name: st.name, category: st.category, kind: isKind(st.kind) ? st.kind : undefined, coord: st.coord, address: st.address, distanceM: distanceM(near, st.coord) }))
    .sort((a, b) => a.distanceM - b.distanceM)
    .slice(0, 10);
  const shown = searching ? results.filter((r) => !added.some((a) => a.name === r.name)) : q.trim().length === 0 ? starters : [];

  const add = (poi: Poi, score: number) => {
    const id = api.pinPlace({ name: poi.name, category: poi.category, kind: poi.kind, coord: poi.coord, address: poi.address, score, existingPlaceId: poi.placeId, poiId: poi.id });
    onAdded({ id, name: poi.name, score });
    setOpen(null);
    setQ('');
    success();
  };

  return (
    <Animated.View entering={FadeInDown.duration(320)} style={styles.flex}>
      <View style={styles.pad}>
        <Text style={[styles.title, { color: p.ink }]}>Add your favorite places.</Text>
        <Text style={[styles.body, { color: p.ink2 }]}>Search, tap, slide a score. You can change a score any time.</Text>
        <View style={[styles.search, { backgroundColor: p.fill }]}>
          <Icon name="magnify" size={20} color={p.ink2} />
          <TextInput
            value={q}
            onChangeText={(t) => {
              setQ(t);
              setOpen(null);
            }}
            placeholder="A restaurant, a bar, a park…"
            placeholderTextColor={p.ink3}
            style={[styles.searchInput, { color: p.ink }]}
            autoCorrect={false}
            returnKeyType="search"
          />
          {loading && <ActivityIndicator color={p.ink3} />}
        </View>
        {added.length > 0 && (
          <View style={styles.added}>
            {added.map((a) => (
              <View key={a.id} style={[styles.addedChip, { borderColor: p.hairline }]}>
                <ScoreChip score={a.score} size="sm" />
                <Text style={[styles.addedName, { color: p.ink }]} numberOfLines={1}>
                  {a.name}
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>

      <ScrollView style={styles.flex} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 12 }}>
        {!searching && shown.length > 0 && <Text style={[styles.startersLabel, { color: p.ink3 }]}>{CITY.startersLabel}</Text>}
        {shown.map((poi) => {
          const c = categoryColor[poi.category];
          const isOpen = open?.id === poi.id;
          return (
            <View key={poi.id} style={[styles.result, { borderBottomColor: p.hairline }]}>
              <Pressable onPress={() => setOpen(isOpen ? null : poi)} style={styles.resultRow}>
                <View style={[styles.glyph, { backgroundColor: c + '1F' }]}>
                  <CategoryGlyph category={poi.category} kind={poi.kind} size={16} color={c} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.resultName, { color: p.ink }]} numberOfLines={1}>
                    {poi.name}
                  </Text>
                  <Text style={[styles.resultMeta, { color: p.ink2 }]} numberOfLines={1}>
                    {[STARTER_DETAIL.get(poi.id) ?? kindLabel(poi.kind, poi.category, categoryLabel), poi.address].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                <Icon name={isOpen ? 'chevron-up' : 'plus'} size={19} color={p.ink3} />
              </Pressable>
              {isOpen && (
                <Animated.View entering={FadeIn.duration(200)} style={styles.scoreBox}>
                  <ScoreRow value={undefined} onCommit={(v) => v !== null && add(poi, v)} />
                </Animated.View>
              )}
            </View>
          );
        })}
        {q.trim().length >= 3 && !loading && shown.length === 0 && <Text style={[styles.none, { color: p.ink2 }]}>Nothing by that name yet. Try another spelling.</Text>}
      </ScrollView>

      <View style={[styles.pad, styles.footer]}>
        <Text style={[styles.progress, { color: p.ink3 }]}>
          {added.length === 0 ? 'Add as many as you like.' : `${count(added.length, 'place')} on your map`}
        </Text>
        {added.length > 0 ? <Primary label="Next" onPress={onNext} compact /> : <Secondary label="Skip" onPress={onNext} inline />}
      </View>
    </Animated.View>
  );
}

/** You are here: the dot, and a ring breathing out from it. */
function Here() {
  const p = usePalette();
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(withRepeat(withTiming(1, { duration: 2200, easing: Easing.out(Easing.cubic) }), -1));
  }, [t]);
  const ring = useAnimatedStyle(() => ({ transform: [{ scale: 1 + t.value * 2.6 }], opacity: 0.35 * (1 - t.value) }));
  return (
    <View style={styles.here}>
      <Animated.View style={[styles.hereRing, { backgroundColor: p.you }, ring]} />
      <View style={[styles.hereDot, { backgroundColor: p.you, borderColor: '#FFFFFF' }]} />
    </View>
  );
}

/** A few of "your" pins, scattered: what the map will look like. */
function Pins() {
  const p = usePalette();
  const pins: { x: number; y: number; s: number; cat: 'food' | 'bar' | 'coffee' | 'park' | 'music'; score: number }[] = [
    { x: 0.18, y: 0.3, s: 34, cat: 'food', score: 9 },
    { x: 0.62, y: 0.14, s: 30, cat: 'coffee', score: 7 },
    { x: 0.78, y: 0.52, s: 38, cat: 'food', score: 10 },
    { x: 0.42, y: 0.62, s: 28, cat: 'bar', score: 8 },
    { x: 0.08, y: 0.72, s: 24, cat: 'park', score: 6 },
    { x: 0.55, y: 0.86, s: 22, cat: 'music', score: 3 },
  ];
  return (
    <View style={styles.pins} pointerEvents="none">
      {pins.map((pin, i) => {
        const h = heat(pin.score);
        return (
          <Animated.View
            key={i}
            entering={FadeInDown.delay(150 + i * 110).springify().damping(14)}
            style={[
              styles.pin,
              { left: `${pin.x * 100}%`, top: `${pin.y * 100}%`, width: pin.s, height: pin.s, borderRadius: pin.s / 2, backgroundColor: h.fill, borderColor: p.halo },
            ]}
          >
            <CategoryGlyph category={pin.cat} size={pin.s * 0.5} color={h.ink} />
          </Animated.View>
        );
      })}
    </View>
  );
}

function Primary({ label, onPress, compact }: { label: string; onPress: () => void; compact?: boolean }) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [compact ? styles.primaryCompact : styles.primary, { backgroundColor: p.ink, transform: [{ scale: pressed ? 0.98 : 1 }] }]}
    >
      <Text style={[styles.primaryText, { color: p.bg }]}>{label}</Text>
    </Pressable>
  );
}

function Secondary({ label, onPress, inline }: { label: string; onPress: () => void; inline?: boolean }) {
  const p = usePalette();
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" style={inline ? undefined : styles.secondary}>
      <Text style={[styles.secondaryText, { color: p.ink2 }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  pad: { paddingHorizontal: 24 },
  dots: { flexDirection: 'row', gap: 6, paddingHorizontal: 24, marginBottom: 22 },
  dot: { width: 22, height: 3, borderRadius: 2 },
  pins: { height: 260, marginHorizontal: 24, marginBottom: 18 },
  center: { alignItems: 'center', justifyContent: 'center' },
  here: { width: 120, height: 120, alignItems: 'center', justifyContent: 'center' },
  hereRing: { position: 'absolute', width: 28, height: 28, borderRadius: 14 },
  hereDot: { width: 22, height: 22, borderRadius: 11, borderWidth: 3, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 4, shadowOffset: { width: 0, height: 2 } },
  pin: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  hero: { ...fonts.display, fontSize: 52, lineHeight: 54, letterSpacing: -2, marginTop: 8 },
  title: { ...fonts.display, fontSize: 36, lineHeight: 40, letterSpacing: -1.2 },
  body: { fontSize: 17, lineHeight: 24, marginTop: 12 },
  primary: { height: 54, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  primaryCompact: { height: 46, paddingHorizontal: 26, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 17, letterSpacing: -0.2 },
  secondary: { alignItems: 'center', paddingVertical: 14 },
  unsent: { fontSize: 15, textAlign: 'center', marginBottom: 12 },
  secondaryText: { fontSize: 15.5, textDecorationLine: 'underline' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 20, paddingHorizontal: 12, height: 48, borderRadius: radius.md },
  searchInput: { flex: 1, fontSize: 17, height: 46 },
  added: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  addedChip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingLeft: 6, paddingRight: 12, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, maxWidth: '100%' },
  addedName: { fontSize: 14.5, flexShrink: 1 },
  result: { marginHorizontal: 24, borderBottomWidth: StyleSheet.hairlineWidth },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  glyph: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  resultName: { ...fonts.display, fontSize: 19, letterSpacing: -0.4 },
  resultMeta: { fontSize: 13.5, marginTop: 1 },
  scoreBox: { paddingBottom: 14, paddingTop: 8 },
  none: { paddingHorizontal: 24, paddingVertical: 16, fontSize: 15 },
  startersLabel: { paddingHorizontal: 24, paddingTop: 18, paddingBottom: 4, fontSize: 13.5 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 10 },
  progress: { fontSize: 14.5 },
});
