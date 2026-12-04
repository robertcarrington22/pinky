// Press-and-hold flow. The pin drops under your finger and the map names the
// real places around it ("What's here?"). Tap one, or type your own name, slide to a
// score (or "Not yet"), and leave a line or a photo from the visit. Save stays pinned to
// the bottom of the sheet (AddFooter) so it's always one tap away. ~8 seconds.
import * as Haptics from 'expo-haptics';
import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import { Text } from '@/components/Text';
import { CloseButton } from '@/components/CloseButton';
import { CategoryGlyph, Icon } from '@/components/Glyph';
import { Photo } from '@/components/Photo';
import { ScoreRow } from '@/components/ScoreRow';
import { SheetInput } from '@/components/SheetInput';
import { JustMe } from '@/features/place/JustMe';
import { Links } from '@/features/place/Links';
import { usePlaceDetails } from '@/data/details';
import { Postmark } from '@/components/Signature';
import { api, type State } from '@/data/store';
import { pickPhoto } from '@/features/photo/pickPhoto';
import { kindLabel } from '@/lib/kinds';
import { neighborhoodAt } from '@/lib/neighborhoods';
import { formatDistance, type Poi } from '@/lib/poi';
import { formatScore } from '@/lib/score';
import { guessCategory } from '@/lib/search';
import type { Category, LatLng } from '@/lib/types';
import { CATEGORIES, categoryColor, categoryLabel, fonts, radius, usePalette } from '@/theme';

import { SectionLabel } from '../sheet/ui';

const PROMPTS = ['What did you think?', 'What to order next time…', 'Who were you with?', 'The vibe in five words…'];

/** What the pinned Save bar shows. */
export type AddBar = { label: string; hint: string; enabled: boolean; save: () => void };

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
  /** The Save bar's state, rendered by the sheet as its footer. */
  onBar: (bar: AddBar | null) => void;
  /** Typing a name or a note: the sheet rises so the Save bar never covers the field. */
  onWrite: () => void;
  onSaved: (placeId: string) => void;
};

/** A soft, category-tinted glyph (the same one lists use). */
function Glyph({ category, kind }: { category: Category; kind?: Poi['kind'] }) {
  const c = categoryColor[category];
  return (
    <View style={[styles.glyph, { backgroundColor: c + '1F' }]}>
      <CategoryGlyph category={category} kind={kind} size={16} color={c} />
    </View>
  );
}

/** The picked place's website, phone and Instagram, so you can check it before you save it. */
function PickedLinks({ poi }: { poi: Poi }) {
  const asks = [{ key: poi.id, name: poi.name, coord: poi.coord, category: poi.category, poiId: poi.id.startsWith('fsq:') ? poi.id : undefined }];
  const details = usePlaceDetails(asks).get(poi.id);
  return <Links place={poi} details={details} />;
}

