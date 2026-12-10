// A place opened from Home, on Home (Robert, Oct 22, 2026: "a card pops up for that place on the
// home screen and doesn't send you to the maps page"). The same place card as the map's, in a
// sheet you swipe down to close; "See it on the map" is there when you want the map.
import { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Glyph';
import { Text } from '@/components/Text';
import { useStore, type State } from '@/data/store';
import { openOnMap } from '@/features/map/openOnMap';
import { PlaceCardAny } from '@/features/place/variants';
import { radius, usePalette } from '@/theme';

// Home's sheet stays mounted under pages pushed over it (the To try page has its own), so only
// the newest sheet answers.
const listeners: ((id: string) => void)[] = [];
/** Open a place's card over Home or the page you're on (any row calls this). */
export function showPlace(id: string) {
  listeners[listeners.length - 1]?.(id);
}

/** The sheet itself, mounted once on Home. */
export function PlaceSheet() {
  const [placeId, setPlaceId] = useState<string | null>(null);
  useEffect(() => {
    listeners.push(setPlaceId);
    return () => {
      const i = listeners.lastIndexOf(setPlaceId);
      if (i >= 0) listeners.splice(i, 1);
    };
  }, []);
  const onClose = () => setPlaceId(null);
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const meId = useStore((s) => s.meId);
  const people = useStore((s) => s.people);
  const places = useStore((s) => s.places);
  const visits = useStore((s) => s.visits);
  const thoughts = useStore((s) => s.thoughts);
  const sends = useStore((s) => s.sends);
  const lists = useStore((s) => s.lists);
  const s: State = useMemo(() => ({ meId, people, places, visits, thoughts, sends, lists }), [meId, people, places, visits, thoughts, sends, lists]);
  const open = !!placeId && places.has(placeId);

  return (
    // A native sheet: it follows your finger down and closes (allowSwipeDismissal). Its own
    // gesture root, or the score slider on the card can't be dragged inside it.
    <Modal visible={open} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.root}>
        <KeyboardAvoidingView style={[styles.root, { backgroundColor: p.bg }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={[styles.grabber, { backgroundColor: p.hairline }]} />
          <ScrollView contentContainerStyle={{ paddingTop: 10, paddingBottom: insets.bottom + 32 }} keyboardShouldPersistTaps="handled">
            {open && <PlaceCardAny s={s} placeId={placeId} onClose={onClose} />}
            {open && (
              <Pressable
                onPress={() => {
                  const id = placeId;
                  onClose();
                  openOnMap({ place: id, back: 'home' });
                }}
                style={({ pressed }) => [styles.map, { borderColor: p.hairline, opacity: pressed ? 0.6 : 1 }]}
                accessibilityRole="button"
              >
                <Icon name="map-outline" size={17} color={p.ink} />
                <Text style={[styles.mapText, { color: p.ink }]}>See it on the map</Text>
              </Pressable>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, marginTop: 8 },
  map: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, alignSelf: 'center', height: 40, paddingHorizontal: 18, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, marginTop: 8 },
  mapText: { fontSize: 15 },
});
