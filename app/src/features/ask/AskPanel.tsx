// Plan it (Pinky+): say what you want in plain words ("Italian in the West Village, $75 a
// person for two drinks and an entrée"). The answer shows how it read you (chips), a short
// reply, and a few picks with an all-in cost per person and whether it fits the budget.
// Picks land on the map too. Free users get a few plans, then the paywall (data/plus.ts).
import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { CategoryGlyph, Icon } from '@/components/Glyph';
import { SheetInput } from '@/components/SheetInput';
import { Postmark } from '@/components/Signature';
import { Text } from '@/components/Text';
import { askPlaces, type AskAnswer, type AskTurn, type Pick, type Understood } from '@/data/assistant';
import { PAYWALL_ON, plus, usePlus } from '@/data/plus';
import { api, type State } from '@/data/store';
import { distanceM } from '@/lib/geo';
import { kindFromName, kindLabel } from '@/lib/kinds';
import { neighborhoodAt } from '@/lib/neighborhoods';
import { formatScore } from '@/lib/score';
import { buildSnapshot } from '@/lib/snapshot';
import type { LatLng, Place } from '@/lib/types';
import { categoryColor, categoryLabel, fonts, radius, usePalette } from '@/theme';

type Props = {
  s: State;
  near: LatLng;
  neighborhood: string | null;
  initialQuestion?: string;
  onPicks: (picks: Pick[]) => void;
  onShow: (pick: Pick, place: Place | undefined) => void;
  /** Out of free plans: show the paywall (with what they were about to ask). */
  onPaywall: (question?: string) => void;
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
  const hood = neighborhood ?? 'the West Village';
  return [
    'Italian in the West Village, $75 a person for two drinks and an entrée',
    h < 11 ? `Coffee I can work from in ${hood}` : h < 16 ? `Lunch under $25 near me` : `Date night in ${hood}, under $100 for two`,
    'Something from my list that’s close',
    friend ? `Where would ${friend} take me for dinner?` : 'Somewhere new I’d love, based on my 9s',
  ];
}

/** The request as chips: "Italian", "West Village", "$75 a person", "2 drinks + an entrée". */
function chipsOf(u: Understood | null): string[] {
  if (!u) return [];
  return [
    u.what,
    u.where,
    u.budget_pp ? `$${u.budget_pp} a person` : null,
    u.order,
    u.party ? `${u.party} ${u.party === 1 ? 'person' : 'people'}` : null,
    u.when,
  ].filter((c): c is string => !!c);
}

