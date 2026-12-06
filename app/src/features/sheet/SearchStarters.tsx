// Under the empty search box while you're in it (Oct 21, 2026, "make the search engine smarter"):
// your recent searches, then a few ways in that show what search understands ("Open now",
// "Friends loved", "Near me", "New to you"). One tap fills the box. Recent searches stay on this
// phone (storage), a handful at most.
//
// Since search moved to the tab bar (Dec 5, 2026) it also opens on your friends and your lists,
// so the empty field already shows who and what it can find.
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Glyph';
import { Text } from '@/components/Text';
import type { State } from '@/data/store';
import { storage } from '@/data/storage';
import { count } from '@/lib/words';
import { radius, usePalette } from '@/theme';

const KEY = 'places.recentSearches';
const STARTERS = ['Open now', 'Friends loved', 'Near me', 'New to me', 'Coffee', 'Cocktails', 'Outdoor'];

function recent(): string[] {
  try {
    return (JSON.parse(storage.get(KEY) || '[]') as string[]).slice(0, 5);
  } catch {
    return [];
  }
}

/** Keep a search you used (picked a result from, or searched for). */
export function rememberSearch(q: string) {
  const t = q.replace(/\s+/g, ' ').trim();
  if (t.length < 3) return;
  const next = [t, ...recent().filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 5);
  storage.set(KEY, JSON.stringify(next));
}

type Props = {
  s: State;
  onPick: (q: string) => void;
  onPerson: (personId: string) => void;
  onList: (listId: string) => void;
};

export function SearchStarters({ s, onPick, onPerson, onList }: Props) {
  const p = usePalette();
  const past = recent();
  const friends = s.people.filter((x) => x.id !== s.meId);
  const lists = s.lists ?? [];
  return (
    <View style={styles.wrap}>
      {friends.length > 0 && (
        <>
          <Text style={[styles.label, { color: p.ink3 }]}>Friends</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.faces} keyboardShouldPersistTaps="always">
            {friends.map((f) => (
              <Pressable key={f.id} onPress={() => onPerson(f.id)} style={({ pressed }) => [styles.face, { opacity: pressed ? 0.6 : 1 }]} accessibilityRole="button" accessibilityLabel={f.name}>
                <Avatar person={f} size={48} />
                <Text style={[styles.faceName, { color: p.ink }]} numberOfLines={1}>
                  {f.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </>
      )}
      {lists.length > 0 && (
        <>
          <Text style={[styles.label, { color: p.ink3 }]}>Your lists</Text>
          <View style={styles.recent}>
            {lists.map((l) => (
              <Pressable key={l.id} onPress={() => onList(l.id)} style={({ pressed }) => [styles.recentRow, pressed && { backgroundColor: p.fill }]} accessibilityRole="button">
                <Icon name="format-list-bulleted" size={17} color={p.ink3} />
                <Text style={[styles.recentText, { color: p.ink }]} numberOfLines={1}>
                  {l.title}
                </Text>
                <Text style={[styles.meta, { color: p.ink3 }]}>{count(l.placeIds.length, 'place')}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
      {past.length > 0 && <Text style={[styles.label, { color: p.ink3 }]}>Recent</Text>}
      {past.length > 0 && (
        <View style={styles.recent}>
          {past.map((q) => (
            <Pressable key={q} onPress={() => onPick(q)} style={({ pressed }) => [styles.recentRow, pressed && { backgroundColor: p.fill }]} accessibilityRole="button">
              <Icon name="history" size={17} color={p.ink3} />
              <Text style={[styles.recentText, { color: p.ink }]} numberOfLines={1}>
                {q}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="always">
        {STARTERS.map((q) => (
          <Pressable key={q} onPress={() => onPick(q.toLowerCase())} style={({ pressed }) => [styles.chip, { backgroundColor: p.fill, opacity: pressed ? 0.7 : 1 }]} accessibilityRole="button">
            <Text style={[styles.chipText, { color: p.ink }]}>{q}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingBottom: 6, paddingTop: 4 },
  label: { fontSize: 13, paddingHorizontal: 18, marginTop: 12, marginBottom: 4 },
  faces: { paddingHorizontal: 14, gap: 6 },
  face: { width: 64, alignItems: 'center', gap: 6, paddingVertical: 4 },
  faceName: { fontSize: 12.5 },
  meta: { fontSize: 13 },
  recent: { paddingHorizontal: 8, paddingTop: 4 },
  recentRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, paddingVertical: 9, borderRadius: radius.sm },
  recentText: { fontSize: 15.5, flex: 1 },
  chips: { paddingHorizontal: 16, paddingTop: 8, gap: 8 },
  chip: { height: 34, paddingHorizontal: 14, borderRadius: radius.pill, justifyContent: 'center' },
  chipText: { fontSize: 14 },
});
