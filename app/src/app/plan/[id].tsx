// A plan with friends you sent (proposal 3, Oct 21, 2026): the places, who voted for each (from
// the link's page data, refreshed when you open it or pull), Share the link again, and "Go with
// it": the place goes on your list and to every Pinky friend on the plan, landing on their Home.
import * as Haptics from 'expo-haptics';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Platform, Pressable, RefreshControl, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/Glass';
import { CategoryGlyph, Icon } from '@/components/Glyph';
import { Text } from '@/components/Text';
import { fetchPlanVotes, type PlanVotes } from '@/data/plans';
import { api, useStore } from '@/data/store';
import { openOnMap } from '@/features/map/openOnMap';
import { Empty } from '@/features/sheet/ui';
import { kindLabel } from '@/lib/kinds';
import { neighborhoodById } from '@/lib/neighborhoods';
import { namesList, planShareText } from '@/lib/plan';
import { categoryColor, categoryLabel, fonts, radius, usePalette } from '@/theme';

export default function PlanScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const plans = useStore((s) => s.plans);
  const places = useStore((s) => s.places);
  const people = useStore((s) => s.people);
  const plan = (plans ?? []).find((x) => x.id === id);
  const [votes, setVotes] = useState<PlanVotes | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!plan) return;
    setLoading(true);
    setVotes(await fetchPlanVotes(plan).catch(() => null));
    setLoading(false);
  }, [plan]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (!plan) {
    return (
      <View style={{ flex: 1, backgroundColor: p.bg, paddingTop: insets.top + 8 }}>
        <Back />
        <Empty>This plan is gone.</Empty>
      </View>
    );
  }
  const friendNames = plan.friendIds.map((f) => people.find((x) => x.id === f)?.name).filter((n): n is string => !!n);
  const count = (placeId: string) => votes?.get(placeId)?.length ?? 0;
  const ordered = [...plan.placeIds].sort((a, b) => count(b) - count(a));
  const top = ordered[0] && count(ordered[0]) > 0 ? ordered[0] : null;
  const share = () => Share.share({ message: planShareText(plan.title, plan.slug) }).catch(() => undefined);
  const goWith = (placeId: string) => {
    const name = places.get(placeId)?.name ?? 'it';
    const go = () => {
      api.choosePlan(plan.id, placeId);
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    };
    if (Platform.OS === 'web') return go();
    Alert.alert(`Go with ${name}?`, friendNames.length ? `It goes on your list, and to ${namesList(friendNames)}.` : 'It goes on your list.', [
      { text: 'Cancel', style: 'cancel' },
      { text: `Go with ${name}`, onPress: go },
    ]);
  };
  const chosen = plan.chosenId ? places.get(plan.chosenId) : undefined;

  return (
    <ScrollView
      style={{ backgroundColor: p.bg }}
      contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40 }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
    >
      <View style={styles.top}>
        <Back />
        <Pressable onPress={share} hitSlop={10} accessibilityRole="button" accessibilityLabel="Share the link again">
          <Glass style={styles.shareGlass} intensity={60}>
            <Icon name="export-variant" size={18} color={p.ink} />
            <Text style={[styles.shareText, { color: p.ink }]}>Share</Text>
          </Glass>
        </Pressable>
      </View>
      <View style={styles.head}>
        <Text style={[styles.title, { color: p.ink }]}>{plan.title}</Text>
        <Text style={[styles.lede, { color: p.ink2 }]}>
          {chosen
            ? `You’re going to ${chosen.name}.${friendNames.length ? ` ${namesList(friendNames)} ${friendNames.length === 1 ? 'has' : 'have'} it on their Home.` : ''}`
            : votes === null
              ? 'Votes show here once the link has been opened.'
              : top
                ? `${places.get(top)?.name} is ahead.`
                : 'No votes yet. Send the link to the group chat.'}
        </Text>
      </View>

      {ordered.map((placeId) => {
        const pl = places.get(placeId);
        if (!pl) return null;
        const names = votes?.get(placeId) ?? [];
        const col = categoryColor[pl.category];
        const isChosen = plan.chosenId === placeId;
        return (
          <View key={placeId} style={[styles.option, { borderBottomColor: p.hairline }]}>
            <Pressable onPress={() => openOnMap({ place: placeId })} style={({ pressed }) => [styles.optMain, pressed && { opacity: 0.7 }]} accessibilityRole="button">
              <View style={[styles.glyph, { backgroundColor: col + '1F' }]}>
                <CategoryGlyph category={pl.category} kind={pl.kind} size={15} color={col} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.optName, { color: p.ink }]} numberOfLines={1}>
                  {pl.name}
                </Text>
                <Text style={[styles.optMeta, { color: p.ink2 }]} numberOfLines={1}>
                  {[kindLabel(pl.kind, pl.category, categoryLabel), neighborhoodById(pl.neighborhoodId)?.name].filter(Boolean).join(' · ')}
                </Text>
                {names.length > 0 && (
                  <Text style={[styles.voters, { color: p.ink }]} numberOfLines={2}>
                    {namesList(names)}
                  </Text>
                )}
              </View>
              <Text style={[styles.count, { color: names.length ? p.ink : p.ink3 }]}>{names.length}</Text>
            </Pressable>
            {!plan.chosenId && (
              <Pressable onPress={() => goWith(placeId)} hitSlop={6} accessibilityRole="button" style={({ pressed }) => [styles.go, { borderColor: p.hairline, opacity: pressed ? 0.6 : 1 }]}>
                <Text style={[styles.goText, { color: p.ink }]}>Go with it</Text>
              </Pressable>
            )}
            {isChosen && (
              <View style={[styles.go, { backgroundColor: p.ink, borderColor: p.ink }]}>
                <Text style={[styles.goText, { color: p.bg }]}>Going</Text>
              </View>
            )}
          </View>
        );
      })}

      <Pressable
        onPress={() => {
          api.deletePlan(plan.id);
          router.back();
        }}
        hitSlop={8}
        style={styles.delete}
        accessibilityRole="button"
      >
        <Text style={[styles.deleteText, { color: p.ink2 }]}>Delete this plan</Text>
      </Pressable>
    </ScrollView>
  );
}

function Back() {
  const p = usePalette();
  return (
    <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back">
      <Glass style={styles.backGlass} intensity={60}>
        <Icon name="chevron-left" size={24} color={p.ink} />
      </Glass>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginHorizontal: 14 },
  backGlass: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  shareGlass: { height: 38, paddingHorizontal: 14, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', gap: 6 },
  shareText: { fontSize: 15 },
  head: { paddingHorizontal: 20, marginTop: 14, marginBottom: 10 },
  title: { ...fonts.display, fontSize: 34, lineHeight: 39, letterSpacing: -1.1 },
  lede: { fontSize: 15.5, lineHeight: 21, marginTop: 6 },
  option: { paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
  optMain: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  glyph: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  optName: { ...fonts.display, fontSize: 20, lineHeight: 24 },
  optMeta: { fontSize: 13, marginTop: 1 },
  voters: { fontSize: 13.5, marginTop: 4 },
  count: { ...fonts.display, fontSize: 30, minWidth: 24, textAlign: 'right' },
  go: { alignSelf: 'flex-start', marginLeft: 44, height: 32, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  goText: { fontSize: 14 },
  delete: { alignSelf: 'center', marginTop: 28, paddingVertical: 10 },
  deleteText: { fontSize: 14.5, textDecorationLine: 'underline' },
});
