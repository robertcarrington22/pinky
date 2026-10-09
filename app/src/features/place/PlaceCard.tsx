// The place card: the name and your score as the headline (the score in its temperature),
// how many times you've been, three plain actions, then your visits as dated quotes and
// the friends who went. No washes or badges: your words and your score carry it.
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Linking, Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { Avatar } from '@/components/Avatar';
import { Icon, type IconName } from '@/components/Glyph';
import { Postmark, Quote, ScoreChip } from '@/components/Signature';
import { SheetInput } from '@/components/SheetInput';
import { ScoreRow } from '@/components/ScoreRow';
import { api, type State } from '@/data/store';
import { shortDate } from '@/lib/dates';
import { heat } from '@/lib/heat';
import { neighborhoodById } from '@/lib/neighborhoods';
import { scoreWord } from '@/lib/score';
import { kindLabel } from '@/lib/kinds';
import { categoryLabel, fonts, radius, usePalette } from '@/theme';

import { SectionLabel } from '../sheet/ui';

const success = () => {
  if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
};

/** A plain pill: icon and word. `active` fills it in ink. */
function Action({ icon, label, onPress, active }: { icon: IconName; label: string; onPress: () => void; active?: boolean }) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.action,
        active ? { backgroundColor: p.ink } : { borderColor: p.hairline, borderWidth: StyleSheet.hairlineWidth },
        { opacity: pressed ? 0.6 : 1 },
      ]}
    >
      <Icon name={icon} size={17} color={active ? p.bg : p.ink} />
      <Text style={[styles.actionLabel, { color: active ? p.bg : p.ink }]}>{label}</Text>
    </Pressable>
  );
}

