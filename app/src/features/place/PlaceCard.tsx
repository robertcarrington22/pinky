// The place card: the name and your score as the headline (the score in its temperature,
// following the slider as you slide), how many times you've been, three plain actions,
// photos of the place (yours and friends' shared ones), then your visits: a photo beside
// your words, dated. Then the friends who went, with what they shared.
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Linking, Platform, Pressable, Share, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { Text } from '@/components/Text';
import { Avatar } from '@/components/Avatar';
import { CloseButton } from '@/components/CloseButton';
import { Icon, type IconName } from '@/components/Glyph';
import { Photo } from '@/components/Photo';
import { Postmark, Quote } from '@/components/Signature';
import { SheetInput } from '@/components/SheetInput';
import { ScoreRow } from '@/components/ScoreRow';
import { usePlaceDetails, type PlaceDetails } from '@/data/details';
import { api, type State } from '@/data/store';
import { pickPhoto } from '@/features/photo/pickPhoto';
import { FriendsWent } from '@/features/place/FriendsWent';
import { JustMe } from '@/features/place/JustMe';
import { appleCardOffered, openApplePlaceCard, useAppleLinks } from '@/features/place/applePlaceCard';
import { usePlaceInsights } from '@/data/community';
import { choose } from '@/components/choose';
import { GOOD_FOR, GOOD_FOR_LABEL, insightLine, priceLabel } from '@/lib/insights';
import { removeWithUndo } from '@/features/undo/UndoBar';
import { shortDate } from '@/lib/dates';
import { CITY } from '@/lib/city';
import { heatText } from '@/lib/heat';
import { hoursAt, hoursLine, parseHours, whenIn } from '@/lib/hours';
import { friendsAt } from '@/lib/home';
import { neighborhoodById } from '@/lib/neighborhoods';
import { formatScore, scoreWord } from '@/lib/score';
import { names, sentTo } from '@/lib/sends';
import { goWithText, referText, thanksText } from '@/lib/share';
import { kindLabel } from '@/lib/kinds';
import { categoryLabel, fonts, radius, usePalette } from '@/theme';

import { SectionLabel } from '../sheet/ui';
import { PhotoStrip } from './PhotoStrip';
import { SendPlace } from './SendPlace';
import { ListPicker } from '../lists/ListPicker';

const success = () => {
  if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
};

/** A plain pill: icon and word (or just the icon, round). `active` fills it in ink. */
function Action({ icon, label, onPress, active, iconOnly }: { icon: IconName; label: string; onPress: () => void; active?: boolean; iconOnly?: boolean }) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.action,
        iconOnly && styles.actionRound,
        active ? { backgroundColor: p.ink } : { borderColor: p.hairline, borderWidth: StyleSheet.hairlineWidth },
        { opacity: pressed ? 0.6 : 1 },
      ]}
    >
      <Icon name={icon} size={17} color={active ? p.bg : p.ink} />
      {!iconOnly && <Text style={[styles.actionLabel, { color: active ? p.bg : p.ink }]}>{label}</Text>}
    </Pressable>
  );
}

/** "Ramen" is in the top line; this is the rest, quietly: hours, a few facts, and how to reach it. */
function Facts({ details }: { details?: PlaceDetails }) {
  const p = usePalette();
  if (!details) return null;
  const week = parseHours(details.hours);
  const now = whenIn(new Date(), CITY.timeZone); // hours are the city's local time, wherever your phone is
  const open = week ? hoursAt(week, now).open : false;
  const tags = [
    details.outdoor === 'yes' ? 'Outdoor seating' : null,
    details.takeaway === 'yes' || details.takeaway === 'only' ? (details.takeaway === 'only' ? 'Takeaway only' : 'Takeaway') : null,
    details.vegan === 'only' ? 'All vegan' : details.vegetarian === 'only' ? 'All vegetarian' : details.vegan === 'yes' ? 'Vegan options' : details.vegetarian === 'yes' ? 'Vegetarian options' : null,
  ].filter(Boolean);
  if (!week && tags.length === 0) return null;
  return (
    <View style={styles.facts}>
      {week && <Text style={[styles.hours, { color: open ? p.ink : p.ink2 }]}>{hoursLine(week, now)}</Text>}
      {tags.length > 0 && <Text style={[styles.factText, { color: p.ink2 }]}>{tags.join(' · ')}</Text>}
      {details.fromOsm && (week || tags.length > 0) && <Text style={[styles.credit, { color: p.ink3 }]}>Hours and facts © OpenStreetMap contributors</Text>}
    </View>
  );
}

