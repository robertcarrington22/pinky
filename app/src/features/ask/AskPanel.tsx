// Ask Places: a pocket guide that knows your map. Ask in plain words ("dinner near me
// tonight", "something on my list close by", "where would Mo love?"); the answer is a
// short reply plus a few picks, which also land on the map.
import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { Text } from '@/components/Text';
import { CategoryGlyph, Icon } from '@/components/Glyph';
import { SheetInput } from '@/components/SheetInput';
import { askPlaces, type AskTurn, type Pick } from '@/data/assistant';
import { api, type State } from '@/data/store';
import { distanceM } from '@/lib/geo';
import { heat } from '@/lib/heat';
import { formatScore } from '@/lib/score';
import { kindFromName } from '@/lib/kinds';
import { buildSnapshot } from '@/lib/snapshot';
import type { LatLng, Place } from '@/lib/types';
import { categoryColor, fonts, radius, usePalette } from '@/theme';

type Props = {
  s: State;
  near: LatLng;
  neighborhood: string | null;
  initialQuestion?: string;
  onPicks: (picks: Pick[]) => void;
  onShow: (pick: Pick, place: Place | undefined) => void;
  onClose: () => void;
};

/** The place on your map a pick refers to (same name, same block), if any. */
export function matchPick(s: State, pick: Pick): Place | undefined {
  const name = pick.name.trim().toLowerCase();
  return [...s.places.values()].find(
    (p) => p.name.trim().toLowerCase() === name && distanceM(p.coord, { latitude: pick.lat, longitude: pick.lng }) < 150,
  );
}

function suggestions(s: State, neighborhood: string | null, now: Date): string[] {
  const h = now.getHours();
  const friend = s.people.find((p) => p.id !== s.meId)?.name;
  const hood = neighborhood ?? 'my neighborhood';
  return [
    h < 11 ? 'Coffee I can work from nearby' : h < 16 ? 'Lunch near me that I haven’t tried' : 'Dinner near me tonight',
    'Something from my list that’s close',
    `Plan a Saturday in ${hood}`,
    h >= 17 ? 'A bar for a first date' : 'A park or a view to clear my head',
    friend ? `Where would ${friend} love?` : 'What should I try next?',
  ];
}

