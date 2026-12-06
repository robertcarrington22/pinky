// Your month in New York (proposal 4, Oct 21, 2026): /recap?month=2026-10. A card set like a
// magazine page: the month in big serif type, then what it held, in words and big numbers
// (lib/recap), never a chart. Share turns the card into an image (react-native-view-shot) for
// Messages or a story. Just me places never appear on it.
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useRef } from 'react';
import { Platform, Pressable, ScrollView, Share, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/Glass';
import { Icon } from '@/components/Glyph';
import { Logo } from '@/components/Logo';
import { Text } from '@/components/Text';
import { useStore } from '@/data/store';
import { CITY } from '@/lib/city';
import { monthName } from '@/lib/dates';
import { heatText } from '@/lib/heat';
import { neighborhoodById } from '@/lib/neighborhoods';
import { monthRecap } from '@/lib/recap';
import { formatScore } from '@/lib/score';
import { namesList } from '@/lib/plan';
import { fonts, radius, usePalette } from '@/theme';

export default function RecapScreen() {
  const { month = new Date().toISOString().slice(0, 7) } = useLocalSearchParams<{ month?: string }>();
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const meId = useStore((s) => s.meId);
  const people = useStore((s) => s.people);
  const visits = useStore((s) => s.visits);
  const thoughts = useStore((s) => s.thoughts);
  const places = useStore((s) => s.places);
  const card = useRef<View>(null);
  const r = useMemo(() => monthRecap(meId, visits, thoughts, places, month, (id) => neighborhoodById(id)?.name), [meId, visits, thoughts, places, month]);
  const handle = people.find((x) => x.id === meId)?.handle;
  const name = monthName(`${month}-01`);
  const hoods = r.newHoods.length > 4 ? [...r.newHoods.slice(0, 3), `${r.newHoods.length - 3} more`] : r.newHoods;

  const share = async () => {
    const text = `My ${name} in ${CITY.name}: ${r.newPlaces} new ${r.newPlaces === 1 ? 'place' : 'places'}${r.best ? `, and the best was ${r.best.place.name}` : ''}. On Pinky.`;
    if (Platform.OS === 'web') return Share.share({ message: text }).catch(() => undefined);
    try {
      const { captureRef } = await import('react-native-view-shot');
      const uri = await captureRef(card, { format: 'png', quality: 1, result: 'tmpfile' });
      await Share.share({ url: uri, message: text });
    } catch {
      await Share.share({ message: text }).catch(() => undefined);
    }
  };

  return (
    <ScrollView style={{ backgroundColor: p.bg }} contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40 }}>
      <View style={styles.top}>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back">
          <Glass style={styles.backGlass} intensity={60}>
            <Icon name="chevron-left" size={24} color={p.ink} />
          </Glass>
        </Pressable>
        {r.newPlaces > 0 && (
          <Pressable onPress={share} hitSlop={10} accessibilityRole="button" accessibilityLabel="Share your month">
            <Glass style={styles.shareGlass} intensity={60}>
              <Icon name="export-variant" size={18} color={p.ink} />
              <Text style={[styles.shareText, { color: p.ink }]}>Share</Text>
            </Glass>
          </Pressable>
        )}
      </View>

      {/* The card: what Share turns into an image. */}
      <View ref={card} collapsable={false} style={[styles.card, { backgroundColor: p.bg }]}>
        <Logo size={22} />
        {/* One line, always: "September" steps down so it never breaks mid-word. */}
        <Text style={[styles.month, monthFit(name, width - 48), { color: p.ink }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
          {name}
        </Text>
        <Text style={[styles.inCity, { color: p.ink2 }]}>in {CITY.name}</Text>

        {r.newPlaces === 0 ? (
          <Text style={[styles.quiet, { color: p.ink2 }]}>Nothing new on your map in {name}. Next month, then.</Text>
        ) : (
          <>
            <Fact big={String(r.newPlaces)} label={r.newPlaces === 1 ? 'new place' : 'new places'} />
            {r.newHoods.length > 0 && (
              <Fact big={String(r.newHoods.length)} label={r.newHoods.length === 1 ? 'new neighborhood' : 'new neighborhoods'} detail={namesList(hoods)} />
            )}
            {r.best && (
              <View style={[styles.fact, { borderTopColor: p.hairline }]}>
                <Text style={[styles.label, { color: p.ink2 }]}>Your best</Text>
                <View style={styles.bestRow}>
                  <Text style={[styles.bestName, { color: p.ink }]} numberOfLines={2}>
                    {r.best.place.name}
                  </Text>
                  <Text style={[styles.bestScore, { color: heatText(r.best.score, p.bg, p.ink) }]}>{formatScore(r.best.score)}</Text>
                </View>
              </View>
            )}
            {r.back && (
              <View style={[styles.fact, { borderTopColor: p.hairline }]}>
                <Text style={[styles.label, { color: p.ink2 }]}>You kept going back to</Text>
                <Text style={[styles.bestName, { color: p.ink }]}>{r.back.place.name}</Text>
              </View>
            )}
            {(r.checkedOff > 0 || r.notes > 0) && (
              <Text style={[styles.small, { color: p.ink2, borderTopColor: p.hairline }]}>
                {[r.checkedOff > 0 ? `${r.checkedOff} checked off your list` : null, r.notes > 0 ? `${r.notes} ${r.notes === 1 ? 'note' : 'notes'} written` : null].filter(Boolean).join(' · ')}
              </Text>
            )}
          </>
        )}
        {handle && <Text style={[styles.handle, { color: p.ink3 }]}>@{handle} on Pinky</Text>}
      </View>
    </ScrollView>
  );
}

/** The month's size: 76 when it fits on one line, smaller for the long ones. */
function monthFit(name: string, width: number) {
  const size = Math.min(76, Math.floor(width / (name.length * 0.63)));
  return { fontSize: size, lineHeight: size + 2, letterSpacing: (-3 * size) / 76 };
}

function Fact({ big, label, detail }: { big: string; label: string; detail?: string }) {
  const p = usePalette();
  return (
    <View style={[styles.fact, { borderTopColor: p.hairline }]}>
      <View style={styles.factRow}>
        <Text style={[styles.big, { color: p.ink }]}>{big}</Text>
        <Text style={[styles.factLabel, { color: p.ink }]}>{label}</Text>
      </View>
      {detail ? <Text style={[styles.detail, { color: p.ink2 }]}>{detail}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginHorizontal: 14 },
  backGlass: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  shareGlass: { height: 38, paddingHorizontal: 14, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', gap: 6 },
  shareText: { fontSize: 15 },
  card: { marginTop: 8, paddingHorizontal: 24, paddingTop: 28, paddingBottom: 30 },
  month: { ...fonts.display, fontSize: 76, lineHeight: 78, letterSpacing: -3, marginTop: 22 },
  inCity: { ...fonts.display, fontSize: 28, lineHeight: 32, letterSpacing: -0.8 },
  quiet: { fontSize: 17, lineHeight: 24, marginTop: 28 },
  fact: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 22, paddingTop: 14 },
  factRow: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  big: { ...fonts.display, fontSize: 64, lineHeight: 66, letterSpacing: -2.5 },
  factLabel: { ...fonts.display, fontSize: 24, lineHeight: 28, letterSpacing: -0.5, flexShrink: 1 },
  detail: { fontSize: 15.5, lineHeight: 21, marginTop: 4 },
  label: { fontSize: 14 },
  bestRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, marginTop: 4 },
  bestName: { ...fonts.display, fontSize: 30, lineHeight: 34, letterSpacing: -0.8, flexShrink: 1 },
  bestScore: { ...fonts.display, fontSize: 56, lineHeight: 58, letterSpacing: -2 },
  small: { fontSize: 15, marginTop: 22, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth },
  handle: { fontSize: 13.5, marginTop: 30 },
});
