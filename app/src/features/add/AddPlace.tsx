// Press-and-hold flow. The pin drops under your finger and the map names the
// real places around it ("What's here?"). Tap one, or type your own name,
// then score it (or "Not yet") and say what you thought. ~8 seconds.
import * as Haptics from 'expo-haptics';
import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import { CategoryGlyph, Icon } from '@/components/Glyph';
import { SheetInput } from '@/components/SheetInput';
import { ScoreRow } from '@/components/ScoreRow';
import { api, type State } from '@/data/store';
import { neighborhoodAt } from '@/lib/neighborhoods';
import { formatDistance, type Poi } from '@/lib/poi';
import { kindLabel } from '@/lib/kinds';
import { guessCategory } from '@/lib/search';
import type { Category, LatLng } from '@/lib/types';
import { CATEGORIES, categoryColor, categoryLabel, fonts, radius, usePalette } from '@/theme';

import { PillButton, SectionLabel } from '../sheet/ui';

const PROMPTS = ['What did you think?', 'What to order next time…', 'Who were you with?', 'The vibe in five words…'];

type Props = {
  s: State;
  /** Where the finger pressed. */
  coord: LatLng;
  /** Places around the press; null while still looking. */
  nearby: Poi[] | null;
  /** The directory couldn't be reached; known places may still be listed. */
  lookFailed: boolean;
  onRetryLook: () => void;
  picked: Poi | null;
  onPick: (poi: Poi | null) => void;
  onCancel: () => void;
  onSaved: (placeId: string) => void;
};

