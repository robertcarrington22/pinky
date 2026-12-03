// DECIDE: the "should we go tonight?" card. It answers, in order: is it open, how far, who
// vouches for it and what they said, who'd come. Her own score steps back to one line.
// Best for places on her list, places a friend sent, and places she's never been.
//
// Why each thing is where it is:
// - Kind and neighborhood above the name, the name wrapping at serif 28: for a place she
//   hasn't been, "what is it and where" is half the decision, so it leads.
// - Her own standing is one line under the name ("8.7 great · 3 visits", or "ON YOUR LIST ·
//   SAVED OCT 3"): if she's been, that settles most of it at a glance; if not, it says why
//   this card is in front of her. The score keeps its temperature and the serif, at 28.
// - One panel holds "can I go right now": hours first and largest (ink when open, gray when
//   closed), distance on the same line, the address under it. These are the facts that rule
//   a place out, so they're together and before any opinion.
// - Directions is the one filled button, full height, inside that panel: when the answer is
//   yes, the next tap is right under the facts that made it yes. The list button sits beside
//   it, outlined: "not tonight, but keep it" is the other outcome of deciding.
// - A friend who sent it comes next, their note set as a quote: a personal "you'd love this"
//   outweighs any score, and she should see whose idea this was before the averages.
// - Friends' takes (face, score chip, their shared words) are above the fold of the full
//   sheet, not at the bottom: people she trusts are the review system here.
// - "On Priya's list too · Go with Priya" follows the takes: once she's leaning yes, who to go
//   with is the next thought.
// - What she said last time is two lines, labelled "Last time": enough to remember the order
//   ("get the cacio e pepe"), with the rest in her visits below.
// - The slider sits lower, labelled "Been? Slide to score it": on this card scoring is what
//   happens after the decision, so it shouldn't be the first control under her thumb.
// - Send and Share are quiet pills after the slider: deciding is often a group chat away,
//   but they're secondary to going.
// - Motion: the panel and the takes fade up in reading order, 60 ms apart, once.
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { Avatar } from '@/components/Avatar';
import { CloseButton } from '@/components/CloseButton';
import { Icon, type IconName } from '@/components/Glyph';
import { Postmark, Quote } from '@/components/Signature';
import { Text } from '@/components/Text';
import { api } from '@/data/store';
import { useMyLocation } from '@/features/location/useMyLocation';
import { FriendsWent } from '@/features/place/FriendsWent';
import { JustMe } from '@/features/place/JustMe';
import { shortDate } from '@/lib/dates';
import { distanceM } from '@/lib/geo';
import { heatText } from '@/lib/heat';
import { formatMiles } from '@/lib/list';
import { fonts, radius, usePalette } from '@/theme';

import { SectionLabel } from '../../sheet/ui';
import { PhotoStrip } from '../PhotoStrip';
import { SendPlace } from '../SendPlace';
import type { CardProps } from './index';
import { Arrived, Compose, GoWith, Links, Rescore, SentOut, Timeline, facts, useCard } from './shared';

function Pill({ icon, label, onPress, active }: { icon: IconName; label: string; onPress: () => void; active?: boolean }) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.pill, active ? { backgroundColor: p.ink } : { borderColor: p.hairline, borderWidth: StyleSheet.hairlineWidth }, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Icon name={icon} size={16} color={active ? p.bg : p.ink} />
      <Text style={[styles.pillText, { color: active ? p.bg : p.ink }]}>{label}</Text>
    </Pressable>
  );
}