export function AddPlace({ s, coord, nearby, lookFailed, onRetryLook, picked, onPick, onCancel, onBar, onWrite, onSaved }: Props) {
  const p = usePalette();
  const [typed, setTyped] = useState('');
  const [chosenCategory, setChosenCategory] = useState<Category | null>(null);
  const [score, setScore] = useState<number | null>(null);
  const [scored, setScored] = useState(false);
  const [thought, setThought] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [onlyMe, setOnlyMe] = useState(false);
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

  // `asList`: the one-tap "Add to your list" (haven't been yet), whatever the slider says.
  const save = (asList = false) => {
    if (!canSave) return;
    const id = api.pinPlace({
      name,
      category,
      kind: picked?.kind,
      coord: at,
      address: picked?.address ?? address,
      score: !asList && scored ? score : null,
      thought,
      photo: photo ?? undefined,
      existingPlaceId: picked?.placeId,
      poiId: picked?.id,
      onlyMe,
    });
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onSaved(id);
  };

  // The pinned bar always calls the latest save.
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  const label = wantToGo ? 'Add to your list' : `Save · ${formatScore(score!)}`;
  const hint = onlyMe
    ? 'Just you: friends won’t see this place.'
    : wantToGo
      ? 'No score yet, so it goes on your list.'
      : 'Your notes and photos stay private unless you share them.';
  useEffect(() => {
    onBar({ label, hint, enabled: canSave, save: () => saveRef.current() });
  }, [label, hint, canSave, onBar]);
  useEffect(() => () => onBar(null), [onBar]);

  const addPhoto = async () => {
    const uri = await pickPhoto().catch(() => null);
    if (uri) setPhoto(uri);
  };

  return (
    <View>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Postmark>New place</Postmark>
          <Text style={[styles.where, { color: p.ink2 }]} numberOfLines={1}>
            {[hood?.name ?? 'New York', picked?.address ?? address].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <CloseButton onPress={onCancel} label="Cancel" />
      </View>

      {picked ? (
        // Picked: the list collapses to the one place, so the score sits right under it.
        <View style={[styles.picked, { backgroundColor: p.fill }]}>
          <Glyph category={picked.category} kind={picked.kind} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.pickedName, { color: p.ink }]} numberOfLines={2}>
              {picked.name}
            </Text>
            <Text style={[styles.poiMeta, { color: p.ink2 }]} numberOfLines={1}>
              {[kindLabel(picked.kind, picked.category, categoryLabel), formatDistance(picked.distanceM), picked.address].filter(Boolean).join(' · ')}
            </Text>
            <PickedLinks poi={picked} />
          </View>
          <Pressable onPress={() => onPick(null)} hitSlop={10} accessibilityRole="button">
            <Text style={[styles.change, { color: p.ink2 }]}>Change</Text>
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
                Couldn&apos;t look around just now. <Text style={{ color: p.ink, fontWeight: '600' }}>Try again</Text>
              </Text>
            </Pressable>
          )}
          {nearby?.map((poi) => {
            const friends = goers(poi.placeId);
            const yours = mine(poi.placeId);
            return (
              <Pressable
                key={poi.id}
                onPress={() => {
                  onPick(poi);
                  setChosenCategory(null);
                }}
                style={({ pressed }) => [styles.poi, { backgroundColor: pressed ? p.fill : 'transparent' }]}
              >
                <Glyph category={poi.category} kind={poi.kind} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.poiName, { color: p.ink }]} numberOfLines={1}>
                    {poi.name}
                  </Text>
                  <Text style={[styles.poiMeta, { color: p.ink2 }]} numberOfLines={1}>
                    {[
                      kindLabel(poi.kind, poi.category, categoryLabel),
                      formatDistance(poi.distanceM),
                      yours ? 'on your map' : friends > 0 ? `${friends} friend${friends > 1 ? 's' : ''} went` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>
                <Icon name="plus" size={18} color={p.ink3} />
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
            onFocus={onWrite}
          />

          {typed.trim().length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.cats} keyboardShouldPersistTaps="handled">
              {CATEGORIES.map((c) => {
                const on = c === category;
                return (
                  <Pressable
                    key={c}
                    onPress={() => setChosenCategory(c)}
                    style={[styles.cat, on ? { backgroundColor: p.ink } : { backgroundColor: p.fill }]}
                  >
                    <CategoryGlyph category={c} size={15} color={on ? p.bg : categoryColor[c]} />
                    <Text style={[styles.catText, { color: on ? p.bg : p.ink }]}>{categoryLabel[c]}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
        </>
      )}

      {/* Haven't been yet? One tap puts it on your list, with a grey "not yet" pin (Robert, Oct 19, 2026). */}
      {canSave && !(scored && score !== null) && (
        <Pressable
          onPress={() => save(true)}
          style={({ pressed }) => [styles.toList, { borderColor: p.hairline, opacity: pressed ? 0.6 : 1 }]}
          accessibilityRole="button"
          accessibilityLabel={`Add ${name.trim() || 'this place'} to your list`}
        >
          <Icon name="bookmark-plus-outline" size={20} color={p.ink} />
          <Text style={[styles.toListText, { color: p.ink }]}>Add to your list</Text>
          <Text style={[styles.toListSub, { color: p.ink3 }]}>Haven’t been yet</Text>
        </Pressable>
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

      <SectionLabel>Your visit</SectionLabel>
      {/* The photo has its own spot beside your words: the meal, the room, the view. */}
      <View style={[styles.visit, { backgroundColor: p.fill }]}>
        {photo ? (
          <Photo uri={photo} size={76} onRemove={() => setPhoto(null)} />
        ) : (
          <Pressable
            onPress={addPhoto}
            style={({ pressed }) => [styles.photoSpot, { borderColor: p.ink3, backgroundColor: p.bg, opacity: pressed ? 0.6 : 1 }]}
            accessibilityRole="button"
            accessibilityLabel="Add a photo"
          >
            <Icon name="camera-plus-outline" size={22} color={p.ink} />
            <Text style={[styles.photoSpotText, { color: p.ink2 }]}>Photo</Text>
          </Pressable>
        )}
        <SheetInput
          value={thought}
          onChangeText={setThought}
          placeholder={scored && score === null ? 'Why do you want to go?' : prompt}
          placeholderTextColor={p.ink3}
          style={[styles.thought, { color: p.ink }]}
          multiline
          maxLength={500}
          onFocus={onWrite}
        />
      </View>
      <JustMe value={onlyMe} onChange={setOnlyMe} />
    </View>
  );
}

/** The Save bar, pinned to the bottom of the sheet while adding. */
export function AddFooter({ bar }: { bar: AddBar }) {
  const p = usePalette();
  return (
    <View style={[styles.bar, { backgroundColor: p.glassStrong, borderTopColor: p.hairline }]}>
      <Text style={[styles.hint, { color: p.ink3 }]} numberOfLines={2}>
        {bar.hint}
      </Text>
      <Pressable
        onPress={bar.save}
        disabled={!bar.enabled}
        accessibilityRole="button"
        accessibilityState={{ disabled: !bar.enabled }}
        style={({ pressed }) => [styles.save, { backgroundColor: p.ink, opacity: bar.enabled ? 1 : 0.3, transform: [{ scale: pressed ? 0.97 : 1 }] }]}
      >
        <Text style={[styles.saveText, { color: p.bg }]}>{bar.label}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 2 },
  where: { fontSize: 14.5, marginTop: 3 },
  looking: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10 },
  lookingText: { fontSize: 14.5 },
  none: { paddingHorizontal: 16, paddingVertical: 6 },
  glyph: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  poi: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 6, paddingHorizontal: 10, paddingVertical: 8, borderRadius: radius.md },
  poiName: { fontSize: 16, fontWeight: '600', letterSpacing: -0.2 },
  poiMeta: { fontSize: 13.5, marginTop: 1 },
  picked: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 12, marginTop: 12, padding: 12, borderRadius: radius.md },
  pickedName: { ...fonts.displayBold, fontSize: 20, lineHeight: 24, letterSpacing: -0.4 },
  change: { fontSize: 14.5, fontWeight: '600' },
  name: { ...fonts.display, fontSize: 26, letterSpacing: -0.8, paddingHorizontal: 16, paddingVertical: 10, marginTop: 4 },
  cats: { paddingHorizontal: 16, gap: 8 },
  cat: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, borderRadius: radius.pill },
  catText: { fontSize: 14, fontWeight: '600' },
  block: { paddingHorizontal: 16, marginTop: 20 },
  visit: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginHorizontal: 16, borderRadius: radius.md, padding: 12 },
  thought: { flex: 1, fontSize: 16, minHeight: 95, maxHeight: 140, textAlignVertical: 'top' },
  photoSpot: { width: 76, height: 95, borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', gap: 4 },
  photoSpotText: { fontSize: 13 },
  toList: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginTop: 12, paddingHorizontal: 14, height: 48, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  toListText: { fontSize: 15.5, fontWeight: '600', flex: 1 },
  toListSub: { fontSize: 13 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, borderTopWidth: StyleSheet.hairlineWidth },
  hint: { flex: 1, fontSize: 12.5, lineHeight: 16 },
  // Save is the one big thing on the sheet (Robert, Oct 12, 2026: "stand out… make it bigger").
  save: {
    height: 56,
    minWidth: 164,
    paddingHorizontal: 30,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  saveText: { fontSize: 18, fontWeight: '600', letterSpacing: -0.2 },
});
