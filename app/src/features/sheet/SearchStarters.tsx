// Under the empty search box while you're in it (Oct 21, 2026, "make the search engine smarter"):
// your recent searches, then a few ways in that show what search understands ("Open now",
// "Friends loved", "Near me", "New to you"). One tap fills the box. Recent searches stay on this
// phone (storage), a handful at most.
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/Glyph';
import { Text } from '@/components/Text';
import { storage } from '@/data/storage';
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

export function SearchStarters({ onPick }: { onPick: (q: string) => void }) {
  const p = usePalette();
  const past = recent();
  return (
    <View style={styles.wrap}>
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
  wrap: { paddingBottom: 6 },
  recent: { paddingHorizontal: 8, paddingTop: 4 },
  recentRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, paddingVertical: 9, borderRadius: radius.sm },
  recentText: { fontSize: 15.5, flex: 1 },
  chips: { paddingHorizontal: 16, paddingTop: 8, gap: 8 },
  chip: { height: 34, paddingHorizontal: 14, borderRadius: radius.pill, justifyContent: 'center' },
  chipText: { fontSize: 14 },
});