export function PlaceCard({ s, placeId, onClose }: { s: State; placeId: string; onClose: () => void }) {
  const p = usePalette();
  const [draft, setDraft] = useState('');
  const place = s.places.get(placeId);
  if (!place) return null;
  const mine = s.visits.find((v) => v.userId === s.meId && v.placeId === placeId);
  const thoughts = s.thoughts
    .filter((t) => t.placeId === placeId && t.userId === s.meId)
    .sort((a, b) => b.visitedOn.localeCompare(a.visitedOn));
  const others = s.visits.filter((v) => v.placeId === placeId && v.userId !== s.meId && v.status === 'been');
  const hood = neighborhoodById(place.neighborhoodId);
  const score = mine?.status === 'been' ? mine.score : null;
  const h = score !== null ? heat(score) : null;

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
      message: score !== null ? `${place.name}: ${score}/10, ${scoreWord(score)}. ${hood?.name ?? ''}` : `${place.name}, ${hood?.name ?? 'NYC'}`,
    }).catch(() => undefined);

  return (
    <View>
      <View style={styles.head}>
        <View style={styles.headTop}>
          <Text style={[styles.kind, { color: p.ink2 }]} numberOfLines={1}>
            {kindLabel(place.kind, place.category, categoryLabel)}
            {hood ? ` · ${hood.name}` : ''}
          </Text>
          <Pressable onPress={onClose} hitSlop={12} style={[styles.close, { backgroundColor: p.fill }]} accessibilityLabel="Close">
            <Icon name="close" size={17} color={p.ink2} />
          </Pressable>
        </View>
        <View style={styles.titleRow}>
          <View style={{ flex: 1 }}>
            <Animated.Text entering={FadeInDown.duration(300)} style={[styles.name, { color: p.ink }]} numberOfLines={3}>
              {place.name}
            </Animated.Text>
            {place.address ? <Text style={[styles.address, { color: p.ink3 }]}>{place.address}</Text> : null}
          </View>
          {/* The score is the headline: large, light, in its temperature, with its word. */}
          <View style={styles.scoreCol}>
            <Text style={[styles.bigScore, { color: h ? (score! >= 6 || score === 4 ? h.fill : h.edge) : p.ink3 }]}>
              {score !== null ? score : mine?.status === 'been' ? '?' : '–'}
            </Text>
            <Text style={[styles.word, { color: p.ink2 }]} numberOfLines={1}>
              {score !== null ? scoreWord(score) : mine?.status === 'want' ? 'on your list' : mine ? 'how was it?' : 'not yours yet'}
            </Text>
          </View>
        </View>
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
      </View>

      {mine?.status === 'been' && mine.score === null && (
        <View style={[styles.arrived, { backgroundColor: p.accent + '18', borderColor: p.accent }]}>
          <Icon name="map-marker-check" size={20} color={p.accent} />
          <Text style={[styles.arrivedText, { color: p.ink }]}>
            You were here{mine.firstVisitedOn ? ` ${shortDate(mine.firstVisitedOn)}` : ''}. How was it?
          </Text>
        </View>
      )}

      <View style={styles.block}>
        <ScoreRow
          compact
          value={mine?.status === 'been' ? (mine.score ?? undefined) : mine?.status === 'want' ? null : undefined}
          allowNotYet={mine?.status !== 'been'}
          onChange={(v) => {
            if (v === null) api.wantToGo(placeId);
            else api.rescore(placeId, v);
          }}
        />
      </View>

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
            label={mine?.status === 'want' ? 'On your list' : 'Save'}
            active={mine?.status === 'want'}
            onPress={() => (mine?.status === 'want' ? api.removePlace(placeId) : api.wantToGo(placeId))}
          />
        )}
        <Action icon="directions" label="Directions" onPress={directions} />
        <Action icon="export-variant" label="Share" onPress={share} />
      </View>

      <SectionLabel>Comments</SectionLabel>
      <View style={[styles.compose, { backgroundColor: p.fill }]}>
        <SheetInput
          value={draft}
          onChangeText={setDraft}
          placeholder={thoughts.length ? 'Add a comment…' : 'What did you think?'}
          placeholderTextColor={p.ink3}
          style={[styles.input, { color: p.ink }]}
          multiline
          maxLength={500}
        />
        {draft.trim().length > 0 && (
          <Pressable
            onPress={() => {
              api.addThought(placeId, draft);
              setDraft('');
              success();
            }}
            style={[styles.send, { backgroundColor: p.accent }]}
            accessibilityLabel="Save comment"
          >
            <Icon name="arrow-up" size={18} color={p.accentInk} />
          </Pressable>
        )}
      </View>
      <View style={styles.timeline}>
        {thoughts.map((t, i) => (
          <Animated.View key={t.id} entering={FadeInDown.delay(50 * i).duration(260)} style={[styles.thought, { borderBottomColor: p.hairline }]}>
            <View style={styles.thoughtHead}>
              <Postmark>{shortDate(t.visitedOn)}</Postmark>
              <Pressable
                onPress={() => api.toggleThoughtShared(t.id)}
                hitSlop={10}
                accessibilityLabel={t.shared ? 'Shared with friends. Tap to make private.' : 'Private. Tap to share with friends.'}
              >
                <Icon name={t.shared ? 'account-multiple' : 'lock'} size={14} color={t.shared ? p.accent : p.ink3} />
              </Pressable>
            </View>
            <Quote style={styles.body}>{t.body}</Quote>
          </Animated.View>
        ))}
      </View>

      {others.length > 0 && (
        <>
          <SectionLabel>Friends who went</SectionLabel>
          <View style={styles.friends}>
            {others.map((v) => {
              const person = s.people.find((x) => x.id === v.userId);
              if (!person) return null;
              return (
                <View key={v.userId} style={styles.friend}>
                  <Avatar person={person} size={30} />
                  <Text style={[styles.friendName, { color: p.ink }]}>{person.name}</Text>
                  <ScoreChip score={v.score} size="sm" />
                </View>
              );
            })}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: 18, paddingTop: 2 },
  headTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  kind: { flex: 1, fontSize: 14, fontWeight: '500' },
  close: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 6 },
  name: { ...fonts.display, fontSize: 34, lineHeight: 38, letterSpacing: -1.2 },
  address: { fontSize: 14, marginTop: 4 },
  scoreCol: { alignItems: 'flex-end', marginTop: -6 },
  bigScore: { ...fonts.display, fontSize: 64, lineHeight: 66, letterSpacing: -3 },
  word: { fontSize: 13.5, fontWeight: '500', marginTop: -2 },
  visits: { marginTop: 10, marginBottom: 2 },
  block: { paddingHorizontal: 16, marginTop: 10 },
  arrived: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginTop: 10, padding: 12, borderRadius: radius.md, borderWidth: 1.5 },
  arrivedText: { flex: 1, fontSize: 15.5, fontWeight: '600' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, marginTop: 16 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 13, borderRadius: radius.pill },
  actionLabel: { fontSize: 14.5, fontWeight: '600' },
  compose: {
    marginHorizontal: 16,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 6,
    minHeight: 46,
  },
  input: { flex: 1, fontSize: 16, paddingVertical: 6, maxHeight: 120 },
  send: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  timeline: { paddingHorizontal: 18, marginTop: 8 },
  thought: { paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  thoughtHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  body: { marginTop: 6, fontSize: 17, lineHeight: 24 },
  friends: { paddingHorizontal: 16, gap: 10 },
  friend: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  friendName: { flex: 1, fontSize: 15.5, fontWeight: '500' },
});
