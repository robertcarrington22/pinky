// The place card, as a magazine page: the top washes in the place's temperature,
// your score is the headline, then actions, your comments as a dated timeline, and
// who else went.
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Linking, Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { Avatar } from '@/components/Avatar';
import { CategoryGlyph, Icon, type IconName } from '@/components/Glyph';
import { SheetInput } from '@/components/SheetInput';
import { ScoreRow } from '@/components/ScoreRow';
import { api, type State } from '@/data/store';
import { shortDate } from '@/lib/dates';
import { heat } from '@/lib/heat';
import { neighborhoodById } from '@/lib/neighborhoods';
import { scoreWord } from '@/lib/score';
import { kindLabel } from '@/lib/kinds';
import { categoryColor, categoryLabel, fonts, radius, usePalette } from '@/theme';

import { SectionLabel } from '../sheet/ui';

const success = () => {
  if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
};

function Action({ icon, label, onPress, active }: { icon: IconName; label: string; onPress: () => void; active?: boolean }) {
  const p = usePalette();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.action, { transform: [{ scale: pressed ? 0.94 : 1 }] }]}>
      <View style={[styles.actionCircle, { backgroundColor: active ? p.ink : p.glassStrong, borderColor: p.hairline }]}>
        <Icon name={icon} size={22} color={active ? p.bg : p.ink} />
      </View>
      <Text style={[styles.actionLabel, { color: p.ink2 }]}>{label}</Text>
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
  const cat = categoryColor[place.category];
  const score = mine?.status === 'been' ? mine.score : null;
  const h = score !== null ? heat(score) : null;
  // The wash: your temperature if you've scored it, the category color otherwise.
  const wash = h?.fill ?? cat;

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
      {/* Hero */}
      <View style={styles.hero}>
        <LinearGradient
          colors={[wash + (p.scheme === 'dark' ? '66' : '55'), wash + '18', 'transparent']}
          locations={[0, 0.55, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <View style={styles.heroTop}>
          <View style={[styles.kicker, { backgroundColor: p.glassStrong }]}>
            <View style={[styles.kickerDot, { backgroundColor: cat }]}>
              <CategoryGlyph category={place.category} kind={place.kind} size={12} color="#FFFFFF" />
            </View>
            <Text style={[styles.kickerText, { color: p.ink }]} numberOfLines={1}>
              {kindLabel(place.kind, place.category, categoryLabel)}
              {hood ? ` · ${hood.name}` : ''}
            </Text>
          </View>
          <Pressable onPress={onClose} hitSlop={12} style={[styles.close, { backgroundColor: p.glassStrong }]} accessibilityLabel="Close">
            <Icon name="close" size={18} color={p.ink} />
          </Pressable>
        </View>

        <View style={styles.titleRow}>
          <View style={{ flex: 1 }}>
            <Animated.Text entering={FadeInDown.duration(320)} style={[styles.name, { color: p.ink }]} numberOfLines={3}>
              {place.name}
            </Animated.Text>
            {place.address ? <Text style={[styles.address, { color: p.ink2 }]}>{place.address}</Text> : null}
          </View>
          {/* The score is the headline: big, in its temperature, with its word. */}
          <Animated.View entering={FadeInDown.delay(80).duration(360)} style={styles.scoreCol}>
            <Text style={[styles.bigScore, { color: h ? (score! >= 6 || score === 4 ? h.fill : h.edge) : p.ink3 }]}>
              {score !== null ? score : mine?.status === 'want' ? '–' : mine ? '?' : '–'}
            </Text>
            <Text style={[styles.word, { color: p.ink }]} numberOfLines={1}>
              {score !== null ? scoreWord(score) : mine?.status === 'want' ? 'on your list' : mine ? 'how was it?' : 'not yours yet'}
            </Text>
          </Animated.View>
        </View>
        <Text style={[styles.visits, { color: p.ink2 }]}>
          {mine?.status === 'been'
            ? `${mine.visitCount > 1 ? `Been ${mine.visitCount} times` : 'Been once'}${mine.firstVisitedOn ? ` · since ${shortDate(mine.firstVisitedOn)}` : ''}`
            : mine?.status === 'want' && mine.listedOn
              ? `Saved ${shortDate(mine.listedOn)}`
              : others.length
                ? `${others.length} friend${others.length > 1 ? 's' : ''} went`
                : ''}
        </Text>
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
      <View style={[styles.compose, { backgroundColor: p.fill, borderColor: p.hairline }]}>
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
          <Animated.View key={t.id} entering={FadeInDown.delay(60 * i).duration(280)} style={styles.thought}>
            <View style={styles.rail}>
              <View style={[styles.dot, { backgroundColor: i === 0 ? wash : p.ink3 }]} />
              {i < thoughts.length - 1 && <View style={[styles.line, { backgroundColor: p.hairline }]} />}
            </View>
            <View style={{ flex: 1, paddingBottom: 14 }}>
              <View style={styles.thoughtHead}>
                <Text style={[styles.date, { color: p.ink3 }]}>{shortDate(t.visitedOn).toUpperCase()}</Text>
                <Pressable
                  onPress={() => api.toggleThoughtShared(t.id)}
                  hitSlop={10}
                  accessibilityLabel={t.shared ? 'Shared with friends. Tap to make private.' : 'Private. Tap to share with friends.'}
                >
                  <Icon name={t.shared ? 'account-multiple' : 'lock'} size={14} color={t.shared ? p.accent : p.ink3} />
                </Pressable>
              </View>
              <Text style={[styles.body, { color: p.ink }]}>{t.body}</Text>
            </View>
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
              const fh = v.score !== null ? heat(v.score) : null;
              return (
                <View key={v.userId} style={styles.friend}>
                  <Avatar person={person} size={38} />
                  <View style={[styles.friendScore, { backgroundColor: fh?.fill ?? p.fill }]}>
                    <Text style={[styles.friendScoreText, { color: fh?.ink ?? p.ink }]}>{v.score ?? '?'}</Text>
                  </View>
                  <Text style={[styles.friendName, { color: p.ink2 }]}>{person.name}</Text>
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
  hero: { paddingHorizontal: 18, paddingTop: 4, paddingBottom: 4, overflow: 'hidden' },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  kicker: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 30, paddingLeft: 4, paddingRight: 12, borderRadius: radius.pill, flexShrink: 1 },
  kickerDot: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  kickerText: { fontSize: 13, fontWeight: '800', letterSpacing: 0.2 },
  close: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 12 },
  name: { fontFamily: fonts.display, fontSize: 34, lineHeight: 37, letterSpacing: -1.1 },
  scoreCol: { alignItems: 'flex-end', marginTop: -10 },
  address: { fontSize: 14, marginTop: 4 },
  bigScore: { fontFamily: fonts.display, fontSize: 84, lineHeight: 88, letterSpacing: -4 },
  word: { fontFamily: fonts.displayBold, fontSize: 15, letterSpacing: -0.2, marginTop: -6 },
  visits: { marginTop: 6, marginBottom: 6, fontSize: 13.5 },
  block: { paddingHorizontal: 16, marginTop: 6 },
  arrived: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginTop: 10, padding: 12, borderRadius: radius.md, borderWidth: 1.5 },
  arrivedText: { flex: 1, fontSize: 15.5, fontWeight: '700' },
  actions: { flexDirection: 'row', justifyContent: 'space-around', paddingHorizontal: 24, marginTop: 18 },
  action: { alignItems: 'center', width: 84 },
  actionCircle: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  actionLabel: { fontSize: 12.5, fontWeight: '700', marginTop: 6 },
  compose: {
    marginHorizontal: 16,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 6,
    minHeight: 46,
  },
  input: { flex: 1, fontSize: 16, paddingVertical: 6, maxHeight: 120 },
  send: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  timeline: { paddingHorizontal: 16, marginTop: 16 },
  thought: { flexDirection: 'row', gap: 12 },
  rail: { width: 14, alignItems: 'center' },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 4 },
  line: { width: 2, flex: 1, marginTop: 4, borderRadius: 1 },
  thoughtHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  date: { fontSize: 11.5, fontWeight: '800', letterSpacing: 1 },
  body: { fontFamily: fonts.displayMedium, fontSize: 18, lineHeight: 25, letterSpacing: -0.2, marginTop: 4 },
  friends: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, paddingHorizontal: 16 },
  friend: { alignItems: 'center', width: 56 },
  friendScore: { marginTop: -10, minWidth: 26, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  friendScoreText: { fontFamily: fonts.display, fontSize: 13 },
  friendName: { fontSize: 12, marginTop: 3 },
});