export function AskPanel({ s, near, neighborhood, initialQuestion, onPicks, onShow, onPaywall, onClose }: Props) {
  const p = usePalette();
  const { active, freeLeft } = usePlus();
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<AskTurn[]>([]);
  const [loading, setLoading] = useState(false);
  const [answer, setAnswer] = useState<AskAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const [now] = useState(() => new Date());
  const examples = useMemo(() => suggestions(s, neighborhood, now), [s, neighborhood, now]);

  const ask = async (q: string) => {
    const question = q.trim();
    if (!question || loading) return;
    if (!plus.canPlan()) return onPaywall(question);
    plus.usePlan();
    setInput('');
    setAsked(question);
    setLoading(true);
    setError(null);
    const snapshot = buildSnapshot({ ...s, lookingAt: near, neighborhood, now: new Date() });
    const res = await askPlaces(question, snapshot, turns);
    setLoading(false);
    void plus.refresh();
    if (!res.ok) {
      // The server has the last word on Pinky+ (say, free plans used on another phone).
      if (res.paywall) return onPaywall(question);
      setError(res.message);
      return;
    }
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setAnswer(res);
    setTurns((t) => [...t, { role: 'user' as const, text: question }, { role: 'assistant' as const, text: res.reply }].slice(-6));
    onPicks(res.picks);
  };

  // Asked from the search box: run it once on open.
  useEffect(() => {
    if (initialQuestion) Promise.resolve().then(() => ask(initialQuestion));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chips = chipsOf(answer?.understood ?? null);
  const budget = answer?.understood?.budget_pp ?? null;

  return (
    <View>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Postmark>{PAYWALL_ON ? 'Pinky+' : 'AI search'}</Postmark>
          <Text style={[styles.title, { color: p.ink }]}>Plan it</Text>
        </View>
        <Pressable onPress={onClose} hitSlop={12} style={[styles.close, { backgroundColor: p.fill }]} accessibilityLabel="Close">
          <Icon name="close" size={17} color={p.ink2} />
        </Pressable>
      </View>

      <View style={[styles.inputRow, { backgroundColor: p.fill }]}>
        <Icon name="creation" size={18} color={p.ink} />
        <SheetInput
          value={input}
          onChangeText={setInput}
          placeholder={answer ? 'Change something: cheaper, later, closer…' : 'What, where, and what you’ll spend'}
          placeholderTextColor={p.ink3}
          style={[styles.input, { color: p.ink }]}
          returnKeyType="send"
          onSubmitEditing={() => ask(input)}
          maxLength={300}
        />
        <Pressable
          onPress={() => ask(input)}
          disabled={!input.trim() || loading}
          style={[styles.send, { backgroundColor: input.trim() ? p.ink : p.ink3 + '55' }]}
          accessibilityLabel="Plan it"
        >
          <Icon name="arrow-up" size={18} color={p.bg} />
        </Pressable>
      </View>

      {!answer && !loading && !error && (
        <View style={styles.examples}>
          {examples.map((c) => (
            <Pressable key={c} onPress={() => ask(c)} style={({ pressed }) => [styles.example, { borderBottomColor: p.hairline, opacity: pressed ? 0.6 : 1 }]}>
              <Text style={[styles.exampleText, { color: p.ink }]}>“{c}”</Text>
              <Icon name="arrow-top-left" size={16} color={p.ink3} />
            </Pressable>
          ))}
        </View>
      )}

      {asked && (loading || error) && (
        <Text style={[styles.asked, { color: p.ink2 }]} numberOfLines={3}>
          “{asked}”
        </Text>
      )}

      {loading && (
        <Animated.View entering={FadeIn} style={styles.loading}>
          <ActivityIndicator color={p.ink} />
          <Text style={[styles.loadingText, { color: p.ink2 }]}>Checking menus, prices and your map…</Text>
        </Animated.View>
      )}

      {error && !loading && (
        <View style={[styles.error, { backgroundColor: p.fill }]}>
          <Text style={[styles.errorText, { color: p.ink2 }]}>{error}</Text>
        </View>
      )}

      {answer && !loading && (
        <View>
          {answer.sample && (
            <View style={styles.sample}>
              <Postmark>Sample answer · prices are placeholders</Postmark>
            </View>
          )}
          {chips.length > 0 && (
            <Animated.View entering={FadeIn.duration(250)} style={styles.chips}>
              {chips.map((c) => (
                <View key={c} style={[styles.chip, { borderColor: p.hairline }]}>
                  <Text style={[styles.chipText, { color: p.ink }]}>{c}</Text>
                </View>
              ))}
            </Animated.View>
          )}
          <Animated.Text entering={FadeInDown.duration(300)} style={[styles.reply, { color: p.ink }]}>
            {answer.reply}
          </Animated.Text>
          {answer.picks.map((pick, i) => (
            <PickCard key={`${pick.name}${i}`} s={s} pick={pick} budget={budget} index={i} onShow={onShow} />
          ))}
          {PAYWALL_ON && !active && (
            <Pressable onPress={() => onPaywall()} style={styles.left} accessibilityRole="button">
              <Text style={[styles.leftText, { color: p.ink3 }]}>
                {freeLeft > 0 ? `${freeLeft} free ${freeLeft === 1 ? 'plan' : 'plans'} left · ` : 'That was your last free plan · '}
                <Text style={{ color: p.ink, textDecorationLine: 'underline' }}>Get Pinky+</Text>
              </Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

function FitTag({ fit, budget }: { fit: Pick['fit']; budget: number | null }) {
  const p = usePalette();
  if (!budget || !fit || fit === 'unknown') return null;
  const text = fit === 'under' ? `Under $${budget}` : fit === 'around' ? `About $${budget}` : `Over $${budget}`;
  const strong = fit !== 'over';
  return (
    <View style={[styles.fit, strong ? { backgroundColor: p.ink } : { borderColor: p.ink3, borderWidth: StyleSheet.hairlineWidth }]}>
      <Text style={[styles.fitText, { color: strong ? p.bg : p.ink2 }]}>{text}</Text>
    </View>
  );
}

function PickCard({ s, pick, budget, index, onShow }: { s: State; pick: Pick; budget: number | null; index: number; onShow: Props['onShow'] }) {
  const p = usePalette();
  const place = matchPick(s, pick);
  const mine = place ? s.visits.find((v) => v.userId === s.meId && v.placeId === place.id) : undefined;
  const c = categoryColor[pick.category] ?? categoryColor.other;
  const kind = place?.kind ?? kindFromName(pick.name, pick.category);
  const hood = neighborhoodAt({ latitude: pick.lat, longitude: pick.lng })?.name;
  const why =
    mine?.status === 'been' && mine.score !== null
      ? `You gave it ${formatScore(mine.score)}`
      : mine?.status === 'want'
        ? 'On your list'
        : pick.source === 'friend'
          ? 'A friend’s favorite'
          : 'New for you';

  const save = () => {
    api.pinPlace({ name: pick.name, category: pick.category, coord: { latitude: pick.lat, longitude: pick.lng }, score: null, existingPlaceId: place?.id, poiId: pick.poi_id ? `fsq:${pick.poi_id}` : undefined });
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  return (
    <Animated.View entering={FadeInDown.delay(120 + index * 90).duration(320)}>
      <Pressable onPress={() => onShow(pick, place)} style={({ pressed }) => [styles.pick, { borderBottomColor: p.hairline, opacity: pressed ? 0.7 : 1 }]}>
        <View style={[styles.pickGlyph, { backgroundColor: c + '1F' }]}>
          <CategoryGlyph category={pick.category} kind={kind} size={17} color={c} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.pickName, { color: p.ink }]} numberOfLines={2}>
            {pick.name}
          </Text>
          <Text style={[styles.pickMeta, { color: p.ink2 }]} numberOfLines={1}>
            {[kindLabel(kind, pick.category, categoryLabel), hood].filter(Boolean).join(' · ')}
          </Text>
          {pick.cost_pp ? (
            <View style={styles.costRow}>
              <Text style={[styles.cost, { color: p.ink }]}>≈ ${pick.cost_pp} a person</Text>
              <FitTag fit={pick.fit} budget={budget} />
            </View>
          ) : null}
          {pick.cost_note ? <Text style={[styles.costNote, { color: p.ink3 }]}>{pick.cost_note}</Text> : null}
          <Text style={[styles.why, { color: p.ink2 }]}>{pick.why}</Text>
          <Postmark>{why}</Postmark>
        </View>
        {!mine && (
          <Pressable onPress={save} hitSlop={10} accessibilityLabel={`Save ${pick.name} to your list`} style={[styles.save, { borderColor: p.hairline }]}>
            <Icon name="bookmark-outline" size={17} color={p.ink} />
          </Pressable>
        )}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingTop: 2 },
  title: { ...fonts.display, fontSize: 32, lineHeight: 36, letterSpacing: -1, marginTop: 2 },
  close: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginTop: 14, paddingLeft: 14, paddingRight: 6, minHeight: 50, borderRadius: radius.lg },
  input: { flex: 1, fontSize: 16.5, minHeight: 48 },
  send: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  examples: { paddingHorizontal: 18, marginTop: 10 },
  example: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, borderBottomWidth: StyleSheet.hairlineWidth },
  exampleText: { ...fonts.quote, flex: 1, fontSize: 16.5, lineHeight: 22 },
  asked: { ...fonts.quote, paddingHorizontal: 18, marginTop: 16, fontSize: 16, lineHeight: 22 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingVertical: 18 },
  loadingText: { fontSize: 15 },
  error: { marginHorizontal: 16, marginTop: 14, padding: 14, borderRadius: radius.md },
  errorText: { fontSize: 15, lineHeight: 21 },
  sample: { paddingHorizontal: 18, marginTop: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 18, marginTop: 14 },
  chip: { paddingHorizontal: 11, height: 30, justifyContent: 'center', borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth },
  chipText: { fontSize: 13.5 },
  reply: { ...fonts.quote, fontSize: 20, lineHeight: 27, letterSpacing: -0.3, paddingHorizontal: 18, marginTop: 14, marginBottom: 4 },
  pick: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginHorizontal: 18, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  pickGlyph: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  pickName: { ...fonts.display, fontSize: 21, lineHeight: 25, letterSpacing: -0.5 },
  pickMeta: { fontSize: 13.5, marginTop: 2 },
  costRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  cost: { fontSize: 15.5, letterSpacing: -0.2 },
  fit: { paddingHorizontal: 8, height: 22, borderRadius: 11, justifyContent: 'center' },
  fitText: { fontSize: 12 },
  costNote: { fontSize: 12.5, marginTop: 2 },
  why: { fontSize: 14.5, lineHeight: 20, marginTop: 8, marginBottom: 6 },
  save: { width: 34, height: 34, borderRadius: 17, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  left: { paddingHorizontal: 18, paddingVertical: 16 },
  leftText: { fontSize: 13.5 },
});
