// Plan with friends (proposal 3, Oct 21, 2026): pick the friends, and Pinky lays out the places
// worth a vote (lib/plan): on more than one of your lists, or loved by one of you and new to
// the others. Keep the ones you like (the best four start ticked), name it, and send the link
// to the group chat. Anyone can vote on it, Pinky or not. /plan/new?with=ID starts with a friend.
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { Glass } from '@/components/Glass';
import { CategoryGlyph, Icon } from '@/components/Glyph';
import { Text, TextInput } from '@/components/Text';
import { shareInvite } from '@/data/invite';
import { api, useStore } from '@/data/store';
import { Empty, SectionLabel } from '@/features/sheet/ui';
import { kindLabel } from '@/lib/kinds';
import { LIST_TITLE_MAX } from '@/lib/lists';
import { neighborhoodById } from '@/lib/neighborhoods';
import { OUTING } from '@/lib/moments';
import { planCandidates, planShareText, planTitle } from '@/lib/plan';
import { categoryColor, categoryLabel, fonts, radius, usePalette } from '@/theme';

const MAX_FRIENDS = 5;
const MAX_OPTIONS = 6;

export default function NewPlan() {
  const params = useLocalSearchParams<{ with?: string }>();
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const meId = useStore((s) => s.meId);
  const people = useStore((s) => s.people);
  const places = useStore((s) => s.places);
  const visits = useStore((s) => s.visits);
  const friends = useMemo(() => people.filter((x) => x.id !== meId), [people, meId]);
  const [picked, setPicked] = useState<string[]>(() => (params.with && friends.some((f) => f.id === params.with) ? [params.with] : []));
  const nameOf = (id: string) => people.find((x) => x.id === id)?.name ?? '';
  const candidates = useMemo(
    () =>
      picked.length
        ? planCandidates([meId, ...picked], meId, visits, (id) => people.find((x) => x.id === id)?.name ?? '', 8, (id) => {
            const pl = places.get(id);
            return !!pl && OUTING.includes(pl.category);
          })
        : [],
    [picked, meId, visits, people, places],
  );
  // Ticked options: the best four, until you change them.
  const [ticked, setTicked] = useState<Set<string> | null>(null);
  const chosen = ticked ?? new Set(candidates.slice(0, 4).map((c) => c.placeId));
  const [title, setTitle] = useState<string | null>(null);
  const shownTitle = title ?? planTitle(picked.map(nameOf));

  const tick = () => Platform.OS !== 'web' && Haptics.selectionAsync();
  const toggleFriend = (id: string) => {
    tick();
    setTicked(null);
    setPicked((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : xs.length >= MAX_FRIENDS ? xs : [...xs, id]));
  };
  const toggleOption = (id: string) => {
    tick();
    const next = new Set(chosen);
    if (next.has(id)) next.delete(id);
    else if (next.size < MAX_OPTIONS) next.add(id);
    setTicked(next);
  };
  const send = async () => {
    const ids = candidates.map((c) => c.placeId).filter((id) => chosen.has(id));
    const plan = api.createPlan(shownTitle, picked, ids);
    if (!plan) return;
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    await Share.share({ message: planShareText(plan.title, plan.slug) }).catch(() => undefined);
    router.replace({ pathname: '/plan/[id]', params: { id: plan.id } });
  };

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 110 }} keyboardShouldPersistTaps="handled">
        <View style={styles.top}>
          <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back">
            <Glass style={styles.backGlass} intensity={60}>
              <Icon name="chevron-left" size={24} color={p.ink} />
            </Glass>
          </Pressable>
        </View>
        <View style={styles.head}>
          <Text style={[styles.title, { color: p.ink }]}>Where should we go?</Text>
          <Text style={[styles.lede, { color: p.ink2 }]}>Pick who’s coming. Pinky finds the places worth a vote, and everyone votes from a link, Pinky or not.</Text>
        </View>

        <SectionLabel>Who’s coming</SectionLabel>
        {friends.length === 0 ? (
          <View style={styles.pad}>
            <Text style={[styles.lede, { color: p.ink2 }]}>Plans pick from your friends’ maps. Invite a friend first.</Text>
            <Pressable onPress={() => shareInvite(people.find((x) => x.id === meId)?.handle)} hitSlop={8} accessibilityRole="button">
              <Text style={[styles.link, { color: p.ink }]}>Invite a friend</Text>
            </Pressable>
          </View>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.faces}>
            {friends.map((f) => {
              const on = picked.includes(f.id);
              return (
                <Pressable
                  key={f.id}
                  onPress={() => toggleFriend(f.id)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  style={({ pressed }) => [styles.face, { opacity: pressed ? 0.7 : 1 }]}
                >
                  <View style={[styles.ring, { borderColor: on ? p.ink : 'transparent' }]}>
                    <Avatar person={f} size={48} glow={false} />
                  </View>
                  <Text style={[styles.faceName, { color: on ? p.ink : p.ink2 }]} numberOfLines={1}>
                    {f.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        {picked.length > 0 && (
          <>
            <SectionLabel>Places to vote on</SectionLabel>
            {candidates.length === 0 && <Empty>Nothing in common yet: no place on more than one of your lists, and none one of you loved that’s new to the rest. Add a few to your lists and try again.</Empty>}
            {candidates.map((c) => {
              const pl = places.get(c.placeId)!;
              const on = chosen.has(c.placeId);
              const col = categoryColor[pl.category];
              return (
                <Pressable
                  key={c.placeId}
                  onPress={() => toggleOption(c.placeId)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  style={({ pressed }) => [styles.option, { borderBottomColor: p.hairline }, pressed && { backgroundColor: p.fill }]}
                >
                  <View style={[styles.box, on ? { backgroundColor: p.ink, borderColor: p.ink } : { borderColor: p.ink3 }]}>{on && <Icon name="check-bold" size={14} color={p.bg} />}</View>
                  <View style={[styles.glyph, { backgroundColor: col + '1F' }]}>
                    <CategoryGlyph category={pl.category} kind={pl.kind} size={15} color={col} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.optName, { color: p.ink }]} numberOfLines={1}>
                      {pl.name}
                    </Text>
                    <Text style={[styles.optWhy, { color: p.ink2 }]} numberOfLines={1}>
                      {[c.why, kindLabel(pl.kind, pl.category, categoryLabel), neighborhoodById(pl.neighborhoodId)?.name].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                </Pressable>
              );
            })}

            {candidates.length > 0 && (
              <>
                <SectionLabel>Call it</SectionLabel>
                <View style={[styles.input, { backgroundColor: p.fill }]}>
                  <TextInput
                    value={shownTitle}
                    onChangeText={setTitle}
                    maxLength={LIST_TITLE_MAX}
                    style={[styles.inputText, { color: p.ink }]}
                    accessibilityLabel="Plan name"
                  />
                </View>
              </>
            )}
          </>
        )}
      </ScrollView>

      {picked.length > 0 && chosen.size > 0 && candidates.length > 0 && (
        <View style={[styles.bar, { paddingBottom: insets.bottom + 12, backgroundColor: p.bg, borderTopColor: p.hairline }]}>
          <Pressable onPress={send} accessibilityRole="button" style={({ pressed }) => [styles.send, { backgroundColor: p.ink, opacity: pressed ? 0.85 : 1 }]}>
            <Icon name="send-outline" size={18} color={p.bg} />
            <Text style={[styles.sendText, { color: p.bg }]}>Send {chosen.size} {chosen.size === 1 ? 'place' : 'places'} to the group</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', marginHorizontal: 14 },
  backGlass: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  head: { paddingHorizontal: 20, marginTop: 14 },
  title: { ...fonts.display, fontSize: 36, lineHeight: 41, letterSpacing: -1.2 },
  lede: { fontSize: 15.5, lineHeight: 21, marginTop: 6 },
  pad: { paddingHorizontal: 20, gap: 8 },
  link: { fontSize: 15, textDecorationLine: 'underline' },
  faces: { paddingHorizontal: 16, gap: 14 },
  face: { alignItems: 'center', width: 64, gap: 6 },
  ring: { borderWidth: 2, borderRadius: 30, padding: 2 },
  faceName: { fontSize: 13 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  box: { width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  glyph: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  optName: { fontSize: 16.5 },
  optWhy: { fontSize: 13, marginTop: 1 },
  input: { marginHorizontal: 20, borderRadius: radius.md, paddingHorizontal: 14, minHeight: 48, justifyContent: 'center' },
  inputText: { fontSize: 17, paddingVertical: 10 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 12, paddingHorizontal: 20, borderTopWidth: StyleSheet.hairlineWidth },
  send: { height: 52, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  sendText: { fontSize: 16.5 },
});