export function AddPlace({ s, coord, nearby, lookFailed, onRetryLook, picked, onPick, onCancel, onSaved }: Props) {
  const p = usePalette();
  const [typed, setTyped] = useState('');
  const [chosenCategory, setChosenCategory] = useState<Category | null>(null);
  const [score, setScore] = useState<number | null>(null);
  const [scored, setScored] = useState(false);
  const [thought, setThought] = useState('');
  const [address, setAddress] = useState<string | undefined>();
  const [prompt] = useState(() => PROMPTS[Math.floor(Math.random() * PROMPTS.length)]);
  const at = picked?.coord ?? coord;
  const hood = neighborhoodAt(at);

  // Address for the pin's coordinate (never the device's GPS position).
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let live = true;
    Location.reverseGeocodeAsync(coord)
      .then(([r]) => {
        if (live && r) setAddress([r.streetNumber, r.street].filter(Boolean).join(' ') || r.name || undefined);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [coord]);

  // Picking a place (here or on the map) names it; typing something else un-picks it.
  const name = picked ? picked.name : typed;
  const category = chosenCategory ?? picked?.category ?? guessCategory(name);
  // A name is enough to save; without a score it lands on the want-to-go list.
  const canSave = name.trim().length > 0;
  const wantToGo = !scored || score === null;
  const goers = (id?: string) => (id ? s.visits.filter((v) => v.placeId === id && v.status === 'been' && v.userId !== s.meId).length : 0);
  const mine = (id?: string) => !!id && s.visits.some((v) => v.placeId === id && v.userId === s.meId);

  const save = () => {
    if (!canSave) return;
    const id = api.pinPlace({
      name,
      category,
      kind: picked?.kind,
      coord: at,
      address: picked?.address ?? address,
      score: scored ? score : null,
      thought,
      existingPlaceId: picked?.placeId,
    });
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onSaved(id);
  };

  return (
    <View>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.kicker, { color: p.accent }]}>New place</Text>
          <Text style={[styles.where, { color: p.ink2 }]} numberOfLines={1}>
            {[hood?.name ?? 'New York', picked?.address ?? address].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <Pressable onPress={onCancel} hitSlop={12} style={[styles.close, { backgroundColor: p.fill }]} accessibilityLabel="Cancel">
          <Icon name="close" size={18} color={p.ink2} />
        </Pressable>
      </View>

      {picked ? (
        // Picked: the list collapses to the one place, so score and comments sit right under it.
        <View style={[styles.picked, { backgroundColor: p.accent + '14', borderColor: p.accent }]}>
          <View style={[styles.poiGlyph, { backgroundColor: p.accent }]}>
            <CategoryGlyph category={picked.category} kind={picked.kind} size={15} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.pickedName, { color: p.ink }]} numberOfLines={1}>
              {picked.name}
            </Text>
            <Text style={[styles.poiMeta, { color: p.ink2 }]} numberOfLines={1}>
              {[formatDistance(picked.distanceM), kindLabel(picked.kind, picked.category, categoryLabel), picked.address].filter(Boolean).join(' · ')}
            </Text>
          </View>
          <Pressable onPress={() => onPick(null)} hitSlop={10} accessibilityRole="button">
            <Text style={[styles.change, { color: p.accent }]}>Change</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <SectionLabel>What&apos;s here?</SectionLabel>
          {nearby === null && (
            <View style={styles.looking}>
              <ActivityIndicator color={p.ink3} />
              <Text style={[styles.lookingText, { color: p.ink3 }]}>Looking around…</Text>
            </View>
          )}
          {nearby?.length === 0 && !lookFailed && (
            <Text style={[styles.lookingText, styles.none, { color: p.ink3 }]}>Nothing named right here. Name it yourself.</Text>
          )}
          {nearby !== null && lookFailed && (
            <Pressable onPress={onRetryLook} style={styles.none} accessibilityRole="button">
              <Text style={[styles.lookingText, { color: p.ink3 }]}>
                Couldn&apos;t look around just now. <Text style={{ color: p.accent, fontWeight: '700' }}>Try again</Text>
              </Text>
            </Pressable>
          )}
          {nearby?.map((poi) => {
            const c = categoryColor[poi.category];
            const friends = goers(poi.placeId);
            return (
              <Pressable
                key={poi.id}
                onPress={() => {
                  onPick(poi);
                  setChosenCategory(null);
                }}
                style={({ pressed }) => [styles.poi, { backgroundColor: pressed ? p.fill : 'transparent' }]}
              >
                <View style={[styles.poiGlyph, { backgroundColor: c }]}>
                  <CategoryGlyph category={poi.category} kind={poi.kind} size={15} color="#FFFFFF" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.poiName, { color: p.ink }]} numberOfLines={1}>
                    {poi.name}
                  </Text>
                  <Text style={[styles.poiMeta, { color: p.ink2 }]} numberOfLines={1}>
                    {[
                      formatDistance(poi.distanceM),
                      kindLabel(poi.kind, poi.category, categoryLabel),
                      mine(poi.placeId) ? 'already on your map' : friends > 0 ? `${friends} friend${friends > 1 ? 's' : ''} went` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>
              </Pressable>
            );
          })}

          <SheetInput
            value={typed}
            onChangeText={setTyped}
            placeholder={nearby && nearby.length > 0 ? 'Or name it yourself' : 'Name it'}
            placeholderTextColor={p.ink3}
            style={[styles.name, { color: p.ink }]}
            returnKeyType="done"
            maxLength={80}
          />

          {typed.trim().length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.cats} keyboardShouldPersistTaps="handled">
              {CATEGORIES.map((c) => {
                const on = c === category;
                return (
                  <Pressable
                    key={c}
                    onPress={() => setChosenCategory(c)}
                    style={[styles.cat, { backgroundColor: on ? categoryColor[c] : p.fill }]}
                  >
                    <CategoryGlyph category={c} size={15} color={on ? '#FFFFFF' : categoryColor[c]} />
                    <Text style={[styles.catText, { color: on ? '#FFFFFF' : p.ink }]}>{categoryLabel[c]}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
        </>
      )}

      <View style={styles.block}>
        <ScoreRow
          value={scored ? score : undefined}
          allowNotYet
          onChange={(v) => {
            setScore(v);
            setScored(true);
          }}
        />
      </View>

      <SectionLabel>Comments</SectionLabel>
      <View style={[styles.thoughtBox, { backgroundColor: p.fill, borderColor: p.hairline }]}>
        <SheetInput
          value={thought}
          onChangeText={setThought}
          placeholder={scored && score === null ? 'Why do you want to go?' : prompt}
          placeholderTextColor={p.ink3}
          style={[styles.thought, { color: p.ink }]}
          multiline
          maxLength={500}
        />
      </View>

      <View style={styles.footer}>
        <Text style={[styles.private, { color: p.ink3 }]}>
          <Icon name="lock" size={12} color={p.ink3} />{' '}
          {wantToGo ? 'No score yet: saves to your want-to-go list. ' : ''}Comments are private unless you share them.
        </Text>
        <View style={{ opacity: canSave ? 1 : 0.4 }}>
          <PillButton icon="map-marker-check" label={wantToGo ? 'Save for later' : 'Save'} tone="accent" onPress={save} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 2 },
  kicker: { fontSize: 12, fontWeight: '800', letterSpacing: 0.9, textTransform: 'uppercase' },
  where: { fontSize: 14, marginTop: 2 },
  close: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  looking: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10 },
  lookingText: { fontSize: 14.5 },
  none: { paddingHorizontal: 16, paddingVertical: 6 },
  poi: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 8,
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: radius.md,
  },
  poiGlyph: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  poiName: { fontSize: 16, fontWeight: '700' },
  poiMeta: { fontSize: 13, marginTop: 1 },
  picked: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 12,
    marginTop: 12,
    padding: 10,
    borderRadius: radius.md,
    borderWidth: 1.5,
  },
  pickedName: { fontFamily: fonts.display, fontSize: 20, letterSpacing: -0.4 },
  change: { fontSize: 14.5, fontWeight: '700' },
  name: { fontFamily: fonts.display, fontSize: 26, letterSpacing: -0.8, paddingHorizontal: 16, paddingVertical: 10, marginTop: 4 },
  cats: { paddingHorizontal: 16, gap: 8 },
  cat: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, borderRadius: radius.pill },
  catText: { fontSize: 14, fontWeight: '700' },
  block: { paddingHorizontal: 16, marginTop: 18 },
  thoughtBox: { marginHorizontal: 16, marginTop: 14, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, paddingVertical: 8 },
  thought: { fontSize: 16, minHeight: 44, maxHeight: 120 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, marginTop: 14 },
  private: { fontSize: 12.5, flex: 1, marginRight: 8 },
});