export function DecideCard({ s, placeId, onClose }: CardProps) {
  const p = usePalette();
  const c = useCard(s, placeId);
  // Only if she's already allowed location (this never prompts): how far it is from her.
  const loc = useMyLocation();
  if (!c) return null;
  const { place, mine, status, score, sentBy } = c;
  const f = facts(c.details);
  const takes = c.others.length > 0 ? c.takes() : [];
  const last = c.thoughts.find((t) => t.body.trim().length > 0);
  const away = loc.status === 'granted' && loc.here ? formatMiles(distanceM(loc.here, place.coord)) : null;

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
        {status === 'been' ? (
          <View style={styles.hers} accessible accessibilityLabel={`Your score: ${c.scoreText}, ${c.scoreWord}. ${c.record}`}>
            <Text style={[styles.score, { color: score !== null ? heatText(score, p.bg, p.ink) : p.ink3 }]}>{c.scoreText}</Text>
            <Text style={[styles.hersText, { color: p.ink2 }]}>
              {c.scoreWord} · {c.record}
            </Text>
          </View>
        ) : (
          <View style={styles.mark}>
            <Postmark>{status === 'want' ? `On your list${mine?.listedOn ? ` · saved ${shortDate(mine.listedOn)}` : ''}` : c.record}</Postmark>
          </View>
        )}
      </View>

      {/* Can I go right now: open, how far, where. Then the tap that goes. */}
      <Animated.View entering={FadeInDown.delay(60).duration(280)} style={[styles.now, { backgroundColor: p.fill }]}>
        {(f?.hours || away) && (
          <View style={styles.nowTop}>
            {f?.hours ? <Text style={[styles.hours, { color: f.open ? p.ink : p.ink2 }]}>{f.hours}</Text> : <View style={{ flex: 1 }} />}
            {away && <Text style={[styles.away, { color: p.ink2 }]}>{away}</Text>}
          </View>
        )}
        {place.address ? <Text style={[styles.nowText, { color: p.ink2 }]}>{place.address}</Text> : null}
        {f && f.tags.length > 0 && <Text style={[styles.nowText, { color: p.ink2 }]}>{f.tags.join(' · ')}</Text>}
        <View style={styles.nowButtons}>
          <Pressable onPress={c.directions} accessibilityRole="button" style={({ pressed }) => [styles.big, { backgroundColor: p.ink, opacity: pressed ? 0.7 : 1 }]}>
            <Icon name="directions" size={18} color={p.bg} />
            <Text style={[styles.bigText, { color: p.bg }]} numberOfLines={1}>
              Directions
            </Text>
          </Pressable>
          {status === 'been' ? (
            <Pressable onPress={c.beenAgain} accessibilityRole="button" style={({ pressed }) => [styles.big, { borderColor: p.ink3, borderWidth: StyleSheet.hairlineWidth, opacity: pressed ? 0.6 : 1 }]}>
              <Icon name="plus" size={18} color={p.ink} />
              <Text style={[styles.bigText, { color: p.ink }]} numberOfLines={1}>
                Been again
              </Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={c.toggleList}
              accessibilityRole="button"
              accessibilityLabel={status === 'want' ? 'On your list. Tap to take it off.' : 'Add to your list'}
              style={({ pressed }) => [styles.big, { borderColor: p.ink3, borderWidth: StyleSheet.hairlineWidth, opacity: pressed ? 0.6 : 1 }]}
            >
              <Icon name={status === 'want' ? 'bookmark' : 'bookmark-outline'} size={18} color={p.ink} />
              <Text style={[styles.bigText, { color: p.ink }]} numberOfLines={1}>
                {status === 'want' ? 'On your list' : 'Add to list'}
              </Text>
            </Pressable>
          )}
        </View>
      </Animated.View>

      {sentBy && (
        <Animated.View entering={FadeInDown.delay(120).duration(280)} style={styles.sent}>
          <View style={styles.sentHead}>
            <Avatar person={sentBy.other} size={28} />
            <Text style={[styles.sentName, { color: p.ink }]}>{sentBy.other.name} sent you this</Text>
          </View>
          {sentBy.message ? <Quote style={styles.sentWords}>{sentBy.message}</Quote> : null}
        </Animated.View>
      )}

      {takes.length > 0 && (
        <Animated.View entering={FadeInDown.delay(120).duration(280)}>
          <SectionLabel>What friends thought</SectionLabel>
          <View style={styles.takes}>
            <FriendsWent takes={takes} now={new Date()} inset={16} />
          </View>
        </Animated.View>
      )}
      <GoWith c={c} />

      {last && (
        <>
          <SectionLabel>{status === 'want' ? 'Why you saved it' : 'Last time'}</SectionLabel>
          <View style={styles.last}>
            <Quote style={styles.lastWords} lines={2}>
              {last.body.trim()}
            </Quote>
            <Postmark>{shortDate(last.visitedOn)}</Postmark>
          </View>
        </>
      )}

      <Arrived c={c} />
      <SectionLabel>{status === 'been' ? 'Your score' : 'Been? Slide to score it'}</SectionLabel>
      <View style={styles.block}>
        <Rescore c={c} />
      </View>

      <View style={styles.actions}>
        <Pill icon="send-outline" label="Send to a friend" onPress={c.toggleSend} active={c.sending} />
        <Pill icon="export-variant" label="Share" onPress={c.share} />
      </View>
      {c.sending && <SendPlace s={s} placeId={placeId} />}
      <SentOut c={c} />

      <PhotoStrip s={s} placeId={placeId} canAdd={!!mine} />

      <SectionLabel>{status === 'want' ? 'Notes for when you go' : 'Your visits'}</SectionLabel>
      <Compose c={c} />
      <Timeline c={c} />

      {mine && (
        <View style={styles.justMe}>
          <JustMe value={!!mine.onlyMe} onChange={(v) => api.setOnlyMe(placeId, v)} />
        </View>
      )}

      {f && (f.links.length > 0 || f.credit) && (
        <View style={styles.foot}>
          <Links links={f.links} />
          {f.credit && <Text style={[styles.credit, { color: p.ink3 }]}>{f.credit}</Text>}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: 18, paddingTop: 2 },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  kind: { flex: 1, fontSize: 13.5, lineHeight: 18, paddingTop: 7 },
  name: { ...fonts.display, fontSize: 28, lineHeight: 32, letterSpacing: -0.7, marginTop: 4 },
  hers: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  score: { ...fonts.display, fontSize: 28, lineHeight: 34, letterSpacing: -0.9, fontVariant: ['tabular-nums'] },
  hersText: { flex: 1, fontSize: 14, lineHeight: 19 },
  mark: { marginTop: 8 },
  now: { marginHorizontal: 16, marginTop: 12, padding: 14, borderRadius: radius.md, gap: 4 },
  nowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  hours: { flex: 1, fontSize: 17, lineHeight: 22 },
  away: { fontSize: 14, lineHeight: 22 },
  nowText: { fontSize: 14, lineHeight: 19 },
  nowButtons: { flexDirection: 'row', gap: 8, marginTop: 10 },
  big: { flex: 1, height: 44, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 8 },
  bigText: { fontSize: 14.5, flexShrink: 1 },
  sent: { paddingHorizontal: 16, marginTop: 16, gap: 6 },
  sentHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sentName: { flex: 1, fontSize: 15.5, lineHeight: 20 },
  sentWords: { fontSize: 19, lineHeight: 26, paddingLeft: 38 },
  takes: { marginTop: 6 },
  last: { paddingHorizontal: 16, gap: 6, marginTop: 2 },
  lastWords: { fontSize: 17, lineHeight: 24 },
  block: { paddingHorizontal: 16, marginTop: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, marginTop: 14 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, borderRadius: radius.pill },
  pillText: { fontSize: 14 },
  foot: { paddingHorizontal: 16, gap: 8, marginTop: 8 },
  credit: { fontSize: 11 },
  justMe: { marginTop: 10 },
});
