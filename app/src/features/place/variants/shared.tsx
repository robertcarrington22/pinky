// Dev only, with the variants: what every alternative place card needs and none of them should
// lay out differently. `useCard` is PlaceCard's logic lifted out as is (who went, what was sent,
// rescore with Undo, the check-off moment); the blocks below it are the parts whose insides stay
// the same in every card (the slider, the compose box, her visits). Each variant decides WHERE
// these go and what the head looks like; that's the part being compared.
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Linking, Platform, Pressable, Share, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Glyph';
import { Photo } from '@/components/Photo';
import { ScoreRow } from '@/components/ScoreRow';
import { SheetInput } from '@/components/SheetInput';
import { Postmark, Quote } from '@/components/Signature';
import { Text } from '@/components/Text';
import { usePlaceDetails, type PlaceDetails } from '@/data/details';
import { api, type State } from '@/data/store';
import { pickPhoto } from '@/features/photo/pickPhoto';
import { removeWithUndo } from '@/features/undo/UndoBar';
import { CITY } from '@/lib/city';
import { shortDate } from '@/lib/dates';
import { hoursAt, hoursLine, parseHours, whenIn } from '@/lib/hours';
import { friendsAt } from '@/lib/home';
import { kindLabel } from '@/lib/kinds';
import { neighborhoodAt, neighborhoodById } from '@/lib/neighborhoods';
import type { Poi } from '@/lib/poi';
import { formatScore, scoreWord } from '@/lib/score';
import { names, sentTo } from '@/lib/sends';
import { goWithText, referText, thanksText } from '@/lib/share';
import type { Person, Place } from '@/lib/types';
import { categoryLabel, radius, usePalette } from '@/theme';

export const success = () => {
  if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
};

/**
 * Everything a card knows about one place, and what it can do to it. Null if the place is gone.
 * `poi`: a place from search that isn't on anyone's map here yet. The card shows it the same way
 * (Robert, Dec 8, 2026: the same card for every place), and the caller pins it before changing it.
 */
