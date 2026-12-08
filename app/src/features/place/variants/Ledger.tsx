// LEDGER: the place card Robert picked (Dec 3, 2026), laid out to the card spec he reviewed the
// same day (docs/DESIGN.md §21; mockups in the "Pinky place cards with new data" canvas).
//
// The rule: a section shows only if its data exists and passed its check. No placeholders, no
// "unknown", no empty boxes; when data is missing the card closes up. Top to bottom:
//  1. Cover: the scraper's pick (site photo, logo art, Commons photo, or the logo badge whole on
//     its own color), with a small credit pill. None: the card starts at the grabber.
//  2. Kind line, small, ink2: confirms which place you tapped before you read the name.
//  3. The name in the serif, with the Michelin sticker on the same line when there is one.
//  4. Instagram pill under the name, only with a real handle.
//  5. Your score: big serif number, its word, "3 visits · since Sep 14".
//  6. Actions in equal tiles: Add to list, Send, Website (or Directions with no trusted site),
//     Call only with the venue's phone. Three tiles when there's no phone, never a filler.
//  7. Rows, each only if present: hours with its weekly pattern, address (taps to directions),
//     Book on <provider>, Order pickup, See the menu, friends' scores.
//  8. Your score slider, then your visits (only after a first visit).
//  9. Food and drink: 3 to 5 of their photos, no captions, "5 photos from viacarota.com".
// 10. About: a line in the venue's own words, "Read more on <host>".
// 11. Good to know: plain sentences on hairline rows, never keyword chips; the phone row last.
// 12. Small print, tiny and gray: the health inspection and the sources shown, by name.
//
// The same card for every place, everywhere (Robert, Dec 8, 2026), a search result that isn't on
// your map included (`poi`): Add to list, or a slide to score, pins it and opens it as yours;
// Send shares it, since a friend can only get a place that's on a map.
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Image, Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { Avatar } from '@/components/Avatar';
import { CloseButton } from '@/components/CloseButton';
import { Icon, type IconName } from '@/components/Glyph';
import { ScoreRow } from '@/components/ScoreRow';
import { Text } from '@/components/Text';
import type { PlaceDetails } from '@/data/details';
import { api } from '@/data/store';
import { usePlaceSummary } from '@/data/summaries';
import { FriendsWent } from '@/features/place/FriendsWent';
import { JustMe } from '@/features/place/JustMe';
import { CITY } from '@/lib/city';
import { heatText } from '@/lib/heat';
import { whenIn } from '@/lib/hours';
import { cardModel, type ActionKey, type PlaceSummary } from '@/lib/placeCard';
import type { Poi } from '@/lib/poi';
import { fonts, onPhoto, radius, sticker, usePalette } from '@/theme';

import { SectionLabel } from '../../sheet/ui';
import { ListPicker } from '../../lists/ListPicker';
import { PhotoStrip } from '../PhotoStrip';
import { SendPlace } from '../SendPlace';
import type { CardProps } from './index';
import { Arrived, Compose, Faces, GoWith, Rescore, SentOut, Timeline, facts, useCard } from './shared';

const open = (url: string) => Linking.openURL(url).catch(() => undefined);

/** Until a place has a summary, what the directory already knows (no cover, no rows). */
function fromDetails(d: PlaceDetails | undefined): PlaceSummary | undefined {
  if (!d || (!d.website && !d.tel && !d.instagram)) return undefined;
  return { website: d.website && (/^https?:\/\//i.test(d.website) ? d.website : `https://${d.website}`), phone: d.tel, instagram: d.instagram };
}

/** One tile of the action row: icon over word. `active` fills it in ink. */
function Tile({ icon, label, onPress, active }: { icon: IconName; label: string; onPress: () => void; active?: boolean }) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.tile, { backgroundColor: active ? p.ink : p.fill, opacity: pressed ? 0.6 : 1 }]}
    >
      <Icon name={icon} size={20} color={active ? p.bg : p.ink} />
      <Text style={[styles.tileLabel, { color: active ? p.bg : p.ink }]} numberOfLines={1} adjustsFontSizeToFit>
        {label}
      </Text>
    </Pressable>
  );
}

