// DIARY: the "what did I think?" card. Her latest words are the headline, the box to add
// today's is right under them, and the score is one quiet line she can open to change.
// Best right after a visit (add a note) and when she's telling a friend about a place.
//
// Why each thing is where it is:
// - Her record ("3 VISITS · SINCE OCT 3") is the first line, as a postmark: before anything
//   else the card says "this one is yours, and since when". That's the newcomer's pride.
// - The name is smaller here (serif 26) and wraps: she opened her own place, she knows its
//   name. It's a title for the page, not the news. Smaller also means long names take two
//   short lines, not three tall ones.
// - Kind, neighborhood on one small line under the name: enough to tell two places with
//   similar names apart, then out of the way.
// - Her newest thought is the biggest text on the card (serif 22): docs/DESIGN.md §11 says
//   "the score is the summary, the thought is the memory". "Get the cacio e pepe, sit at the
//   bar" is what she needs standing outside, more than "8.7".
// - It shows five lines, then "More": a long note shouldn't push the compose box off the half
//   sheet, but her words are never cut for good.
// - Its date and the share toggle sit right under it: "when did I say that" and "can friends
//   see it" are the two questions about a note, answered where the note is.
// - Not been yet and no note of her own: the note a friend sent with it (or a friend's shared
//   note) leads instead, with their face. On her list, the reason she saved it is usually
//   someone else's words.
// - Until she's been there is no number, only "Been? Slide to score it." over the slider: an
//   empty dash says nothing, a sentence says what to do.
// - The score is one row under the words (serif 30 in its temperature, its word beside it):
//   still a glance away, but it reads as the summary of what's above it.
// - The slider is folded behind that row ("Change") once a place has a score: rescoring is
//   rare, and an always-live slider under a scrolling thumb is how scores change by accident.
//   Unscored and list places open with the slider showing, because scoring is the job then.
// - The compose box comes straight after, inside the first half sheet: the most common thing
//   she does on her own place after a visit is add a line, so it needs no scrolling.
// - Actions are small outlined pills that wrap, below the writing: this card is for reading
//   and writing; going somewhere is second here, and wrapped pills never clip at 320.
// - Hours, address and links are grouped lower as "Before you go": she's been, so they're
//   reference. The address row is still the Directions tap.
// - Motion: her words fade up after the name (the page "turns to" the entry); the slider
//   unfolds with the same fade. Nothing loops or bounces.
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { Avatar } from '@/components/Avatar';
import { CloseButton } from '@/components/CloseButton';
import { Icon, type IconName } from '@/components/Glyph';
import { Postmark, Quote, ScoreChip } from '@/components/Signature';
import { Text } from '@/components/Text';
import { api } from '@/data/store';
import { FriendsWent } from '@/features/place/FriendsWent';
import { JustMe } from '@/features/place/JustMe';
import { shortDate } from '@/lib/dates';
import { heatText } from '@/lib/heat';
import { fonts, radius, usePalette } from '@/theme';

import { SectionLabel } from '../../sheet/ui';
import { PhotoStrip } from '../PhotoStrip';
import { SendPlace } from '../SendPlace';
import type { CardProps } from './index';
import { Arrived, Compose, GoWith, Links, Rescore, SentOut, ShareToggle, Timeline, facts, useCard } from './shared';

function Pill({ icon, label, onPress, active, iconOnly }: { icon: IconName; label: string; onPress: () => void; active?: boolean; iconOnly?: boolean }) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.pill, iconOnly && styles.pillRound, active ? { backgroundColor: p.ink } : { borderColor: p.hairline, borderWidth: StyleSheet.hairlineWidth }, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Icon name={icon} size={16} color={active ? p.bg : p.ink} />
      {!iconOnly && <Text style={[styles.pillText, { color: active ? p.bg : p.ink }]}>{label}</Text>}
    </Pressable>
  );
}