/**
 * Website · Call · Instagram as small pills right under the address (Robert, Oct 22, 2026: link
 * the website on the card; "don't make it huge, but it's nice to have"). Pinky's own data first;
 * Apple Maps fills the website and phone when that has none (iPhone).
 */
function Links({ place, details }: { place: { id: string; name: string; coord: { latitude: number; longitude: number } }; details?: PlaceDetails }) {
  const p = usePalette();
  const apple = useAppleLinks(place, !!details && !details.website && !details.tel);
  const site = details?.website ?? apple.url;
  const tel = details?.tel ?? apple.phone;
  const links: { label: string; icon: IconName; url: string }[] = [];
  if (site) links.push({ label: 'Website', icon: 'web', url: /^https?:\/\//i.test(site) ? site : `https://${site}` });
  if (tel) links.push({ label: 'Call', icon: 'phone-outline', url: `tel:${tel.replace(/[^\d+]/g, '')}` });
  if (details?.instagram) links.push({ label: 'Instagram', icon: 'instagram', url: `https://instagram.com/${details.instagram}` });
  if (!links.length) return null;
  return (
    <View style={styles.linkPills}>
      {links.map((l) => (
        <Pressable
          key={l.label}
          onPress={() => Linking.openURL(l.url).catch(() => undefined)}
          hitSlop={6}
          accessibilityRole="link"
          style={({ pressed }) => [styles.linkPill, { borderColor: p.hairline, opacity: pressed ? 0.6 : 1 }]}
        >
          <Icon name={l.icon} size={14} color={p.ink2} />
          <Text style={[styles.linkPillText, { color: p.ink }]}>{l.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/**
 * What Pinky learned from everyone (lib/insights), one quiet line: "About $$ · good for dates ·
 * 12 people on Pinky", Trending when it is, and a note when several people say it closed.
 */
function PinkySays({ placeId }: { placeId: string }) {
  const p = usePalette();
  const ins = usePlaceInsights(placeId);
  const line = insightLine(ins ?? undefined);
  if (!ins || (!line && !ins.trending && !ins.closedReports)) return null;
  return (
    <View style={styles.says}>
      {ins.closedReports > 0 && <Text style={[styles.saysClosed, { color: p.ink }]}>Several people say it’s closed for good.</Text>}
      {(line || ins.trending) && (
        <Text style={[styles.saysText, { color: p.ink2 }]}>
          {ins.trending ? <Text style={{ color: p.ink }}>Trending on Pinky{line ? ' · ' : ''}</Text> : null}
          {line}
        </Text>
      )}
    </View>
  );
}

/**
 * After you've been: what it costs and what it's good for, one tap each, for everyone. It shows
 * on the place once three people agree, without names (lib/insights).
 */
function WhatsItLike({ placeId, price, goodFor }: { placeId: string; price: number | null; goodFor: string[] }) {
  const p = usePalette();
  const tick = () => Platform.OS !== 'web' && Haptics.selectionAsync();
  return (
    <View style={[styles.like, { backgroundColor: p.fill }]}>
      <Text style={[styles.likeTitle, { color: p.ink }]}>What’s it like?</Text>
      <Text style={[styles.likeSub, { color: p.ink2 }]}>For everyone on Pinky, without your name. Shown once three people agree.</Text>
      <View style={styles.likeRow}>
        {[1, 2, 3, 4].map((lvl) => {
          const on = price === lvl;
          return (
            <Pressable
              key={lvl}
              onPress={() => {
                tick();
                api.setVisitFacts(placeId, on ? null : lvl, goodFor);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`About ${priceLabel(lvl)} a person`}
              style={[styles.likeChip, { backgroundColor: on ? p.ink : p.bg }]}
            >
              <Text style={[styles.likeChipText, { color: on ? p.bg : p.ink }]}>{priceLabel(lvl)}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.likeRow}>
        {GOOD_FOR.map((g) => {
          const on = goodFor.includes(g);
          return (
            <Pressable
              key={g}
              onPress={() => {
                tick();
                api.setVisitFacts(placeId, price, on ? goodFor.filter((x) => x !== g) : [...goodFor, g]);
              }}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              style={[styles.likeChip, { backgroundColor: on ? p.ink : p.bg }]}
            >
              <Text style={[styles.likeChipText, { color: on ? p.bg : p.ink }]}>{GOOD_FOR_LABEL[g]}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function PlaceCard({ s, placeId, onClose }: { s: State; placeId: string; onClose: () => void }) {
  const p = usePalette();
  const [draft, setDraft] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  // The score under your finger while you slide; saved when you let go.
  const [preview, setPreview] = useState<number | null>(null);
  // A score is never locked in: after you change it, "Was 9 · Undo" until you leave.
  const [was, setWas] = useState<number | null>(null);
  // Just checked off from your list: the score, and how many are left to try.
  const [checkedOff, setCheckedOff] = useState<{ score: number; left: number } | null>(null);
  // Send it to a friend: the panel under the actions.
  const [sending, setSending] = useState(false);
  // Your own lists: the picker under the actions.
  const [listing, setListing] = useState(false);
  const place = s.places.get(placeId);
  // What the place is, its hours and a few facts (free: Foursquare's directory and OpenStreetMap).
  const details = usePlaceDetails(place ? [{ key: place.id, name: place.name, coord: place.coord, category: place.category }] : []).get(placeId);
  if (!place) return null;
  const mine = s.visits.find((v) => v.userId === s.meId && v.placeId === placeId);
  const thoughts = s.thoughts.filter((t) => t.placeId === placeId && t.userId === s.meId).sort((a, b) => b.visitedOn.localeCompare(a.visitedOn));
  const others = s.visits.filter((v) => v.placeId === placeId && v.userId !== s.meId && v.status === 'been');
  const hood = neighborhoodById(place.neighborhoodId);
  const saved = mine?.status === 'been' ? mine.score : null;
  // "Priya 9 · Mo 8.5 · +2": friends who went, best first.
  const ranked = [...others].sort((x, y) => (y.score ?? -1) - (x.score ?? -1));
  const friendScores = [
    ...ranked.slice(0, 3).map((v) => `${s.people.find((x) => x.id === v.userId)?.name ?? ''} ${v.score !== null ? formatScore(v.score) : '?'}`),
    ...(ranked.length > 3 ? [`+${ranked.length - 3}`] : []),
  ].join(' · ');
  const score = preview ?? saved;
  // Friends who have it on their list too (never their Just me places: the server leaves those out).
  const alsoListed = s.visits
    .filter((v) => v.placeId === placeId && v.userId !== s.meId && v.status === 'want')
    .map((v) => s.people.find((x) => x.id === v.userId))
    .filter((x): x is (typeof s.people)[number] => !!x);
  // The friend whose 8+ is why it was worth trying.
  const lover = ranked[0] && (ranked[0].score ?? 0) >= 8 ? s.people.find((x) => x.id === ranked[0].userId) : undefined;
  // Sent between you and friends: who sent it to you (with their note), and who you sent it to.
  const sentBy = (s.sends ?? []).find((x) => !x.fromMe && x.placeId === placeId && x.status !== 'declined');
  const sentOut = sentTo(s.sends ?? [], placeId);
  const sendText = (message: string) => Share.share({ message }).catch(() => undefined);

  const directions = () => {
    const { latitude, longitude } = place.coord;
    const q = encodeURIComponent(place.name);
    Linking.openURL(
      Platform.OS === 'ios'
        ? `http://maps.apple.com/?ll=${latitude},${longitude}&q=${q}`
        : `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`,
    );
  };
  const share = () =>
    Share.share({
      message: referText({ name: place.name, hood: hood?.name, score, address: place.address, handle: s.people.find((x) => x.id === s.meId)?.handle }),
    }).catch(() => undefined);

  return (
    <View>
      <View style={styles.head}>
        {/* The name first; what it is and where, right under it (Robert, Oct 21, 2026). */}
        <View style={styles.headTop}>
          <Animated.Text entering={FadeInDown.duration(300)} style={[styles.name, { color: p.ink }]} numberOfLines={3}>
            {place.name}
          </Animated.Text>
          <CloseButton onPress={onClose} />
        </View>
        <View style={styles.titleRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.kind, { color: p.ink }]} numberOfLines={2}>
              {details?.detail ?? kindLabel(place.kind, place.category, categoryLabel)}
              {hood ? <Text style={{ color: p.ink2 }}>{` · ${hood.name}`}</Text> : null}
            </Text>
            {place.address ? <Text style={[styles.address, { color: p.ink3 }]}>{place.address}</Text> : null}
            <Links place={place} details={details} />
          </View>
          {/* The score is the headline: large, light, in its temperature, with its word. */}
          <View style={styles.scoreCol}>
            <Text
              style={[
                styles.bigScore,
                {
                  color: score !== null ? heatText(score, p.bg, p.ink) : p.ink3,
                },
              ]}
            >
              {score !== null ? formatScore(score) : mine?.status === 'been' ? '?' : '–'}
            </Text>
            <Text style={[styles.word, { color: p.ink2 }]} numberOfLines={1}>
              {score !== null ? scoreWord(score) : mine?.status === 'want' ? 'on your list' : mine ? 'how was it?' : 'not yours yet'}
            </Text>
          </View>
        </View>
        <Facts details={details} />
        <PinkySays placeId={placeId} />
        {/* Apple's own card for what free data can't say: photos, price, menu (iOS 18+). */}
        {appleCardOffered && (
          <Pressable
            onPress={() => void openApplePlaceCard(place)}
            hitSlop={6}
            style={({ pressed }) => [styles.apple, { opacity: pressed ? 0.6 : 1 }]}
            accessibilityRole="button"
            accessibilityLabel="Photos, menu and more on Apple Maps"
          >
            <Icon name="image-multiple-outline" size={16} color={p.ink2} />
            <Text style={[styles.appleText, { color: p.ink2 }]}>Photos, menu and more</Text>
            <Text style={[styles.appleSource, { color: p.ink3 }]}>Apple Maps</Text>
            <Icon name="chevron-right" size={16} color={p.ink3} />
          </Pressable>
        )}
        <View style={styles.visits}>
          <Postmark>
            {mine?.status === 'been'
              ? `${mine.visitCount > 1 ? `${mine.visitCount} visits` : '1 visit'}${mine.firstVisitedOn ? ` · since ${shortDate(mine.firstVisitedOn)}` : ''}`
              : mine?.status === 'want' && mine.listedOn
                ? `Saved ${shortDate(mine.listedOn)}`
                : others.length
                  ? `${others.length} friend${others.length > 1 ? 's' : ''} went`
                  : 'New to you'}
          </Postmark>
        </View>
        {/* Quietly, who else went and what they gave it. */}
        {others.length > 0 && (
          <View style={styles.went} accessibilityLabel={`Friends who went: ${friendScores}`}>
            <View style={styles.faces}>
              {others.slice(0, 3).map((v, i) => {
                const person = s.people.find((x) => x.id === v.userId);
                return person ? (
                  <View key={v.userId} style={[styles.face, { marginLeft: i ? -7 : 0, borderColor: p.bg }]}>
                    <Avatar person={person} size={22} />
                  </View>
                ) : null;
              })}
            </View>
            <Text style={[styles.wentText, { color: p.ink2 }]} numberOfLines={1}>
              {friendScores}
            </Text>
          </View>
        )}
        {/* A friend sent it to you: who, and why. */}
        {sentBy && (
          <View style={styles.sentBy}>
            <Avatar person={sentBy.other} size={22} glow={false} />
            <Text style={[styles.wentText, { color: p.ink2 }]} numberOfLines={3}>
              {sentBy.other.name} sent you this{sentBy.message ? `: “${sentBy.message}”` : '.'}
            </Text>
          </View>
        )}
      </View>

      <PhotoStrip s={s} placeId={placeId} canAdd={!!mine} />

      {mine?.status === 'been' && mine.score === null && (
        <View style={[styles.arrived, { backgroundColor: p.accent + '18', borderColor: p.accent }]}>
          <Icon name="map-marker-check" size={20} color={p.accent} />
          <Text style={[styles.arrivedText, { color: p.ink }]}>
            You were here
            {mine.firstVisitedOn ? ` ${shortDate(mine.firstVisitedOn)}` : ''}. How was it?
          </Text>
        </View>
      )}

      <View style={styles.block}>
        <ScoreRow
          compact
          value={mine?.status === 'been' ? (mine.score ?? undefined) : mine?.status === 'want' ? null : undefined}
          allowNotYet={mine?.status !== 'been'}
          onChange={(v) => {
            if (v !== null) setPreview(v);
          }}
          onCommit={(v) => {
            setPreview(null);
            if (v === null) return api.wantToGo(placeId);
            if (saved !== null && v !== saved) setWas((w) => w ?? saved);
            if (mine?.status === 'want') {
              const left = s.visits.filter((x) => x.userId === s.meId && x.status === 'want' && x.placeId !== placeId).length;
              setCheckedOff({ score: v, left });
            }
            api.rescore(placeId, v);
          }}
        />
        {was !== null && saved !== null && was !== saved && (
          <View style={styles.was}>
            <Text style={[styles.wasText, { color: p.ink3 }]}>Was {formatScore(was)}</Text>
            <Pressable
              onPress={() => {
                api.rescore(placeId, was);
                setWas(null);
              }}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={`Undo, back to ${formatScore(was)}`}
            >
              <Text style={[styles.wasText, { color: p.ink, textDecorationLine: 'underline' }]}>Undo</Text>
            </Pressable>
          </View>
        )}
        {/* The check-off moment: a list place just got its first score (the pin warms on the map). */}
        {checkedOff && (
          <Animated.View entering={FadeInDown.duration(260)} style={[styles.checked, { backgroundColor: p.fill }]}>
            <Text style={[styles.checkedText, { color: p.ink }]}>
              Checked off. {checkedOff.left === 0 ? 'Your list is clear.' : `${checkedOff.left} left on your list.`}
            </Text>
            {lover && (
              <View style={styles.checkedRow}>
                <Avatar person={lover} size={22} glow={false} />
                <Text style={[styles.checkedSub, { color: p.ink2 }]}>{lover.name} loved it first</Text>
                <Pressable onPress={() => sendText(thanksText({ name: place.name, score: checkedOff.score }))} hitSlop={8} accessibilityRole="button" style={[styles.ghost, { borderColor: p.hairline }]}>
                  <Text style={[styles.ghostText, { color: p.ink }]}>Tell {lover.name}</Text>
                </Pressable>
              </View>
            )}
          </Animated.View>
        )}
      </View>

      {/* Who to go with: friends who have it on their list too. */}
      {mine?.status === 'want' && alsoListed.length > 0 && (
        <View style={[styles.goWith, { backgroundColor: p.fill }]}>
          <View style={styles.checkedRow}>
            <View style={styles.faces}>
              {alsoListed.slice(0, 3).map((f, i) => (
                <View key={f.id} style={[styles.face, { marginLeft: i ? -7 : 0, borderColor: p.fill }]}>
                  <Avatar person={f} size={22} glow={false} />
                </View>
              ))}
            </View>
            <Text style={[styles.checkedSub, { color: p.ink2 }]} numberOfLines={1}>
              {alsoListed.length === 1
                ? `On ${alsoListed[0].name}’s list too`
                : alsoListed.length === 2
                  ? `On ${alsoListed[0].name}’s and ${alsoListed[1].name}’s lists too`
                  : `On ${alsoListed[0].name}’s and ${alsoListed.length - 1} more friends’ lists`}
            </Text>
          </View>
          <View style={styles.goWithButtons}>
            {alsoListed.slice(0, 2).map((f, i) => (
              <Pressable
                key={f.id}
                onPress={() => sendText(goWithText({ name: place.name }))}
                accessibilityRole="button"
                accessibilityLabel={`Ask ${f.name} to go to ${place.name}`}
                style={({ pressed }) => [i === 0 ? [styles.goBtn, { backgroundColor: p.ink }] : [styles.ghost, { borderColor: p.hairline, height: 36 }], { opacity: pressed ? 0.7 : 1 }]}
              >
                <Text style={[i === 0 ? styles.goBtnText : styles.ghostText, { color: i === 0 ? p.bg : p.ink }]}>{i === 0 ? `Go with ${f.name}` : f.name}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}

      <View style={styles.actions}>
        {mine?.status === 'been' ? (
          <Action
            icon="plus"
            label="Been again"
            onPress={() => {
              api.beenAgain(placeId);
              success();
            }}
          />
        ) : (
          <Action
            icon={mine?.status === 'want' ? 'bookmark' : 'bookmark-outline'}
            label={mine?.status === 'want' ? 'On your list' : 'Add to your list'}
            active={mine?.status === 'want'}
            onPress={() => (mine?.status === 'want' ? removeWithUndo(placeId, place.name) : api.wantToGo(placeId))}
          />
        )}
        <Action
          icon="send-outline"
          label="Send"
          onPress={() => {
            setSending((v) => !v);
            setListing(false);
          }}
          active={sending}
        />
        <Action icon="directions" label="Directions" onPress={directions} />
        <Action
          icon={(s.lists ?? []).some((l) => l.placeIds.includes(placeId)) ? 'playlist-check' : 'playlist-plus'}
          label="Lists"
          onPress={() => {
            setListing((v) => !v);
            setSending(false);
          }}
          active={listing}
          iconOnly
        />
        <Action icon="export-variant" label="Share" onPress={share} iconOnly />
      </View>
      {sending && <SendPlace s={s} placeId={placeId} />}
      {listing && <ListPicker s={s} placeId={placeId} />}
      {sentOut.length > 0 && (
        <Text style={[styles.sentOut, { color: p.ink3 }]} numberOfLines={2}>
          You sent it to {names(sentOut.map((x) => x.other.name))}
          {sentOut.some((x) => x.score !== null) ? ` · ${sentOut.filter((x) => x.score !== null).map((x) => `${x.other.name} gave it ${formatScore(x.score!)}`).join(', ')}` : ''}
        </Text>
      )}

      {mine && <JustMe value={!!mine.onlyMe} onChange={(v) => api.setOnlyMe(placeId, v)} />}
      {mine?.status === 'been' && !mine.onlyMe && <WhatsItLike placeId={placeId} price={mine.priceLevel ?? null} goodFor={mine.goodFor ?? []} />}

      <SectionLabel>{mine?.status === 'want' ? 'Why you want to go' : 'Your visits'}</SectionLabel>
      <View style={[styles.compose, { backgroundColor: p.fill }]}>
        {photo ? (
          <Photo uri={photo} size={44} onRemove={() => setPhoto(null)} style={styles.composePhoto} />
        ) : (
          <Pressable
            onPress={async () => {
              const uri = await pickPhoto().catch(() => null);
              if (uri) setPhoto(uri);
            }}
            hitSlop={8}
            style={styles.camera}
            accessibilityLabel="Add a photo"
          >
            <Icon name="camera-outline" size={21} color={p.ink2} />
          </Pressable>
        )}
        <SheetInput
          value={draft}
          onChangeText={setDraft}
          placeholder={photo ? 'Say something about it…' : mine?.status === 'want' ? 'Who told you, what to order…' : thoughts.length ? 'Another visit, another thought…' : 'What did you think?'}
          placeholderTextColor={p.ink3}
          style={[styles.input, { color: p.ink }]}
          multiline
          maxLength={500}
        />
        {(draft.trim().length > 0 || photo) && (
          <Pressable
            onPress={() => {
              api.addThought(placeId, draft, photo ?? undefined);
              setDraft('');
              setPhoto(null);
              success();
            }}
            style={[styles.send, { backgroundColor: p.accent }]}
            accessibilityLabel="Save"
          >
            <Icon name="arrow-up" size={18} color={p.accentInk} />
          </Pressable>
        )}
      </View>
      <View style={styles.timeline}>
        {thoughts.map((t, i) => (
          <Animated.View key={t.id} entering={FadeInDown.delay(50 * i).duration(260)} style={[styles.thought, { borderBottomColor: p.hairline }]}>
            {t.photo && <Photo uri={t.photo} size={84} />}
            <View style={{ flex: 1 }}>
              <View style={styles.thoughtHead}>
                <Postmark>{shortDate(t.visitedOn)}</Postmark>
                {mine?.onlyMe ? (
                  <View accessible accessibilityLabel="Just me: friends can't see this">
                    <Icon name="lock" size={14} color={p.ink3} />
                  </View>
                ) : (
                  <Pressable
                    onPress={() => api.toggleThoughtShared(t.id)}
                    hitSlop={10}
                    accessibilityLabel={t.shared ? 'Shared with friends. Tap to make private.' : 'Private. Tap to share with friends.'}
                  >
                    <Icon name={t.shared ? 'account-multiple' : 'lock'} size={14} color={t.shared ? p.accent : p.ink3} />
                  </Pressable>
                )}
              </View>
              {t.body ? <Quote style={styles.body}>{t.body}</Quote> : null}
            </View>
          </Animated.View>
        ))}
      </View>

      {others.length > 0 && (
        <>
          <SectionLabel>Friends who went</SectionLabel>
          {/* What each friend shared here, and a tap to their page (the same block as Home's). */}
          <FriendsWent takes={friendsAt(placeId, s.meId, s.visits, s.thoughts, s.people)} now={new Date()} inset={16} />
        </>
      )}
      {/* Fixes from everyone keep the directory true (lib/insights): a few reports and it shows. */}
      <Pressable
        onPress={() =>
          choose('Something wrong?', 'Thanks. Pinky checks it against what others say.', [
            { label: 'Closed for good', onPress: () => api.flagPlace(placeId, 'closed') },
            { label: 'Wrong hours', onPress: () => api.flagPlace(placeId, 'hours') },
            { label: 'Wrong spot on the map', onPress: () => api.flagPlace(placeId, 'location') },
            { label: 'Cancel', cancel: true },
          ])
        }
        hitSlop={8}
        style={styles.wrong}
        accessibilityRole="button"
      >
        <Text style={[styles.wrongText, { color: p.ink3 }]}>Something wrong?</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: 18, paddingTop: 2 },
  headTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  kind: { fontSize: 17.5, lineHeight: 23 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginTop: 4,
  },
  name: { ...fonts.display, flex: 1, fontSize: 36, lineHeight: 39, letterSpacing: -1.1 },
  address: { fontSize: 14, marginTop: 4 },
  scoreCol: { alignItems: 'flex-end', marginTop: -2 },
  bigScore: {
    ...fonts.display,
    fontSize: 70,
    lineHeight: 70,
    letterSpacing: -3.5,
    fontVariant: ['tabular-nums'],
  },
  word: { fontSize: 13.5, fontWeight: '500', marginTop: -2 },
  visits: { marginTop: 10, marginBottom: 2 },
  went: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  faces: { flexDirection: 'row' },
  face: { borderWidth: 1.5, borderRadius: 13 },
  wentText: { fontSize: 13.5, flexShrink: 1 },
  block: { paddingHorizontal: 16, marginTop: 10 },
  was: { flexDirection: 'row', gap: 10, justifyContent: 'center', marginTop: 2 },
  wasText: { fontSize: 13.5 },
  arrived: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginTop: 10,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1.5,
  },
  arrivedText: { flex: 1, fontSize: 15.5, fontWeight: '600' },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
    marginTop: 16,
  },
  actionRound: { width: 36, paddingHorizontal: 0, justifyContent: 'center' },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 13,
    borderRadius: radius.pill,
  },
  actionLabel: { fontSize: 14.5, fontWeight: '600' },
  compose: {
    marginHorizontal: 16,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingLeft: 8,
    paddingRight: 6,
    gap: 6,
    paddingVertical: 6,
    minHeight: 46,
  },
  input: { flex: 1, fontSize: 16, paddingVertical: 6, maxHeight: 120 },
  send: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  camera: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  composePhoto: { marginVertical: 2, marginLeft: 2 },
  facts: { marginTop: 10, gap: 3 },
  hours: { fontSize: 14.5 },
  factText: { fontSize: 13.5 },
  links: { flexDirection: 'row', gap: 16, marginTop: 4 },
  link: { fontSize: 13.5, textDecorationLine: 'underline' },
  credit: { fontSize: 11, marginTop: 2 },
  linkPills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  linkPill: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 26, paddingHorizontal: 10, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth },
  linkPillText: { fontSize: 13 },
  says: { marginTop: 8, gap: 2 },
  saysText: { fontSize: 13.5, lineHeight: 19 },
  saysClosed: { fontSize: 13.5 },
  like: { marginHorizontal: 16, marginTop: 14, padding: 14, borderRadius: radius.md, gap: 8 },
  likeTitle: { ...fonts.display, fontSize: 19, lineHeight: 24 },
  likeSub: { fontSize: 13, lineHeight: 18, marginTop: -4 },
  likeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  likeChip: { height: 32, paddingHorizontal: 12, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  likeChipText: { fontSize: 14 },
  wrong: { alignSelf: 'center', marginTop: 22, marginBottom: 6, paddingVertical: 8 },
  wrongText: { fontSize: 13.5, textDecorationLine: 'underline' },
  apple: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, alignSelf: 'flex-start' },
  appleText: { fontSize: 13.5 },
  appleSource: { fontSize: 13.5 },
  checked: { marginTop: 10, padding: 12, borderRadius: radius.md, gap: 8 },
  checkedText: { fontSize: 15.5 },
  checkedRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  checkedSub: { flex: 1, fontSize: 14 },
  ghost: { height: 30, paddingHorizontal: 12, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  ghostText: { fontSize: 13.5 },
  sentBy: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 8 },
  sentOut: { fontSize: 13.5, paddingHorizontal: 18, marginTop: 12 },
  goWith: { marginHorizontal: 16, marginTop: 12, padding: 12, borderRadius: radius.md, gap: 10 },
  goWithButtons: { flexDirection: 'row', gap: 8 },
  goBtn: { height: 36, paddingHorizontal: 16, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  goBtnText: { fontSize: 14.5 },
  timeline: { paddingHorizontal: 18, marginTop: 8 },
  thought: {
    flexDirection: 'row',
    gap: 14,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  thoughtHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  body: { marginTop: 6, fontSize: 18, lineHeight: 25 },
});