/** A row with an icon, words, an optional gray word and a chevron when it goes somewhere. */
function Row({ icon, text, sub, under, onPress, dim, label }: { icon?: IconName; text: string; sub?: string | null; under?: string | null; onPress?: () => void; dim?: boolean; label?: string }) {
  const p = usePalette();
  const body = (
    <>
      {icon && <Icon name={icon} size={18} color={dim ? p.ink3 : p.ink2} />}
      <View style={styles.rowBody}>
        <Text style={[styles.rowText, { color: dim ? p.ink2 : p.ink }]}>{text}</Text>
        {under ? <Text style={[styles.sub, { color: p.ink2 }]}>{under}</Text> : null}
      </View>
      {sub ? <Text style={[styles.sub, { color: p.ink2 }]}>{sub}</Text> : null}
      {onPress && <Icon name="chevron-right" size={18} color={p.ink3} />}
    </>
  );
  if (!onPress) return <View style={[styles.row, { borderBottomColor: p.hairline }]}>{body}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={label ?? text}
      style={({ pressed }) => [styles.row, { borderBottomColor: p.hairline, opacity: pressed ? 0.6 : 1 }]}
    >
      {body}
    </Pressable>
  );
}

type Props = CardProps & {
  /** A search result not on your map yet (its id is the placeId). */
  poi?: Poi;
  /** It was pinned from this card: open it as yours. */
  onPinned?: (placeId: string) => void;
};

