// Plan it (Pinky+): say what you want in plain words ("date night in the West Village, $75
// a person", "Saturday with Mo"). The answer reads like a friend who knows the city: a line
// on your taste, how it read the ask (chips), a short reply, and a few picks that land on the
// map. Each pick says why it fits you, which friends went and what they gave it (avatars and
// scores from the database, never from the model), what it's like inside, the walk, hours and
// booking, what reviewers say, and the cost per person. Then: next asks to tap, what Pinky
// will remember (forget it in a tap), and "Send the plan". Free users get a few plans, then
// the paywall (data/plus.ts). Before the first ask on this phone, Pinky says what goes to
// Anthropic and asks for a yes (App Store 5.1.2(i): personal data to a third-party AI).
import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, Share, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeOut } from 'react-native-reanimated';

import { Avatar } from '@/components/Avatar';
import { CloseButton } from '@/components/CloseButton';
import { CategoryGlyph, Icon, type IconName } from '@/components/Glyph';
import { SheetInput } from '@/components/SheetInput';
import { Postmark, ScoreChip } from '@/components/Signature';
import { Text } from '@/components/Text';
import { LINKS } from '@/data/links';
import { storage } from '@/data/storage';
import { aiMemory, askPlaces, type AskAnswer, type AskTurn, type FriendScore, type Pick, type Understood } from '@/data/assistant';
import { PAYWALL_ON, plus, usePlus } from '@/data/plus';
import { api, type State } from '@/data/store';
import { distanceM } from '@/lib/geo';
import { kindFromName, kindLabel } from '@/lib/kinds';
import { neighborhoodAt } from '@/lib/neighborhoods';
import { formatScore } from '@/lib/score';
import { planText } from '@/lib/share';
import { buildSnapshot } from '@/lib/snapshot';
import type { LatLng, Person, Place } from '@/lib/types';
import { categoryColor, categoryLabel, fonts, personColors, radius, usePalette } from '@/theme';

