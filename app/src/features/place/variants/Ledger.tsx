// LEDGER: the glance card. One left edge, the name alone on its lines, the score on its own
// line under it, then the practical things as rows, like the place card in Apple Maps.
// Best when she taps a pin to answer "what did I give this?" or "is it open?" in two seconds.
//
// Why each thing is where it is:
// - Kind and neighborhood sit above the name, small: she tapped a pin, so "which one is this"
//   (ramen, East Village) is confirmed before she reads the name. It wraps instead of cutting.
// - The name has the full width and wraps (serif 30, not 36): "Los Tacos No. 1 at Chelsea
//   Market" was fighting a 70 pt score for the same line. Nothing sits beside the name now.
// - The score is on its own line directly under the name, serif 44 in its temperature: still
//   the first color her eye lands on, but it can be "10" or "8.7" without squeezing anything.
// - The word ("great") and her record ("3 visits · since Oct 3") sit beside the score, not
//   under it: one glance reads "8.7, great, three visits" as a sentence, left to right.
// - A place that isn't hers yet has no number at all, just "not yours yet · 1 friend went": an
//   empty dash at 44 pt would look like a broken score.
// - Hours, address and friends are rows with an icon each, hairlines between: when she's
//   deciding to go she scans down one column of icons instead of parsing a paragraph.
// - The hours row goes first and turns ink when open, gray when closed: "can I go now" is
//   answered by tone before she reads the time.
// - The address row is the Directions button (a chevron says so): the thing she'd do with an
//   address is go there, so the address itself is the tap target, in thumb reach at half sheet.
// - Friends are one row (faces, then "Priya 9 · Mo 8.5") that wraps to two lines: enough to
//   decide; their full notes stay at the bottom where reading them is a choice.
// - Four actions in equal columns, icon over word, all above the fold at half sheet: equal
//   columns can't wrap or clip at 320 the way a row of pills does, and each is a big target.
// - The slider comes after the actions, under a quiet "Your score" label: rescoring is rarer
//   than checking, and a labelled slider below the fold can't be nudged by a stray scroll.
// - Tags, links and the OSM credit move to the very bottom ("About this place"): she needs
//   them once a month, so they shouldn't push her own words down every time.
// - Motion: the score line fades up 60 ms after the name, the rows after that. It reads in the
//   order she needs it, and never moves again.
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { Avatar } from '@/components/Avatar';
import { CloseButton } from '@/components/CloseButton';
import { Icon, type IconName } from '@/components/Glyph';
import { Text } from '@/components/Text';
import { api } from '@/data/store';
import { FriendsWent } from '@/features/place/FriendsWent';
import { JustMe } from '@/features/place/JustMe';
import { heatText } from '@/lib/heat';
import { fonts, radius, usePalette } from '@/theme';

import { SectionLabel } from '../../sheet/ui';
import { PhotoStrip } from '../PhotoStrip';
import { SendPlace } from '../SendPlace';
import type { CardProps } from './index';
import { Arrived, Compose, Faces, GoWith, Links, Rescore, SentOut, Timeline, facts, useCard } from './shared';

/** One column of the action row: icon over word. `active` fills it in ink. */
function Column({ icon, label, onPress, active }: { icon: IconName; label: string; onPress: () => void; active?: boolean }) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.column, { backgroundColor: active ? p.ink : p.fill, opacity: pressed ? 0.6 : 1 }]}
    >
      <Icon name={icon} size={20} color={active ? p.bg : p.ink} />
      <Text style={[styles.columnLabel, { color: active ? p.bg : p.ink }]} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}