export function useCard(s: State, placeId: string, poi?: Poi) {
  // The score under your finger while you slide; saved when you let go.
  const [preview, setPreview] = useState<number | null>(null);
  // A score is never locked in: after you change it, "Was 9 · Undo" until you leave.
  const [was, setWas] = useState<number | null>(null);
  // Just checked off from your list: the score, and how many are left to try.
  const [checkedOff, setCheckedOff] = useState<{ score: number; left: number } | null>(null);
  const [sending, setSending] = useState(false);
  const stored = s.places.get(placeId);
  const place: Place | undefined =
    stored ??
    (poi
      ? { id: poi.id, name: poi.name, category: poi.category, kind: poi.kind, coord: poi.coord, address: poi.address, neighborhoodId: neighborhoodAt(poi.coord)?.id ?? 'unknown' }
      : undefined);
  // A directory place asks for its own row, so its card doesn't hang on the name-and-spot match.
  const poiId = !stored && poi?.id.startsWith('fsq:') ? poi.id : undefined;
  const details = usePlaceDetails(place ? [{ key: place.id, name: place.name, coord: place.coord, category: place.category, poiId }] : []).get(placeId);
  if (!place) return null;

  const mine = s.visits.find((v) => v.userId === s.meId && v.placeId === placeId);
  const thoughts = s.thoughts.filter((t) => t.placeId === placeId && t.userId === s.meId).sort((a, b) => b.visitedOn.localeCompare(a.visitedOn));
  const others = s.visits.filter((v) => v.placeId === placeId && v.userId !== s.meId && v.status === 'been');
  const hood = neighborhoodById(place.neighborhoodId);
  const saved = mine?.status === 'been' ? mine.score : null;
  const ranked = [...others].sort((x, y) => (y.score ?? -1) - (x.score ?? -1));
  const person = (id: string) => s.people.find((x) => x.id === id);
  // "Priya 9 · Mo 8.5 · +2": friends who went, best first.
  const friendScores = [
    ...ranked.slice(0, 3).map((v) => `${person(v.userId)?.name ?? ''} ${v.score !== null ? formatScore(v.score) : '?'}`),
    ...(ranked.length > 3 ? [`+${ranked.length - 3}`] : []),
  ].join(' · ');
  const faces = ranked
    .slice(0, 3)
    .map((v) => person(v.userId))
    .filter((x): x is Person => !!x);
  const alsoListed = s.visits
    .filter((v) => v.placeId === placeId && v.userId !== s.meId && v.status === 'want')
    .map((v) => person(v.userId))
    .filter((x): x is Person => !!x);
  // The friend whose 8+ is why it was worth trying.
  const lover = ranked[0] && (ranked[0].score ?? 0) >= 8 ? person(ranked[0].userId) : undefined;
  const sentBy = (s.sends ?? []).find((x) => !x.fromMe && x.placeId === placeId && x.status !== 'declined');
  const sentOut = sentTo(s.sends ?? [], placeId);
  const score = preview ?? saved;
  const status: 'been' | 'want' | 'none' = mine?.status ?? 'none';

  return {
    s,
    placeId,
    place,
    /** Not on your map or a friend's: a search result, shown before it's pinned. */
    preview: !stored,
    details,
    mine,
    status,
    thoughts,
    others,
    hood,
    saved,
    score,
    friendScores,
    faces,
    alsoListed,
    lover,
    sentBy,
    sentOut,
    was,
    checkedOff,
    sending,
    takes: () => friendsAt(placeId, s.meId, s.visits, s.thoughts, s.people),
    /** "Ramen · East Village": what it is and where, in the sans. */
    kindLine: `${details?.detail ?? kindLabel(place.kind, place.category, categoryLabel)}${hood ? ` · ${hood.name}` : ''}`,
    /** The score as text ("8.7", "?" when she's been but hasn't said, "–" when it isn't hers). */
    scoreText: score !== null ? formatScore(score) : status === 'been' ? '?' : '–',
    scoreWord: score !== null ? scoreWord(score) : status === 'want' ? 'on your list' : status === 'been' ? 'how was it?' : 'not yours yet',
    /** "3 visits · since Oct 3", "Saved Oct 3", "2 friends went", "New to you". */
    record:
      mine?.status === 'been'
        ? `${mine.visitCount > 1 ? `${mine.visitCount} visits` : '1 visit'}${mine.firstVisitedOn ? ` · since ${shortDate(mine.firstVisitedOn)}` : ''}`
        : mine?.status === 'want' && mine.listedOn
          ? `Saved ${shortDate(mine.listedOn)}`
          : others.length
            ? `${others.length} friend${others.length > 1 ? 's' : ''} went`
            : 'New to you',
    toggleSend: () => setSending((v) => !v),
    directions: () => {
      const { latitude, longitude } = place.coord;
      const q = encodeURIComponent(place.name);
      Linking.openURL(Platform.OS === 'ios' ? `http://maps.apple.com/?ll=${latitude},${longitude}&q=${q}` : `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`).catch(() => undefined);
    },
    share: () =>
      Share.share({
        message: referText({ name: place.name, hood: hood?.name, score, address: place.address, handle: person(s.meId)?.handle }),
      }).catch(() => undefined),
    beenAgain: () => {
      api.beenAgain(placeId);
      success();
    },
    toggleList: () => (mine?.status === 'want' ? removeWithUndo(placeId, place.name) : api.wantToGo(placeId)),
    slide: (v: number | null) => {
      if (v !== null) setPreview(v);
    },
    commit: (v: number | null) => {
      setPreview(null);
      if (v === null) return api.wantToGo(placeId);
      if (saved !== null && v !== saved) setWas((w) => w ?? saved);
      if (mine?.status === 'want') {
        const left = s.visits.filter((x) => x.userId === s.meId && x.status === 'want' && x.placeId !== placeId).length;
        setCheckedOff({ score: v, left });
      }
      api.rescore(placeId, v);
    },
    undo: () => {
      if (was === null) return;
      api.rescore(placeId, was);
      setWas(null);
    },
  };
}
export type Card = NonNullable<ReturnType<typeof useCard>>;