type Props = {
  s: State;
  near: LatLng;
  /** Where you are, only when location permission is granted. Sent rounded, never stored. */
  here: LatLng | null;
  neighborhood: string | null;
  initialQuestion?: string;
  onPicks: (picks: Pick[]) => void;
  onShow: (pick: Pick, place: Place | undefined) => void;
  /** Out of free plans: show the paywall (with what they were about to ask). */
  onPaywall: (question?: string) => void;
  onClose: () => void;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The place on your map a pick refers to: the server's match, else same name on the same block. */
export function matchPick(s: State, pick: Pick): Place | undefined {
  if (pick.place_id && s.places.has(pick.place_id)) return s.places.get(pick.place_id);
  const name = pick.name.trim().toLowerCase();
  return [...s.places.values()].find(
    (p) => p.name.trim().toLowerCase() === name && distanceM(p.coord, { latitude: pick.lat, longitude: pick.lng }) < 150,
  );
}

function suggestions(s: State, neighborhood: string | null, now: Date): string[] {
  const h = now.getHours();
  const day = now.getDay();
  const friend = s.people.find((p) => p.id !== s.meId)?.name;
  const hood = neighborhood ?? 'the West Village';
  const weekend = day === 5 || day === 6;
  return [
    h < 11 ? `Coffee I can work from in ${hood}` : h < 16 ? 'Lunch under $25 near me' : `Date night in ${hood}, under $100 for two`,
    friend ? `${weekend ? 'Tonight' : 'Saturday'} with ${friend}: somewhere we’d both love` : 'Somewhere new I’d love, based on my 9s',
    'Something from my list that’s close',
    'Surprise me: a neighborhood I haven’t tried',
  ];
}

/** The request as chips: "Italian", "West Village", "$75 a person", "date", "with Mo". */
function chipsOf(u: Understood | null): string[] {
  if (!u) return [];
  return [
    u.what,
    u.where,
    u.when,
    u.occasion,
    u.with?.length ? `with ${u.with.join(' & ')}` : null,
    u.budget_pp ? `$${u.budget_pp} a person` : null,
    u.order,
    u.party ? `${u.party} ${u.party === 1 ? 'person' : 'people'}` : null,
  ]
    .filter((c): c is string => !!c)
    // "date" says nothing "Date night" didn't.
    .filter((c, i, all) => !all.some((o, j) => j !== i && o.toLowerCase().includes(c.toLowerCase()) && (o.length > c.length || j < i)));
}

/** A friend from your people when we have them; otherwise their initial on a steady color. */
function personFor(s: State, f: FriendScore): Person {
  const known = s.people.find((p) => p.id === f.id);
  if (known) return known;
  let h = 0;
  for (const ch of f.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { id: f.id, handle: '', name: f.name, color: h % personColors.length };
}

const first = (name: string) => name.trim().split(/\s+/)[0];

/** Said yes to sending plans to Anthropic (once per phone; the privacy policy says the same). */
const CONSENT_KEY = 'places.aiConsent';

export function AskPanel({ s, near, here, neighborhood, initialQuestion, onPicks, onShow, onPaywall, onClose }: Props) {
  const p = usePalette();
  const { active, freeLeft } = usePlus();
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<AskTurn[]>([]);
  const [loading, setLoading] = useState(false);
  const [answer, setAnswer] = useState<AskAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const [forgotten, setForgotten] = useState<string[]>([]);
  // What Pinky already keeps in mind about you (live accounts), shown before you ask.
  const [kept, setKept] = useState<string[]>([]);
  // An ask waiting on the consent card (the first one on this phone).
  const [waiting, setWaiting] = useState<string | null>(null);
  const [now] = useState(() => new Date());
  const examples = useMemo(() => suggestions(s, neighborhood, now), [s, neighborhood, now]);

  const ask = async (q: string) => {
    const question = q.trim();
    if (!question || loading) return;
    if (storage.get(CONSENT_KEY) !== '1') return setWaiting(question);
    if (!plus.canPlan()) return onPaywall(question);
    plus.usePlan();
    setInput('');
    setAsked(question);
    setLoading(true);
    setError(null);
    const snapshot = buildSnapshot({ ...s, lookingAt: near, neighborhood, here, now: new Date() });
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
    setForgotten([]);
    // The picks ride along so "cheaper" or "closer" knows what it's changing.
    const said = res.picks.length ? `${res.reply} (Picked: ${res.picks.map((k) => k.name).join(', ')}.)` : res.reply;
    setTurns((t) => [...t, { role: 'user' as const, text: question }, { role: 'assistant' as const, text: said }].slice(-6));
    onPicks(res.picks);
  };

  // Asked from the search box or Home's Tonight card: run it once on open.
  useEffect(() => {
    if (initialQuestion) Promise.resolve().then(() => ask(initialQuestion));
    aiMemory.list().then(setKept, () => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chips = chipsOf(answer?.understood ?? null);
  const budget = answer?.understood?.budget_pp ?? null;
  const remembered = (answer?.remembered ?? []).filter((r) => !forgotten.includes(r));
  const me = s.people.find((x) => x.id === s.meId);

  const sendPlan = () => {
    if (!answer) return;
    const message = planText({
      picks: answer.picks.map((k) => ({ name: k.name, slot: k.slot, hood: neighborhoodAt({ latitude: k.lat, longitude: k.lng })?.name })),
      handle: me?.handle,
    });
    Share.share({ message }).catch(() => undefined);
  };

  const agree = () => {
    storage.set(CONSENT_KEY, '1');
    const q = waiting;
    setWaiting(null);
    if (q) void ask(q);
  };

  const forget = (fact: string) => {
    setForgotten((f) => [...f, fact]);
    void aiMemory.forget(fact);
    if (Platform.OS !== 'web') Haptics.selectionAsync();
  };

  return (
    <View>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Postmark>{PAYWALL_ON ? 'Pinky+' : 'AI search'}</Postmark>
          <Text style={[styles.title, { color: p.ink }]}>Plan it</Text>
        </View>
        <CloseButton onPress={onClose} />
      </View>

      <View style={[styles.inputRow, { backgroundColor: p.fill }]}>
        <Icon name="creation" size={18} color={p.ink} />
        <SheetInput
          value={input}
          onChangeText={setInput}
          placeholder={answer ? 'Cheaper, later, closer…' : 'Say it like you’d text a friend'}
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

      {waiting !== null && (
        <Animated.View entering={FadeInDown.duration(220)} style={[styles.consent, { borderColor: p.hairline }]}>
          <Text style={[styles.consentTitle, { color: p.ink }]}>Before Pinky plans</Text>
          <Text style={[styles.consentBody, { color: p.ink2 }]}>
            To write your plan, Pinky sends your question, your places, scores and notes, your friends’ scores and the notes they shared
            with you, and roughly where you are (if location is on) to Anthropic, the company that makes Claude. It’s used only to answer
            you, never to train their models, and we don’t keep your question.
          </Text>
          <Pressable
            onPress={agree}
            accessibilityRole="button"
            style={({ pressed }) => [styles.consentYes, { backgroundColor: p.ink, transform: [{ scale: pressed ? 0.98 : 1 }] }]}
          >
            <Text style={[styles.consentYesText, { color: p.bg }]}>Agree and plan</Text>
          </Pressable>
          <View style={styles.consentLinks}>
            <Pressable onPress={() => setWaiting(null)} hitSlop={8} accessibilityRole="button">
              <Text style={[styles.consentLink, { color: p.ink2 }]}>Not now</Text>
            </Pressable>
            <Pressable onPress={() => void Linking.openURL(LINKS.privacy)} hitSlop={8} accessibilityRole="link">
              <Text style={[styles.consentLink, { color: p.ink2 }]}>Privacy Policy</Text>
            </Pressable>
          </View>
        </Animated.View>
      )}

      {waiting === null && !answer && !loading && !error && (
        <View style={styles.examples}>
          {examples.map((c) => (
            <Pressable key={c} onPress={() => ask(c)} style={({ pressed }) => [styles.example, { borderBottomColor: p.hairline, opacity: pressed ? 0.6 : 1 }]}>
              <Text style={[styles.exampleText, { color: p.ink }]}>“{c}”</Text>
              <Icon name="arrow-top-left" size={16} color={p.ink3} />
            </Pressable>
          ))}
          {kept.length > 0 && (
            <View style={styles.kept}>
              <Text style={[styles.memoryText, { color: p.ink3 }]}>
                Keeping in mind: <Text style={{ color: p.ink2 }}>{kept.join(', ')}</Text>
              </Text>
              <Pressable
                onPress={() => {
                  setKept([]);
                  void aiMemory.forget();
                }}
                hitSlop={10}
                accessibilityRole="button"
              >
                <Text style={[styles.memoryForget, { color: p.ink2 }]}>Forget all</Text>
              </Pressable>
            </View>
          )}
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
          <Text style={[styles.loadingText, { color: p.ink2 }]}>Reading your map and your friends’, checking what’s open…</Text>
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
              <Postmark>Sample answer · ratings, hours and prices are placeholders</Postmark>
            </View>
          )}
          {answer.taste_read ? (
            <Animated.View entering={FadeIn.duration(300)} style={[styles.taste, { borderLeftColor: p.ink }]}>
              <Postmark>How you choose</Postmark>
              <Text style={[styles.tasteText, { color: p.ink }]}>{answer.taste_read}</Text>
            </Animated.View>
          ) : null}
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
            <PickCard key={`${pick.name}${i}`} s={s} pick={pick} budget={budget} index={i} last={i === answer.picks.length - 1} onShow={onShow} />
          ))}

          {answer.picks.length > 1 && (
            <Pressable
              onPress={sendPlan}
              style={({ pressed }) => [styles.sendPlan, { backgroundColor: p.ink, transform: [{ scale: pressed ? 0.98 : 1 }] }]}
              accessibilityRole="button"
            >
              <Icon name="export-variant" size={17} color={p.bg} />
              <Text style={[styles.sendPlanText, { color: p.bg }]}>Send the plan</Text>
            </Pressable>
          )}

          {answer.follow_ups.length > 0 && (
            <View style={styles.followUps}>
              {answer.follow_ups.map((f) => (
                <Pressable key={f} onPress={() => ask(f)} style={({ pressed }) => [styles.followUp, { borderColor: p.ink3, opacity: pressed ? 0.6 : 1 }]} accessibilityRole="button">
                  <Text style={[styles.followUpText, { color: p.ink }]}>{f}</Text>
                </Pressable>
              ))}
            </View>
          )}

          {remembered.length > 0 && (
            <Animated.View entering={FadeIn.delay(400)} exiting={FadeOut} style={[styles.memory, { backgroundColor: p.fill }]}>
              <Icon name="bookmark-check-outline" size={16} color={p.ink2} />
              <Text style={[styles.memoryText, { color: p.ink2 }]}>
                I’ll remember: <Text style={{ color: p.ink }}>{remembered.join(', ')}</Text>.
              </Text>
              <Pressable onPress={() => remembered.forEach(forget)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Forget this">
                <Text style={[styles.memoryForget, { color: p.ink }]}>Forget</Text>
              </Pressable>
            </Animated.View>
          )}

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

/** A small fact line with its icon: hours, booking, reviews. */
function Fact({ icon, children }: { icon: IconName; children: string }) {
  const p = usePalette();
  return (
    <View style={styles.fact}>
      <Icon name={icon} size={14} color={p.ink3} />
      <Text style={[styles.factText, { color: p.ink2 }]}>{children}</Text>
    </View>
  );
}

/** Who went, from the database: their faces, first names and scores, and a note they shared. */
function WhoWent({ s, friends }: { s: State; friends: FriendScore[] }) {
  const p = usePalette();
  if (!friends.length) return null;
  const note = friends.find((f) => f.note);
  return (
    <View style={styles.who}>
      <View style={styles.whoRow}>
        {friends.slice(0, 4).map((f) => (
          <View key={f.id} style={styles.whoOne}>
            <Avatar person={personFor(s, f)} size={20} />
            <Text style={[styles.whoName, { color: p.ink }]}>{first(f.name)}</Text>
            <ScoreChip score={f.score} size="sm" />
          </View>
        ))}
        {friends.length > 4 && <Text style={[styles.whoName, { color: p.ink3 }]}>+{friends.length - 4}</Text>}
      </View>
      {note?.note ? (
        <Text style={[styles.whoNote, { color: p.ink2 }]} numberOfLines={2}>
          “{note.note}” <Text style={{ color: p.ink3 }}>{first(note.name)}</Text>
        </Text>
      ) : null}
    </View>
  );
}

function PickCard({ s, pick, budget, index, last, onShow }: { s: State; pick: Pick; budget: number | null; index: number; last: boolean; onShow: Props['onShow'] }) {
  const p = usePalette();
  const place = matchPick(s, pick);
  const mine = place ? s.visits.find((v) => v.userId === s.meId && v.placeId === place.id) : undefined;
  const yours = pick.yours ?? (mine ? { status: mine.status, score: mine.score } : null);
  const friends = pick.friends ?? [];
  const c = categoryColor[pick.category] ?? categoryColor.other;
  const kind = place?.kind ?? kindFromName(pick.name, pick.category);
  const hood = neighborhoodAt({ latitude: pick.lat, longitude: pick.lng })?.name;
  const walk = pick.distance_from === 'you' && pick.walk_min ? (pick.walk_min > 25 ? `${((pick.distance_m ?? 0) / 1609).toFixed(1)} mi away` : `${pick.walk_min} min walk`) : null;
  const tag =
    yours?.status === 'been' && yours.score !== null
      ? `You gave it ${formatScore(yours.score)}`
      : yours?.status === 'want'
        ? 'On your list'
        : friends.length === 1
          ? `${first(friends[0].name)} went`
          : friends.length > 1
            ? `${friends.length} friends went`
            : 'New for you';

  const save = () => {
    const existing = place?.id ?? (pick.place_id && s.places.has(pick.place_id) ? pick.place_id : undefined);
    // Friends' places come back with our own place id; only directory ids are Foursquare ids.
    const poiId = pick.poi_id && !UUID.test(pick.poi_id) ? `fsq:${pick.poi_id}` : undefined;
    api.pinPlace({ name: pick.name, category: pick.category, coord: { latitude: pick.lat, longitude: pick.lng }, score: null, existingPlaceId: existing, poiId });
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  return (
    <Animated.View entering={FadeInDown.delay(120 + index * 90).duration(320)}>
      <Pressable
        onPress={() => onShow(pick, place)}
        style={({ pressed }) => [styles.pick, { borderBottomColor: last ? 'transparent' : p.hairline, opacity: pressed ? 0.7 : 1 }]}
      >
        {pick.slot ? (
          <View style={styles.slot}>
            <Text style={[styles.slotText, { color: p.ink }]}>{pick.slot}</Text>
            <View style={[styles.slotRule, { backgroundColor: p.hairline }]} />
          </View>
        ) : null}
        <View style={styles.pickTop}>
          <View style={[styles.pickGlyph, { backgroundColor: c + '1F' }]}>
            <CategoryGlyph category={pick.category} kind={kind} size={17} color={c} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.pickName, { color: p.ink }]} numberOfLines={2}>
              {pick.name}
            </Text>
            <Text style={[styles.pickMeta, { color: p.ink2 }]} numberOfLines={1}>
              {[kindLabel(kind, pick.category, categoryLabel), hood, walk].filter(Boolean).join(' · ')}
            </Text>
          </View>
          {yours?.status !== 'been' && yours?.status !== 'want' && !mine && (
            <Pressable onPress={save} hitSlop={10} accessibilityLabel={`Save ${pick.name} to your list`} style={[styles.save, { borderColor: p.hairline }]}>
              <Icon name="bookmark-outline" size={17} color={p.ink} />
            </Pressable>
          )}
        </View>

        <View style={styles.pickBody}>
          <Text style={[styles.why, { color: p.ink }]}>{pick.why}</Text>
          <WhoWent s={s} friends={friends} />
          {pick.like ? <Text style={[styles.like, { color: p.ink2 }]}>{pick.like}</Text> : null}
          {pick.vibe ? <Text style={[styles.vibe, { color: p.ink3 }]}>{pick.vibe}</Text> : null}

          {(pick.hours || pick.booking || pick.reviews) && (
            <View style={styles.facts}>
              {pick.hours ? <Fact icon="clock-outline">{pick.hours}</Fact> : null}
              {pick.booking ? <Fact icon="calendar-check-outline">{pick.booking}</Fact> : null}
              {pick.reviews ? <Fact icon="star-outline">{pick.reviews}</Fact> : null}
            </View>
          )}
          {pick.review_note ? <Text style={[styles.reviewNote, { color: p.ink2 }]}>“{pick.review_note}”</Text> : null}

          {pick.cost_pp ? (
            <View style={styles.costRow}>
              <Text style={[styles.cost, { color: p.ink }]}>≈ ${pick.cost_pp} a person</Text>
              <FitTag fit={pick.fit} budget={budget} />
            </View>
          ) : null}
          {pick.cost_pp && pick.cost_note ? <Text style={[styles.costNote, { color: p.ink3 }]}>{pick.cost_note}</Text> : null}
          <View style={{ marginTop: 10 }}>
            <Postmark>{tag}</Postmark>
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingTop: 2 },
  title: { ...fonts.display, fontSize: 32, lineHeight: 36, letterSpacing: -1, marginTop: 2 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginTop: 14, paddingLeft: 14, paddingRight: 6, minHeight: 50, borderRadius: radius.lg },
  input: { flex: 1, fontSize: 16.5, minHeight: 48 },
  send: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  examples: { paddingHorizontal: 18, marginTop: 10 },
  consent: { marginHorizontal: 16, marginTop: 14, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth },
  consentTitle: { ...fonts.display, fontSize: 22, letterSpacing: -0.4 },
  consentBody: { fontSize: 14.5, lineHeight: 21, marginTop: 8 },
  consentYes: { height: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  consentYesText: { fontSize: 16 },
  consentLinks: { flexDirection: 'row', justifyContent: 'center', gap: 22, marginTop: 12 },
  consentLink: { fontSize: 14, textDecorationLine: 'underline' },
  example: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, borderBottomWidth: StyleSheet.hairlineWidth },
  exampleText: { ...fonts.quote, flex: 1, fontSize: 16.5, lineHeight: 22 },
  asked: { ...fonts.quote, paddingHorizontal: 18, marginTop: 16, fontSize: 16, lineHeight: 22 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingVertical: 18 },
  loadingText: { fontSize: 15, flex: 1 },
  error: { marginHorizontal: 16, marginTop: 14, padding: 14, borderRadius: radius.md },
  errorText: { fontSize: 15, lineHeight: 21 },
  sample: { paddingHorizontal: 18, marginTop: 14 },
  taste: { marginHorizontal: 18, marginTop: 16, paddingLeft: 12, borderLeftWidth: 2, gap: 4 },
  tasteText: { ...fonts.quote, fontSize: 17, lineHeight: 23, letterSpacing: -0.2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 18, marginTop: 14 },
  chip: { paddingHorizontal: 11, height: 30, justifyContent: 'center', borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth },
  chipText: { fontSize: 13.5 },
  reply: { ...fonts.quote, fontSize: 20, lineHeight: 27, letterSpacing: -0.3, paddingHorizontal: 18, marginTop: 14, marginBottom: 4 },
  pick: { marginHorizontal: 18, paddingVertical: 18, borderBottomWidth: StyleSheet.hairlineWidth },
  slot: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  slotText: { fontSize: 12, letterSpacing: 1.2, textTransform: 'uppercase' },
  slotRule: { flex: 1, height: StyleSheet.hairlineWidth },
  pickTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  pickGlyph: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  pickName: { ...fonts.display, fontSize: 22, lineHeight: 26, letterSpacing: -0.5 },
  pickMeta: { fontSize: 13.5, marginTop: 2 },
  pickBody: { paddingLeft: 48, marginTop: 8 },
  why: { fontSize: 15, lineHeight: 21 },
  who: { marginTop: 10, gap: 6 },
  whoRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  whoOne: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  whoName: { fontSize: 13.5 },
  whoNote: { ...fonts.quote, fontSize: 14.5, lineHeight: 20 },
  like: { ...fonts.quote, fontSize: 15, lineHeight: 21, marginTop: 10 },
  vibe: { fontSize: 13, marginTop: 3, letterSpacing: 0.1 },
  facts: { marginTop: 10, gap: 4 },
  fact: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  factText: { fontSize: 13.5, lineHeight: 19, flex: 1 },
  reviewNote: { ...fonts.quote, fontSize: 14.5, lineHeight: 20, marginTop: 4, paddingLeft: 21 },
  costRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  cost: { fontSize: 15.5, letterSpacing: -0.2 },
  fit: { paddingHorizontal: 8, height: 22, borderRadius: 11, justifyContent: 'center' },
  fitText: { fontSize: 12 },
  costNote: { fontSize: 12.5, marginTop: 2 },
  save: { width: 34, height: 34, borderRadius: 17, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  sendPlan: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 48, borderRadius: radius.pill, marginHorizontal: 18, marginTop: 6 },
  sendPlanText: { fontSize: 16, letterSpacing: -0.2 },
  followUps: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 18, marginTop: 16 },
  followUp: { paddingHorizontal: 13, height: 34, justifyContent: 'center', borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth },
  followUpText: { fontSize: 14 },
  memory: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginTop: 16, paddingHorizontal: 12, paddingVertical: 10, borderRadius: radius.md },
  kept: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 14 },
  memoryText: { fontSize: 13.5, lineHeight: 19, flex: 1 },
  memoryForget: { fontSize: 13.5, textDecorationLine: 'underline' },
  left: { paddingHorizontal: 18, paddingVertical: 16 },
  leftText: { fontSize: 13.5 },
});