export function LedgerCard({ s, placeId, onClose, poi, onPinned }: Props) {
  const p = usePalette();
  const [listing, setListing] = useState(false);
  const c = useCard(s, placeId, poi);
  // The scraper's card for the directory place this matched (data/summaries), once it arrives.
  const summary = usePlaceSummary(c?.details?.poiId ?? (c?.preview && placeId.startsWith('fsq:') ? placeId : undefined));
  if (!c) return null;
  // Not yours yet: the first thing you do to it puts it on your map.
  const pin = (score: number | null) => {
    if (!poi) return;
    const id = api.pinPlace({ name: poi.name, category: poi.category, kind: poi.kind, coord: poi.coord, address: poi.address, score, poiId: poi.id });
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onPinned?.(id);
  };
  const { place, mine, status, score, sentBy } = c;
  const sum = summary ?? fromDetails(c.details);
  const m = cardModel(sum, whenIn(new Date(), CITY.timeZone));
  // No hours from the scraper: OpenStreetMap's, if it has them (credited in the small print).
  const osm = m.hours ? null : facts(c.details);
  const hours = m.hours ?? (osm?.hours ? { line: osm.hours, open: osm.open, pattern: null } : null);
  const smallPrint = [m.smallPrint, osm?.hours ? 'hours: OpenStreetMap' : null].filter(Boolean).join(' · ');
  const website = m.actions.includes('website') ? sum?.website : undefined;

  const tiles: Record<ActionKey, { icon: IconName; label: string; onPress: () => void; active?: boolean }> = {
    list: c.preview
      ? { icon: 'playlist-plus', label: 'Add to list', onPress: () => pin(null) }
      : { icon: listing ? 'playlist-check' : 'playlist-plus', label: 'Add to list', onPress: () => setListing((v) => !v), active: listing },
    send: c.preview ? { icon: 'send-outline', label: 'Send', onPress: c.share } : { icon: 'send-outline', label: 'Send', onPress: c.toggleSend, active: c.sending },
    website: { icon: 'web', label: 'Website', onPress: () => website && open(website) },
    directions: { icon: 'directions', label: 'Directions', onPress: c.directions },
    call: { icon: 'phone-outline', label: 'Call', onPress: () => m.phone && open(`tel:${m.phone.tel}`) },
  };

  return (
    <View>
      {m.cover && (
        <View style={[styles.cover, { backgroundColor: m.cover.tint ?? p.fill }]}>
          <Image
            source={{ uri: m.cover.url }}
            style={m.cover.fill ? StyleSheet.absoluteFill : styles.badge}
            resizeMode={m.cover.fill ? 'cover' : 'contain'}
            accessibilityLabel={m.cover.credit}
          />
          <View style={[styles.credit, { backgroundColor: onPhoto.scrim }]}>
            <Text style={[styles.creditText, { color: onPhoto.ink }]}>{m.cover.credit}</Text>
          </View>
          <View style={styles.coverClose}>
            <CloseButton onPress={onClose} />
          </View>
        </View>
      )}

      <View style={[styles.head, m.cover && { paddingTop: 16 }]}>
        <View style={styles.top}>
          <Text style={[styles.kind, { color: p.ink2 }]}>{m.kindLine ?? c.kindLine}</Text>
          {!m.cover && <CloseButton onPress={onClose} />}
        </View>
        <Animated.View entering={FadeInDown.duration(280)} style={styles.nameLine}>
          <Text style={[styles.name, { color: p.ink }]}>{place.name}</Text>
          {m.michelin && (
            <Pressable
              onPress={() => open(m.michelin!.url)}
              accessibilityRole="link"
              accessibilityLabel={`${m.michelin.spoken}, from the Michelin Guide`}
              style={[styles.sticker, { backgroundColor: sticker.bg, borderColor: sticker.edge, shadowColor: sticker.shadow }]}
            >
              {m.michelin.stars && <Text style={[styles.stars, { color: sticker.ink }]}>{m.michelin.stars}</Text>}
              <Text style={[styles.stickerText, { color: sticker.ink }]}>{m.michelin.label}</Text>
            </Pressable>
          )}
        </Animated.View>
        {m.instagram && (
          <Pressable
            onPress={() => open(`https://www.instagram.com/${m.instagram}/`)}
            accessibilityRole="link"
            accessibilityLabel={`${place.name} on Instagram, @${m.instagram}`}
            style={({ pressed }) => [styles.ig, { backgroundColor: p.fill, opacity: pressed ? 0.6 : 1 }]}
          >
            <Icon name="instagram" size={18} color={p.ink} />
            <Text style={[styles.igText, { color: p.ink }]}>@{m.instagram}</Text>
          </Pressable>
        )}

        <Animated.View entering={FadeInDown.delay(60).duration(280)} style={styles.scoreLine} accessible accessibilityLabel={`Your score: ${c.scoreText}, ${c.scoreWord}. ${c.record}`}>
          {/* No number until it's yours: a dash that size reads as a broken score, so the line is just words. */}
          {(score !== null || status === 'been') && <Text style={[styles.score, { color: score !== null ? heatText(score, p.bg, p.ink) : p.ink3 }]}>{c.scoreText}</Text>}
          <View style={styles.scoreSide}>
            <Text style={[styles.word, { color: p.ink }]}>{c.scoreWord}</Text>
            <Text style={[styles.sub, { color: p.ink2 }]}>{c.record}</Text>
          </View>
        </Animated.View>
      </View>

      <View style={[styles.tiles, { gap: 8 }]}>
        {m.actions.map((k) => (
          <Tile key={k} {...tiles[k]} />
        ))}
      </View>
      {listing && <ListPicker s={s} placeId={placeId} />}
      {c.sending && <SendPlace s={s} placeId={placeId} />}
      <SentOut c={c} />
      <GoWith c={c} />

      <Animated.View entering={FadeInDown.delay(120).duration(280)} style={[styles.rows, { borderTopColor: p.hairline }]}>
        {hours && <Row icon="clock-outline" text={hours.line} under={hours.pattern} dim={!hours.open} />}
        {place.address ? <Row icon="map-marker-outline" text={place.address} onPress={c.directions} label={`Directions to ${place.address}`} /> : null}
        {m.rows.map((r) => (
          <Row key={r.key} icon={r.key === 'book' ? 'calendar-check-outline' : r.key === 'order' ? 'shopping-outline' : 'silverware-fork-knife'} text={r.label} sub={r.sub} onPress={() => open(r.url)} />
        ))}
        {c.others.length > 0 && (
          <View style={[styles.row, { borderBottomColor: p.hairline }]} accessible accessibilityLabel={`Friends who went: ${c.friendScores}`}>
            <Faces people={c.faces} />
            <Text style={[styles.rowText, styles.rowBody, { color: p.ink }]} numberOfLines={2}>
              {c.friendScores}
            </Text>
          </View>
        )}
        {sentBy && (
          <View style={[styles.row, { borderBottomColor: p.hairline, alignItems: 'flex-start' }]}>
            <Avatar person={sentBy.other} size={22} glow={false} />
            <Text style={[styles.rowText, styles.rowBody, { color: p.ink2 }]}>
              {sentBy.other.name} sent you this{sentBy.message ? `: “${sentBy.message}”` : '.'}
            </Text>
          </View>
        )}
      </Animated.View>

      <Arrived c={c} />
      <SectionLabel>{status === 'been' ? 'Your score' : 'Been? Slide to score it'}</SectionLabel>
      <View style={styles.block}>
        {/* Not yours yet: a slide, not a tap, and letting go pins it with that score. */}
        {c.preview ? <ScoreRow compact value={undefined} tapToScore={false} onCommit={(v) => v !== null && pin(v)} /> : <Rescore c={c} />}
      </View>

      {status === 'been' && (
        <>
          <View style={styles.visitsHead}>
            <SectionLabel>Your visits</SectionLabel>
            <Pressable onPress={c.beenAgain} hitSlop={8} accessibilityRole="button" style={[styles.ghost, { borderColor: p.hairline }]}>
              <Text style={[styles.ghostText, { color: p.ink }]}>Been again</Text>
            </Pressable>
          </View>
          <Compose c={c} />
          <Timeline c={c} />
          <PhotoStrip s={s} placeId={placeId} canAdd />
        </>
      )}
      {status === 'want' && (
        <>
          <SectionLabel>Why you want to go</SectionLabel>
          <Compose c={c} />
          <Timeline c={c} />
        </>
      )}

      {m.photos.length > 0 && (
        <>
          <SectionLabel>Food and drink</SectionLabel>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
            {m.photos.map((ph) => (
              <Image key={ph.url} source={{ uri: ph.url }} style={[styles.photo, { backgroundColor: p.fill }]} accessibilityLabel={ph.alt} />
            ))}
          </ScrollView>
          {m.photosLine && <Text style={[styles.tiny, styles.inset, { color: p.ink2, marginTop: 8 }]}>{m.photosLine}</Text>}
        </>
      )}

      {c.others.length > 0 && (
        <>
          <SectionLabel>Friends</SectionLabel>
          <FriendsWent takes={c.takes()} now={new Date()} inset={16} />
        </>
      )}

      {mine && (
        <View style={styles.justMe}>
          <JustMe value={!!mine.onlyMe} onChange={(v) => api.setOnlyMe(placeId, v)} />
        </View>
      )}

      {m.about && (
        <>
          <SectionLabel>About this place</SectionLabel>
          <View style={styles.inset}>
            <Text style={[styles.quote, { color: p.ink }]}>“{m.about.text}”</Text>
            <Pressable onPress={() => open(m.about!.url)} accessibilityRole="link" hitSlop={8}>
              <Text style={[styles.sub, { color: p.ink2, marginTop: 6 }]}>
                Read more on <Text style={[styles.sub, { color: p.ink2, textDecorationLine: 'underline' }]}>{m.about.host}</Text>
              </Text>
            </Pressable>
          </View>
        </>
      )}

      {(m.goodToKnow.length > 0 || m.phone) && (
        <>
          <SectionLabel>Good to know</SectionLabel>
          <View style={[styles.rows, styles.inset, { borderTopColor: p.hairline, marginTop: 0 }]}>
            {m.goodToKnow.map((t) => (
              <Row key={t} text={t} />
            ))}
            {m.phone && (
              <Pressable
                onPress={() => open(`tel:${m.phone!.tel}`)}
                accessibilityRole="link"
                accessibilityLabel={`Call ${m.phone.shown}`}
                style={({ pressed }) => [styles.row, { borderBottomColor: p.hairline, opacity: pressed ? 0.6 : 1 }]}
              >
                <Icon name="phone-outline" size={18} color={p.ink2} />
                <Text style={[styles.rowText, styles.rowBody, { color: p.ink }]}>{m.phone.shown}</Text>
              </Pressable>
            )}
          </View>
        </>
      )}

      {smallPrint ? <Text style={[styles.tiny, styles.inset, { color: p.ink3, marginTop: 12 }]}>{smallPrint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { height: 244, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', marginTop: -6 },
  badge: { width: 168, height: 132 },
  credit: { position: 'absolute', left: 12, bottom: 10, paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.pill },
  creditText: { fontSize: 11, lineHeight: 14 },
  coverClose: { position: 'absolute', top: 10, right: 12 },
  head: { paddingHorizontal: 18, paddingTop: 2 },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  kind: { flex: 1, fontSize: 13.5, lineHeight: 18, paddingTop: 7 },
  nameLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 6, marginTop: 4 },
  name: { ...fonts.display, fontSize: 30, lineHeight: 34, letterSpacing: -0.8, flexShrink: 1 },
  sticker: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 30,
    paddingHorizontal: 11,
    borderRadius: radius.pill,
    borderWidth: 2,
    transform: [{ rotate: '-4deg' }],
    shadowOpacity: 0.25,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  stars: { fontSize: 11, letterSpacing: 1 },
  stickerText: { fontSize: 12.5 },
  ig: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, height: 36, marginTop: 8, paddingLeft: 10, paddingRight: 12, borderRadius: radius.pill },
  igText: { fontSize: 13.5 },
  scoreLine: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 },
  score: { ...fonts.display, fontSize: 44, lineHeight: 48, letterSpacing: -1.8, fontVariant: ['tabular-nums'] },
  scoreSide: { flex: 1, gap: 2 },
  word: { fontSize: 15.5, lineHeight: 20 },
  sub: { fontSize: 13, lineHeight: 17 },
  tiles: { flexDirection: 'row', paddingHorizontal: 18, marginTop: 14 },
  tile: { flex: 1, minHeight: 58, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 8, paddingHorizontal: 2 },
  tileLabel: { fontSize: 11.5, lineHeight: 14, textAlign: 'center' },
  rows: { marginTop: 14, marginHorizontal: 18, borderTopWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, minHeight: 42, borderBottomWidth: StyleSheet.hairlineWidth },
  rowBody: { flex: 1, minWidth: 0 },
  rowText: { fontSize: 14.5, lineHeight: 19 },
  block: { paddingHorizontal: 16, marginTop: 4 },
  visitsHead: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingRight: 18 },
  ghost: { height: 30, paddingHorizontal: 12, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  ghostText: { fontSize: 13.5 },
  strip: { gap: 10, paddingHorizontal: 18, marginTop: 4 },
  photo: { width: 228, height: 268, borderRadius: radius.md },
  inset: { marginHorizontal: 18 },
  tiny: { fontSize: 11.5, lineHeight: 16 },
  quote: { fontSize: 14.5, lineHeight: 21, marginTop: 4 },
  justMe: { marginTop: 10 },
});