export function LedgerCard({ s, placeId, onClose }: CardProps) {
  const p = usePalette();
  const c = useCard(s, placeId);
  if (!c) return null;
  const { place, mine, status, score, sentBy } = c;
  const f = facts(c.details);

  return (
    <View>
      <View style={styles.head}>
        <View style={styles.top}>
          <Text style={[styles.kind, { color: p.ink2 }]}>{c.kindLine}</Text>
          <CloseButton onPress={onClose} />
        </View>
        <Animated.Text entering={FadeInDown.duration(280)} style={[styles.name, { color: p.ink }]}>
          {place.name}
        </Animated.Text>

        <Animated.View entering={FadeInDown.delay(60).duration(280)} style={styles.scoreLine} accessible accessibilityLabel={`Your score: ${c.scoreText}, ${c.scoreWord}. ${c.record}`}>
          {/* No number until it's hers: a dash that size reads as a broken score, so the line is just words. */}
          {(score !== null || status === 'been') && <Text style={[styles.score, { color: score !== null ? heatText(score, p.bg, p.ink) : p.ink3 }]}>{c.scoreText}</Text>}
          <View style={styles.scoreSide}>
            <Text style={[styles.word, { color: p.ink }]}>{c.scoreWord}</Text>
            <Text style={[styles.record, { color: p.ink3 }]}>{c.record}</Text>
          </View>
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(120).duration(280)} style={[styles.rows, { borderTopColor: p.hairline }]}>
          {f?.hours && (
            <View style={[styles.rowLine, { borderBottomColor: p.hairline }]}>
              <Icon name="clock-outline" size={18} color={f.open ? p.ink : p.ink3} />
              <Text style={[styles.rowText, { color: f.open ? p.ink : p.ink2 }]}>{f.hours}</Text>
            </View>
          )}
          {place.address ? (
            <Pressable
              onPress={c.directions}
              accessibilityRole="button"
              accessibilityLabel={`Directions to ${place.address}`}
              style={({ pressed }) => [styles.rowLine, { borderBottomColor: p.hairline, opacity: pressed ? 0.6 : 1 }]}
            >
              <Icon name="map-marker-outline" size={18} color={p.ink2} />
              <Text style={[styles.rowText, { color: p.ink }]}>{place.address}</Text>
              <Icon name="chevron-right" size={18} color={p.ink3} />
            </Pressable>
          ) : null}
          {c.others.length > 0 && (
            <View style={[styles.rowLine, { borderBottomColor: p.hairline }]} accessible accessibilityLabel={`Friends who went: ${c.friendScores}`}>
              <Faces people={c.faces} />
              <Text style={[styles.rowText, { color: p.ink2 }]} numberOfLines={2}>
                {c.friendScores}
              </Text>
            </View>
          )}
          {sentBy && (
            <View style={[styles.rowLine, { borderBottomColor: p.hairline, alignItems: 'flex-start' }]}>
              <Avatar person={sentBy.other} size={22} glow={false} />
              <Text style={[styles.rowText, { color: p.ink2 }]}>
                {sentBy.other.name} sent you this{sentBy.message ? `: “${sentBy.message}”` : '.'}
              </Text>
            </View>
          )}
        </Animated.View>
      </View>

      <View style={styles.actions}>
        {status === 'been' ? (
          <Column icon="plus" label="Been again" onPress={c.beenAgain} />
        ) : (
          <Column icon={status === 'want' ? 'bookmark' : 'bookmark-outline'} label={status === 'want' ? 'On your list' : 'Add to list'} active={status === 'want'} onPress={c.toggleList} />
        )}
        <Column icon="send-outline" label="Send" onPress={c.toggleSend} active={c.sending} />
        <Column icon="directions" label="Directions" onPress={c.directions} />
        <Column icon="export-variant" label="Share" onPress={c.share} />
      </View>
      {c.sending && <SendPlace s={s} placeId={placeId} />}
      <SentOut c={c} />
      <GoWith c={c} />

      <PhotoStrip s={s} placeId={placeId} canAdd={!!mine} />

      <Arrived c={c} />
      <SectionLabel>{status === 'been' ? 'Your score' : 'Been? Slide to score it'}</SectionLabel>
      <View style={styles.block}>
        <Rescore c={c} />
      </View>

      <SectionLabel>{status === 'want' ? 'Why you want to go' : 'Your visits'}</SectionLabel>
      <Compose c={c} />
      <Timeline c={c} />

      {c.others.length > 0 && (
        <>
          <SectionLabel>Friends who went</SectionLabel>
          <FriendsWent takes={c.takes()} now={new Date()} inset={16} />
        </>
      )}

      {mine && (
        <View style={styles.justMe}>
          <JustMe value={!!mine.onlyMe} onChange={(v) => api.setOnlyMe(placeId, v)} />
        </View>
      )}

      {f && (f.tags.length > 0 || f.links.length > 0) && (
        <>
          <SectionLabel>About this place</SectionLabel>
          <View style={styles.about}>
            {f.tags.length > 0 && <Text style={[styles.aboutText, { color: p.ink2 }]}>{f.tags.join(' · ')}</Text>}
            <Links links={f.links} />
            {f.credit && <Text style={[styles.credit, { color: p.ink3 }]}>{f.credit}</Text>}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: 18, paddingTop: 2 },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  kind: { flex: 1, fontSize: 13.5, lineHeight: 18, paddingTop: 7 },
  name: { ...fonts.display, fontSize: 30, lineHeight: 34, letterSpacing: -0.8, marginTop: 4 },
  scoreLine: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8 },
  score: { ...fonts.display, fontSize: 44, lineHeight: 48, letterSpacing: -1.8, fontVariant: ['tabular-nums'] },
  scoreSide: { flex: 1, gap: 1 },
  word: { fontSize: 15.5, lineHeight: 20 },
  record: { fontSize: 13, lineHeight: 17 },
  rows: { marginTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  rowLine: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, minHeight: 42, borderBottomWidth: StyleSheet.hairlineWidth },
  rowText: { flex: 1, fontSize: 14.5, lineHeight: 19 },
  actions: { flexDirection: 'row', gap: 6, paddingHorizontal: 16, marginTop: 14 },
  column: { flex: 1, minHeight: 58, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 8, paddingHorizontal: 2 },
  columnLabel: { fontSize: 11.5, lineHeight: 14, textAlign: 'center' },
  block: { paddingHorizontal: 16, marginTop: 4 },
  about: { paddingHorizontal: 16, gap: 8, marginTop: 4 },
  aboutText: { fontSize: 13.5, lineHeight: 18 },
  credit: { fontSize: 11 },
  justMe: { marginTop: 10 },
});
