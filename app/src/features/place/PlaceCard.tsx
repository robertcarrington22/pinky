// The place card: your score (always editable), your dated thoughts, who else went.
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { CategoryGlyph, Icon } from '@/components/Glyph';
import { SheetInput } from '@/components/SheetInput';
import { ScoreRow } from '@/components/ScoreRow';
import { api, type State } from '@/data/store';
import { shortDate } from '@/lib/dates';
import { neighborhoodById } from '@/lib/neighborhoods';
import { categoryColor, categoryLabel, fonts, radius, usePalette } from '@/theme';

import { PillButton, SectionLabel } from '../sheet/ui';

const success = () => {
  if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
};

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

  const directions = () => {
    const { latitude, longitude } = place.coord;
    const q = encodeURIComponent(place.name);
    Linking.openURL(
      Platform.OS === 'ios'
        ? `http://maps.apple.com/?ll=${latitude},${longitude}&q=${q}`
        : `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`,
    );
  };

  return (
    <View>
      <View style={styles.header}>
        <View style={[styles.glyph, { backgroundColor: cat }]}>
          <CategoryGlyph category={place.category} size={22} color="#FFFFFF" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.name, { color: p.ink }]} numberOfLines={2}>
            {place.name}
          </Text>
          <Text style={[styles.sub, { color: p.ink2 }]} numberOfLines={1}>
            {[hood?.name, categoryLabel[place.category], place.address].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <Pressable onPress={onClose} hitSlop={12} style={[styles.close, { backgroundColor: p.fill }]} accessibilityLabel="Close">
          <Icon name="close" size={18} color={p.ink2} />
        </Pressable>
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
          value={mine?.status === 'been' ? (mine.score ?? undefined) : mine?.status === 'want' ? null : undefined}
          allowNotYet={mine?.status !== 'been'}
          onChange={(v) => {
            if (v === null) api.wantToGo(placeId);
            else api.rescore(placeId, v);
          }}
        />
        {mine?.status === 'been' && (
          <Text style={[styles.visits, { color: p.ink2 }]}>
            {mine.visitCount > 1 ? `Been ${mine.visitCount} times` : 'Been once'}
            {mine.firstVisitedOn ? ` · first ${shortDate(mine.firstVisitedOn)}` : ''}
          </Text>
        )}
        {mine?.status === 'want' && <Text style={[styles.visits, { color: p.ink2 }]}>On your want-to-go list. Score it once you&apos;ve been.</Text>}
      </View>

      <View style={styles.actions}>
        {mine?.status === 'been' && (
          <PillButton
            icon="plus"
            label="Been again"
            tone="ink"
            onPress={() => {
              api.beenAgain(placeId);
              success();
            }}
          />
        )}
        {!mine && <PillButton icon="bookmark-outline" label="Want to go" tone="ink" onPress={() => api.wantToGo(placeId)} />}
        <PillButton icon="directions" label="Directions" onPress={directions} />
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
            accessibilityLabel="Save thought"
          >
            <Icon name="arrow-up" size={18} color={p.accentInk} />
          </Pressable>
        )}
      </View>
      {thoughts.map((t) => (
        <View key={t.id} style={styles.thought}>
          <Text style={[styles.date, { color: p.ink3 }]}>{shortDate(t.visitedOn)}</Text>
          <Text style={[styles.body, { color: p.ink }]}>{t.body}</Text>
          <Pressable
            onPress={() => api.toggleThoughtShared(t.id)}
            hitSlop={10}
            accessibilityLabel={t.shared ? 'Shared with friends. Tap to make private.' : 'Private. Tap to share with friends.'}
          >
            <Icon name={t.shared ? 'account-multiple' : 'lock'} size={15} color={t.shared ? p.accent : p.ink3} />
          </Pressable>
        </View>
      ))}

      {others.length > 0 && (
        <>
          <SectionLabel>Friends who went</SectionLabel>
          <View style={styles.friends}>
            {others.map((v) => {
              const person = s.people.find((x) => x.id === v.userId);
              if (!person) return null;
              return (
                <View key={v.userId} style={styles.friend}>
                  <Avatar person={person} size={34} />
                  <Text style={[styles.friendScore, { color: p.ink }]}>{v.score}</Text>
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
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 4 },
  glyph: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  name: { fontFamily: fonts.display, fontSize: 26, lineHeight: 30, letterSpacing: -0.8 },
  sub: { fontSize: 14, marginTop: 2 },
  close: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  block: { paddingHorizontal: 16, marginTop: 16 },
  arrived: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginTop: 14, padding: 12, borderRadius: radius.md, borderWidth: 1.5 },
  arrivedText: { flex: 1, fontSize: 15.5, fontWeight: '700' },
  visits: { marginTop: 8, fontSize: 13.5 },
  actions: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, marginTop: 14 },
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
  thought: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 9, alignItems: 'flex-start' },
  date: { width: 46, fontSize: 12.5, fontWeight: '700', marginTop: 3 },
  body: { flex: 1, fontFamily: fonts.displayMedium, fontSize: 16, lineHeight: 22 },
  friends: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, paddingHorizontal: 16 },
  friend: { alignItems: 'center', width: 52 },
  friendScore: { fontFamily: fonts.display, fontSize: 18, marginTop: 2 },
  friendName: { fontSize: 12 },
});