export function AskPanel({ s, near, neighborhood, initialQuestion, onPicks, onShow, onClose }: Props) {
  const p = usePalette();
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<AskTurn[]>([]);
  const [loading, setLoading] = useState(false);
  const [answer, setAnswer] = useState<{ reply: string; picks: Pick[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const [now] = useState(() => new Date());
  const chips = useMemo(() => suggestions(s, neighborhood, now), [s, neighborhood, now]);

  const ask = async (q: string) => {
    const question = q.trim();
    if (!question || loading) return;
    setInput('');
    setAsked(question);
    setLoading(true);
    setError(null);
    const snapshot = buildSnapshot({ ...s, lookingAt: near, neighborhood, now: new Date() });
    const res = await askPlaces(question, snapshot, turns);
    setLoading(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setAnswer({ reply: res.reply, picks: res.picks });
    setTurns((t) => [...t, { role: 'user' as const, text: question }, { role: 'assistant' as const, text: res.reply }].slice(-6));
    onPicks(res.picks);
  };

  // Asked from the search box: run it once on open.
  useEffect(() => {
    if (initialQuestion) Promise.resolve().then(() => ask(initialQuestion));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View>
      <View style={styles.header}>
        <View style={[styles.spark, { backgroundColor: p.accent }]}>
          <Icon name="creation" size={20} color={p.accentInk} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: p.ink }]}>Ask Places</Text>
          <Text style={[styles.subtitle, { color: p.ink2 }]}>Your pocket guide. It knows your map.</Text>
        </View>
        <Pressable onPress={onClose} hitSlop={12} style={[styles.close, { backgroundColor: p.fill }]} accessibilityLabel="Close">
          <Icon name="close" size={18} color={p.ink2} />
        </Pressable>
      </View>

      <View style={[styles.inputRow, { backgroundColor: p.fill, borderColor: p.hairline }]}>
        <SheetInput
          value={input}
          onChangeText={setInput}
          placeholder={answer ? 'Ask a follow-up…' : 'Where should I go tonight?'}
          placeholderTextColor={p.ink3}
          style={[styles.input, { color: p.ink }]}
          returnKeyType="send"
          onSubmitEditing={() => ask(input)}
          maxLength={300}
        />
        <Pressable
          onPress={() => ask(input)}
          disabled={!input.trim() || loading}
          style={[styles.send, { backgroundColor: input.trim() ? p.accent : p.ink3 + '55' }]}
          accessibilityLabel="Ask"
        >
          <Icon name="arrow-up" size={18} color={p.accentInk} />
        </Pressable>
      </View>

      {!answer && !loading && !error && (
        <View style={styles.chips}>
          {chips.map((c) => (
            <Pressable key={c} onPress={() => ask(c)} style={({ pressed }) => [styles.chip, { backgroundColor: p.glassStrong, borderColor: p.hairline, opacity: pressed ? 0.6 : 1 }]}>
              <Text style={[styles.chipText, { color: p.ink }]}>{c}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {asked && (loading || answer || error) && (
        <Text style={[styles.asked, { color: p.ink2 }]} numberOfLines={2}>
          {'“'}
          {asked}
          {'”'}
        </Text>
      )}

      {loading && (
        <Animated.View entering={FadeIn} style={styles.loading}>
          <ActivityIndicator color={p.accent} />
          <Text style={[styles.loadingText, { color: p.ink2 }]}>Reading your map and looking around…</Text>
        </Animated.View>
      )}

      {error && !loading && (
        <View style={[styles.error, { backgroundColor: p.fill }]}>
          <Text style={[styles.errorText, { color: p.ink2 }]}>{error}</Text>
        </View>
      )}

      {answer && !loading && (
        <View>
          <Animated.Text entering={FadeInDown.duration(300)} style={[styles.reply, { color: p.ink }]}>
            {answer.reply}
          </Animated.Text>
          {answer.picks.map((pick, i) => (
            <PickCard key={`${pick.name}${i}`} s={s} pick={pick} index={i} onShow={onShow} />
          ))}
        </View>
      )}
    </View>
  );
}

function PickCard({ s, pick, index, onShow }: { s: State; pick: Pick; index: number; onShow: Props['onShow'] }) {
  const p = usePalette();
  const place = matchPick(s, pick);
  const mine = place ? s.visits.find((v) => v.userId === s.meId && v.placeId === place.id) : undefined;
  const c = categoryColor[pick.category] ?? categoryColor.other;
  const badge =
    mine?.status === 'been' && mine.score !== null
      ? { text: `your ${formatScore(mine.score)}`, color: heat(mine.score).fill, ink: heat(mine.score).ink }
      : mine?.status === 'want'
        ? { text: 'on your list', color: p.ink, ink: p.bg }
        : pick.source === 'friend'
          ? { text: 'a friend’s fave', color: p.accent, ink: p.accentInk }
          : { text: 'new for you', color: p.fill, ink: p.ink };

  const save = () => {
    api.pinPlace({ name: pick.name, category: pick.category, coord: { latitude: pick.lat, longitude: pick.lng }, score: null, existingPlaceId: place?.id });
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  return (
    <Animated.View entering={FadeInDown.delay(120 + index * 90).duration(320)}>
      <Pressable onPress={() => onShow(pick, place)} style={({ pressed }) => [styles.pick, { backgroundColor: p.glassStrong, borderColor: p.hairline, opacity: pressed ? 0.8 : 1 }]}>
        <View style={[styles.pickGlyph, { backgroundColor: c }]}>
          <CategoryGlyph category={pick.category} kind={place?.kind ?? kindFromName(pick.name, pick.category)} size={18} color="#FFFFFF" />
        </View>
        <View style={{ flex: 1 }}>
          <View style={styles.pickHead}>
            <Text style={[styles.pickName, { color: p.ink }]} numberOfLines={1}>
              {pick.name}
            </Text>
            <View style={[styles.badge, { backgroundColor: badge.color }]}>
              <Text style={[styles.badgeText, { color: badge.ink }]}>{badge.text}</Text>
            </View>
          </View>
          <Text style={[styles.why, { color: p.ink2 }]}>{pick.why}</Text>
        </View>
        {!mine && (
          <Pressable onPress={save} hitSlop={10} accessibilityLabel={`Save ${pick.name} to your list`} style={[styles.save, { borderColor: p.accent }]}>
            <Icon name="bookmark-plus-outline" size={18} color={p.accent} />
          </Pressable>
        )}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 4 },
  spark: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  title: { ...fonts.display, fontSize: 26, lineHeight: 30, letterSpacing: -0.8 },
  subtitle: { fontSize: 13.5, marginTop: 1 },
  close: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 14,
    paddingLeft: 14,
    paddingRight: 6,
    height: 50,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  input: { flex: 1, fontSize: 16.5, height: 48 },
  send: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, marginTop: 14 },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth },
  chipText: { fontSize: 14.5, fontWeight: '600' },
  asked: { paddingHorizontal: 16, marginTop: 16, fontSize: 14, fontStyle: 'italic' },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 18 },
  loadingText: { fontSize: 15 },
  error: { marginHorizontal: 16, marginTop: 14, padding: 14, borderRadius: radius.md },
  errorText: { fontSize: 15, lineHeight: 21 },
  reply: { ...fonts.displayMedium, fontSize: 20, lineHeight: 27, letterSpacing: -0.3, paddingHorizontal: 16, marginTop: 10, marginBottom: 10 },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 12, marginTop: 8, padding: 12, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  pickGlyph: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  pickHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pickName: { flexShrink: 1, fontSize: 17, fontWeight: '600', letterSpacing: -0.2 },
  badge: { paddingHorizontal: 8, height: 20, borderRadius: 10, justifyContent: 'center' },
  badgeText: { fontSize: 11, fontWeight: '600' },
  why: { fontSize: 14, lineHeight: 19, marginTop: 3 },
  save: { width: 36, height: 36, borderRadius: 18, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