export function DiaryCard({ s, placeId, onClose }: CardProps) {
  const p = usePalette();
  const c = useCard(s, placeId);
  const [more, setMore] = useState(false);
  const [sliding, setSliding] = useState(false);
  if (!c) return null;
  const { place, mine, status, score, sentBy } = c;
  const f = facts(c.details);
  // Her newest visit that has words; a photo-only visit stays in the photos and the list below.
  const lead = c.thoughts.find((t) => t.body.trim().length > 0);
  // Not hers yet (or only on her list) and nothing written: the best friend's shared note leads.
  const takes = c.others.length > 0 ? c.takes() : [];
  const friendLead = !lead && status !== 'been' ? takes.find((t) => t.notes.some((n) => n.body)) : undefined;
  const friendNote = friendLead?.notes.find((n) => n.body);
  // A friend sent it with a note and she hasn't written her own: their note is the reason, so it leads.
  const sentLead = !lead && status !== 'been' && !!sentBy?.message;
  const scored = status === 'been' && c.saved !== null;
  const showSlider = !scored || sliding || c.was !== null;

  return (
    <View>
      <View style={styles.head}>
        <View style={styles.top}>
          <View style={styles.topMark}>
            <Postmark>{c.record}</Postmark>
          </View>
          <CloseButton onPress={onClose} />
        </View>
        <Animated.Text entering={FadeInDown.duration(280)} style={[styles.name, { color: p.ink }]}>
          {place.name}
        </Animated.Text>
        <Text style={[styles.kind, { color: p.ink2 }]}>{c.kindLine}</Text>

        {lead && (
          <Animated.View entering={FadeInDown.delay(80).duration(320)} style={styles.lead}>
            <Pressable onPress={() => setMore((v) => !v)} accessibilityRole="button" accessibilityLabel={`Your latest thought: ${lead.body}`}>
              <Quote style={styles.words} lines={more ? undefined : 5}>
                {lead.body.trim()}
              </Quote>
            </Pressable>
            <View style={styles.leadFoot}>
              <Postmark>{shortDate(lead.visitedOn)}</Postmark>
              <ShareToggle c={c} id={lead.id} shared={lead.shared} />
              <View style={{ flex: 1 }} />
              {lead.body.length > 150 && (
                <Pressable onPress={() => setMore((v) => !v)} hitSlop={10} accessibilityRole="button">
                  <Text style={[styles.small, { color: p.ink2, textDecorationLine: 'underline' }]}>{more ? 'Less' : 'More'}</Text>
                </Pressable>
              )}
            </View>
          </Animated.View>
        )}
        {sentLead && sentBy ? (
          <Animated.View entering={FadeInDown.delay(80).duration(320)} style={styles.lead}>
            <Quote style={styles.friendWords} lines={5}>
              {sentBy.message}
            </Quote>
            <View style={styles.leadFoot}>
              <Avatar person={sentBy.other} size={22} glow={false} />
              <Text style={[styles.small, { color: p.ink2, flexShrink: 1 }]}>{sentBy.other.name} sent you this</Text>
            </View>
          </Animated.View>
        ) : friendLead && friendNote ? (
          <Animated.View entering={FadeInDown.delay(80).duration(320)} style={styles.lead}>
            <Quote style={styles.friendWords} lines={5}>
              {friendNote.body}
            </Quote>
            <View style={styles.leadFoot}>
              <Avatar person={friendLead.person} size={22} glow={false} />
              <Text style={[styles.small, { color: p.ink2, flexShrink: 1 }]}>{friendLead.person.name} gave it</Text>
              <ScoreChip score={friendLead.score} size="sm" />
            </View>
          </Animated.View>
        ) : null}
        {sentBy && !sentLead && (
          <View style={styles.sentBy}>
            <Avatar person={sentBy.other} size={22} glow={false} />
            <Text style={[styles.small, { color: p.ink2, flex: 1 }]}>
              {sentBy.other.name} sent you this{sentBy.message ? `: “${sentBy.message}”` : '.'}
            </Text>
          </View>
        )}

        {/* The score: the summary of the words above. Tap to change it. */}
        <Pressable
          onPress={() => scored && setSliding((v) => !v)}
          disabled={!scored}
          accessibilityRole={scored ? 'button' : 'text'}
          accessibilityLabel={`Your score: ${c.scoreText}, ${c.scoreWord}${scored ? '. Tap to change it.' : ''}`}
          style={[styles.scoreRow, { borderTopColor: p.hairline }]}
        >
          {/* No number until she's been: the row just says what the slider under it is for. */}
          {(score !== null || status === 'been') && <Text style={[styles.score, { color: score !== null ? heatText(score, p.bg, p.ink) : p.ink3 }]}>{c.scoreText}</Text>}
          <Text style={[styles.word, { color: score !== null || status === 'been' ? p.ink : p.ink2 }]}>
            {score !== null || status === 'been' ? c.scoreWord : status === 'want' ? 'On your list. Slide when you’ve been.' : 'Been? Slide to score it.'}
          </Text>
          {scored && (
            <View style={styles.change}>
              <Text style={[styles.small, { color: p.ink2 }]}>{showSlider ? 'Done' : 'Change'}</Text>
              <Icon name={showSlider ? 'chevron-up' : 'chevron-down'} size={18} color={p.ink2} />
            </View>
          )}
        </Pressable>
      </View>

      <Arrived c={c} />
      {showSlider && (
        <Animated.View entering={FadeInDown.duration(220)} style={styles.block}>
          <Rescore c={c} />
        </Animated.View>
      )}

      <View style={styles.composeWrap}>
        <Compose c={c} />
      </View>

      <View style={styles.actions}>
        {status === 'been' ? (
          <Pill icon="plus" label="Been again" onPress={c.beenAgain} />
        ) : (
          <Pill icon={status === 'want' ? 'bookmark' : 'bookmark-outline'} label={status === 'want' ? 'On your list' : 'Add to your list'} active={status === 'want'} onPress={c.toggleList} />
        )}
        <Pill icon="send-outline" label="Send" onPress={c.toggleSend} active={c.sending} />
        <Pill icon="directions" label="Directions" onPress={c.directions} />
        <Pill icon="export-variant" label="Share" onPress={c.share} iconOnly />
      </View>
      {c.sending && <SendPlace s={s} placeId={placeId} />}
      <SentOut c={c} />
      <GoWith c={c} />

      <PhotoStrip s={s} placeId={placeId} canAdd={!!mine} />

      {c.thoughts.filter((t) => t.id !== lead?.id).length > 0 && (
        <>
          <SectionLabel>{status === 'want' ? 'Why you want to go' : lead ? 'Earlier visits' : 'Your visits'}</SectionLabel>
          <Timeline c={c} omit={lead?.id} />
        </>
      )}

      {(f?.hours || place.address || (f && (f.tags.length > 0 || f.links.length > 0))) && (
        <>
          <SectionLabel>Before you go</SectionLabel>
          <View style={styles.before}>
            {f?.hours && <Text style={[styles.beforeText, { color: f.open ? p.ink : p.ink2 }]}>{f.hours}</Text>}
            {place.address ? (
              <Pressable onPress={c.directions} accessibilityRole="button" accessibilityLabel={`Directions to ${place.address}`} style={styles.addressRow}>
                <Text style={[styles.beforeText, { color: p.ink, flex: 1 }]}>{place.address}</Text>
                <Icon name="chevron-right" size={18} color={p.ink3} />
              </Pressable>
            ) : null}
            {f && f.tags.length > 0 && <Text style={[styles.small, { color: p.ink2 }]}>{f.tags.join(' · ')}</Text>}
            {f && <Links links={f.links} />}
            {f?.credit && <Text style={[styles.credit, { color: p.ink3 }]}>{f.credit}</Text>}
          </View>
        </>
      )}

      {takes.length > 0 && (
        <>
          <SectionLabel>Friends who went</SectionLabel>
          <FriendsWent takes={takes} now={new Date()} inset={16} />
        </>
      )}

      {mine && (
        <View style={styles.justMe}>
          <JustMe value={!!mine.onlyMe} onChange={(v) => api.setOnlyMe(placeId, v)} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: 18, paddingTop: 2 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  topMark: { flex: 1 },
  name: { ...fonts.display, fontSize: 26, lineHeight: 30, letterSpacing: -0.6, marginTop: 6 },
  kind: { fontSize: 13.5, lineHeight: 18, marginTop: 3 },
  lead: { marginTop: 14 },
  words: { fontSize: 22, lineHeight: 30, letterSpacing: -0.2 },
  friendWords: { fontSize: 19, lineHeight: 26 },
  leadFoot: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, minHeight: 22 },
  small: { fontSize: 13.5, lineHeight: 18 },
  sentBy: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 12 },
  scoreRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, minHeight: 48 },
  score: { ...fonts.display, fontSize: 30, lineHeight: 36, letterSpacing: -1, fontVariant: ['tabular-nums'] },
  word: { flex: 1, fontSize: 15, lineHeight: 20 },
  change: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  block: { paddingHorizontal: 16, marginTop: 2 },
  composeWrap: { marginTop: 10 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, marginTop: 12 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, borderRadius: radius.pill },
  pillText: { fontSize: 14 },
  pillRound: { width: 34, paddingHorizontal: 0, justifyContent: 'center' },
  before: { paddingHorizontal: 16, gap: 8, marginTop: 4 },
  beforeText: { fontSize: 14.5, lineHeight: 19 },
  addressRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  credit: { fontSize: 11 },
  justMe: { marginTop: 10 },
});