/** Hours and facts as plain values, so each card can set them where it wants. */
export function facts(details: PlaceDetails | undefined) {
  if (!details) return null;
  const week = parseHours(details.hours);
  const now = whenIn(new Date(), CITY.timeZone); // hours are the city's local time, wherever your phone is
  const tags = [
    details.outdoor === 'yes' ? 'Outdoor seating' : null,
    details.takeaway === 'only' ? 'Takeaway only' : details.takeaway === 'yes' ? 'Takeaway' : null,
    details.vegan === 'only' ? 'All vegan' : details.vegetarian === 'only' ? 'All vegetarian' : details.vegan === 'yes' ? 'Vegan options' : details.vegetarian === 'yes' ? 'Vegetarian options' : null,
  ].filter((x): x is string => !!x);
  const links: { label: string; url: string }[] = [];
  if (details.website) links.push({ label: 'Website', url: /^https?:\/\//i.test(details.website) ? details.website : `https://${details.website}` });
  if (details.tel) links.push({ label: 'Call', url: `tel:${details.tel.replace(/[^\d+]/g, '')}` });
  if (details.instagram) links.push({ label: 'Instagram', url: `https://instagram.com/${details.instagram}` });
  return {
    hours: week ? hoursLine(week, now) : null,
    open: week ? hoursAt(week, now).open : false,
    tags,
    links,
    credit: details.fromOsm && (!!week || tags.length > 0) ? 'Hours and facts © OpenStreetMap contributors' : null,
  };
}

/** Website · Call · Instagram, underlined, quiet. */
export function Links({ links }: { links: { label: string; url: string }[] }) {
  const p = usePalette();
  if (!links.length) return null;
  return (
    <View style={styles.links}>
      {links.map((l) => (
        <Pressable key={l.label} onPress={() => Linking.openURL(l.url).catch(() => undefined)} hitSlop={8} accessibilityRole="link">
          <Text style={[styles.link, { color: p.ink2 }]}>{l.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** Up to three overlapping faces. `on` is the surface they sit on (the ring between them). */
export function Faces({ people, on }: { people: Person[]; on?: string }) {
  const p = usePalette();
  return (
    <View style={styles.faces}>
      {people.slice(0, 3).map((f, i) => (
        <View key={f.id} style={[styles.face, { marginLeft: i ? -7 : 0, borderColor: on ?? p.bg }]}>
          <Avatar person={f} size={22} glow={false} />
        </View>
      ))}
    </View>
  );
}

/** The slider, "Was 9 · Undo" after a change, and the check-off moment for a list place. */
export function Rescore({ c }: { c: Card }) {
  const p = usePalette();
  const { mine, was, saved, checkedOff, lover, place } = c;
  return (
    <View>
      <ScoreRow
        compact
        value={mine?.status === 'been' ? (mine.score ?? undefined) : mine?.status === 'want' ? null : undefined}
        allowNotYet={mine?.status !== 'been'}
        onChange={c.slide}
        onCommit={c.commit}
      />
      {was !== null && saved !== null && was !== saved && (
        <View style={styles.was}>
          <Text style={[styles.wasText, { color: p.ink3 }]}>Was {formatScore(was)}</Text>
          <Pressable onPress={c.undo} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Undo, back to ${formatScore(was)}`}>
            <Text style={[styles.wasText, { color: p.ink, textDecorationLine: 'underline' }]}>Undo</Text>
          </Pressable>
        </View>
      )}
      {checkedOff && (
        <Animated.View entering={FadeInDown.duration(260)} style={[styles.panel, { backgroundColor: p.fill, marginTop: 10 }]}>
          <Text style={[styles.panelText, { color: p.ink }]}>Checked off. {checkedOff.left === 0 ? 'Your list is clear.' : `${checkedOff.left} left on your list.`}</Text>
          {lover && (
            <View style={styles.row}>
              <Avatar person={lover} size={22} glow={false} />
              <Text style={[styles.rowText, { color: p.ink2 }]}>{lover.name} loved it first</Text>
              <Pressable
                onPress={() => Share.share({ message: thanksText({ name: place.name, score: checkedOff.score }) }).catch(() => undefined)}
                hitSlop={8}
                accessibilityRole="button"
                style={[styles.ghost, { borderColor: p.hairline }]}
              >
                <Text style={[styles.ghostText, { color: p.ink }]}>Tell {lover.name}</Text>
              </Pressable>
            </View>
          )}
        </Animated.View>
      )}
    </View>
  );
}

/** "You were here Oct 3. How was it?": she's been (auto check-in) but hasn't scored it. */
export function Arrived({ c }: { c: Card }) {
  const p = usePalette();
  if (c.mine?.status !== 'been' || c.mine.score !== null) return null;
  return (
    <View style={[styles.panel, styles.row, { backgroundColor: p.fill, marginHorizontal: 16, marginTop: 12 }]}>
      <Icon name="map-marker-check" size={20} color={p.ink} />
      <Text style={[styles.panelText, { color: p.ink, flex: 1 }]}>
        You were here{c.mine.firstVisitedOn ? ` ${shortDate(c.mine.firstVisitedOn)}` : ''}. How was it?
      </Text>
    </View>
  );
}

/** Who to go with: friends who have it on their list too. */
export function GoWith({ c }: { c: Card }) {
  const p = usePalette();
  const { alsoListed, place } = c;
  if (c.status !== 'want' || alsoListed.length === 0) return null;
  return (
    <View style={[styles.panel, { backgroundColor: p.fill, marginHorizontal: 16, marginTop: 12, gap: 10 }]}>
      <View style={styles.row}>
        <Faces people={alsoListed} on={p.fill} />
        <Text style={[styles.rowText, { color: p.ink2 }]}>
          {alsoListed.length === 1
            ? `On ${alsoListed[0].name}’s list too`
            : alsoListed.length === 2
              ? `On ${alsoListed[0].name}’s and ${alsoListed[1].name}’s lists too`
              : `On ${alsoListed[0].name}’s and ${alsoListed.length - 1} more friends’ lists`}
        </Text>
      </View>
      <View style={styles.goButtons}>
        {alsoListed.slice(0, 2).map((f, i) => (
          <Pressable
            key={f.id}
            onPress={() => Share.share({ message: goWithText({ name: place.name }) }).catch(() => undefined)}
            accessibilityRole="button"
            accessibilityLabel={`Ask ${f.name} to go to ${place.name}`}
            style={({ pressed }) => [i === 0 ? [styles.goBtn, { backgroundColor: p.ink }] : [styles.ghost, { borderColor: p.hairline, height: 36 }], { opacity: pressed ? 0.7 : 1 }]}
          >
            <Text style={[i === 0 ? styles.goBtnText : styles.ghostText, { color: i === 0 ? p.bg : p.ink }]}>{i === 0 ? `Go with ${f.name}` : f.name}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** "You sent it to Mo · Mo gave it 8.5". */
export function SentOut({ c }: { c: Card }) {
  const p = usePalette();
  const { sentOut } = c;
  if (!sentOut.length) return null;
  const went = sentOut.filter((x) => x.score !== null);
  return (
    <Text style={[styles.sentOut, { color: p.ink3 }]}>
      You sent it to {names(sentOut.map((x) => x.other.name))}
      {went.length ? ` · ${went.map((x) => `${x.other.name} gave it ${formatScore(x.score!)}`).join(', ')}` : ''}
    </Text>
  );
}

/** Add a thought (and a photo) for this visit. */
export function Compose({ c, inset = 16 }: { c: Card; inset?: number }) {
  const p = usePalette();
  const [draft, setDraft] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  return (
    <View style={[styles.compose, { backgroundColor: p.fill, marginHorizontal: inset }]}>
      {photo ? (
        <Photo uri={photo} size={44} onRemove={() => setPhoto(null)} style={styles.composePhoto} />
      ) : (
        <Pressable
          onPress={async () => {
            const uri = await pickPhoto().catch(() => null);
            if (uri) setPhoto(uri);
          }}
          hitSlop={8}
          style={styles.round}
          accessibilityLabel="Add a photo"
        >
          <Icon name="camera-outline" size={21} color={p.ink2} />
        </Pressable>
      )}
      <SheetInput
        value={draft}
        onChangeText={setDraft}
        placeholder={photo ? 'Say something about it…' : c.status === 'want' ? 'Who told you, what to order…' : c.thoughts.length ? 'Another visit, another thought…' : 'What did you think?'}
        placeholderTextColor={p.ink3}
        style={[styles.input, { color: p.ink }]}
        multiline
        maxLength={500}
      />
      {(draft.trim().length > 0 || photo) && (
        <Pressable
          onPress={() => {
            api.addThought(c.placeId, draft, photo ?? undefined);
            setDraft('');
            setPhoto(null);
            success();
          }}
          style={[styles.round, { backgroundColor: p.accent, borderRadius: 17 }]}
          accessibilityLabel="Save"
        >
          <Icon name="arrow-up" size={18} color={p.accentInk} />
        </Pressable>
      )}
    </View>
  );
}

/** Shared with friends or private: the small toggle beside a thought's date. */
export function ShareToggle({ c, id, shared }: { c: Card; id: string; shared: boolean }) {
  const p = usePalette();
  if (c.mine?.onlyMe) {
    return (
      <View accessible accessibilityLabel="Just me: friends can't see this">
        <Icon name="lock" size={14} color={p.ink3} />
      </View>
    );
  }
  return (
    <Pressable onPress={() => api.toggleThoughtShared(id)} hitSlop={10} accessibilityLabel={shared ? 'Shared with friends. Tap to make private.' : 'Private. Tap to share with friends.'}>
      <Icon name={shared ? 'account-multiple' : 'lock'} size={14} color={shared ? p.ink : p.ink3} />
    </Pressable>
  );
}

/** Her visits, newest first: a photo beside her words, dated. `omit` leaves out one a card already showed. */
export function Timeline({ c, omit }: { c: Card; omit?: string }) {
  const p = usePalette();
  return (
    <View style={styles.timeline}>
      {c.thoughts.filter((t) => t.id !== omit).map((t, i) => (
        <Animated.View key={t.id} entering={FadeInDown.delay(50 * i).duration(260)} style={[styles.thought, { borderBottomColor: p.hairline }]}>
          {t.photo && <Photo uri={t.photo} size={84} />}
          <View style={{ flex: 1 }}>
            <View style={styles.thoughtHead}>
              <Postmark>{shortDate(t.visitedOn)}</Postmark>
              <ShareToggle c={c} id={t.id} shared={t.shared} />
            </View>
            {t.body ? <Quote style={styles.body}>{t.body}</Quote> : null}
          </View>
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  links: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 6 },
  link: { fontSize: 13.5, textDecorationLine: 'underline' },
  faces: { flexDirection: 'row' },
  face: { borderWidth: 1.5, borderRadius: 13 },
  was: { flexDirection: 'row', gap: 10, justifyContent: 'center', marginTop: 2 },
  wasText: { fontSize: 13.5 },
  panel: { padding: 12, borderRadius: radius.md, gap: 8 },
  panelText: { fontSize: 15, lineHeight: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowText: { flex: 1, fontSize: 14, lineHeight: 19 },
  ghost: { height: 30, paddingHorizontal: 12, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  ghostText: { fontSize: 13.5 },
  goButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  goBtn: { height: 36, paddingHorizontal: 16, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  goBtnText: { fontSize: 14.5 },
  sentOut: { fontSize: 13.5, lineHeight: 18, paddingHorizontal: 18, marginTop: 12 },
  compose: { borderRadius: radius.md, flexDirection: 'row', alignItems: 'flex-end', paddingLeft: 8, paddingRight: 6, gap: 6, paddingVertical: 6, minHeight: 46 },
  input: { flex: 1, fontSize: 16, paddingVertical: 6, maxHeight: 120 },
  round: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  composePhoto: { marginVertical: 2, marginLeft: 2 },
  timeline: { paddingHorizontal: 18, marginTop: 8 },
  thought: { flexDirection: 'row', gap: 14, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  thoughtHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  body: { marginTop: 6, fontSize: 18, lineHeight: 25 },
});
