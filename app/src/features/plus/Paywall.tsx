// The Places+ paywall, in the sheet: what planning search does (with the kind of request it
// answers), two plans, one ink button. Quiet, like the rest of the app: no gradients, no
// countdowns, no badges shouting. Mock billing for now (data/plus.ts).
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { Icon, type IconName } from '@/components/Glyph';
import { Postmark } from '@/components/Signature';
import { Text } from '@/components/Text';
import { plus, PRICES, usePlus } from '@/data/plus';
import { fonts, radius, usePalette } from '@/theme';

const PERKS: { icon: IconName; title: string; body: string }[] = [
  { icon: 'tag-outline', title: 'Plans around your budget', body: 'Real menu prices, tax and tip in, per person.' },
  { icon: 'heart-outline', title: 'Knows your taste', body: 'Your scores, your list, and your friends’ 9s and 10s.' },
  { icon: 'map-marker-outline', title: 'Lands on your map', body: 'Every pick is a real place you can save in a tap.' },
];

type Props = {
  /** What they typed, shown back as the example when there is one. */
  query?: string;
  onClose: () => void;
  /** Subscribed (or chose a free plan): carry on to the plan. */
  onContinue: () => void;
};

export function Paywall({ query, onClose, onContinue }: Props) {
  const p = usePalette();
  const { freeLeft } = usePlus();
  const [yearly, setYearly] = useState(true);
  const example = query?.trim() || 'Italian in the West Village, $75 a person for two drinks and an entrée.';

  const start = () => {
    plus.startTrial();
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onContinue();
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.top}>
        <Postmark>Places+</Postmark>
        <Pressable onPress={onClose} hitSlop={12} style={[styles.close, { backgroundColor: p.fill }]} accessibilityLabel="Not now">
          <Icon name="close" size={17} color={p.ink2} />
        </Pressable>
      </View>

      <Animated.Text entering={FadeInDown.duration(320)} style={[styles.title, { color: p.ink }]}>
        Ask New York for exactly what you want.
      </Animated.Text>
      <Text style={[styles.example, { color: p.ink2 }]}>“{example}”</Text>

      <View style={[styles.perks, { borderColor: p.hairline }]}>
        {PERKS.map((k) => (
          <View key={k.title} style={styles.perk}>
            <Icon name={k.icon} size={19} color={p.ink} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.perkTitle, { color: p.ink }]}>{k.title}</Text>
              <Text style={[styles.perkBody, { color: p.ink2 }]}>{k.body}</Text>
            </View>
          </View>
        ))}
      </View>

      <View style={styles.plans}>
        <Plan on={yearly} onPress={() => setYearly(true)} label="Yearly" price={PRICES.yearly} sub={`${PRICES.yearlyPerMonth} a month`} note="Best value" />
        <Plan on={!yearly} onPress={() => setYearly(false)} label="Monthly" price={PRICES.monthly} sub="a month" />
      </View>

      <Pressable
        onPress={start}
        accessibilityRole="button"
        style={({ pressed }) => [styles.cta, { backgroundColor: p.ink, transform: [{ scale: pressed ? 0.98 : 1 }] }]}
      >
        <Text style={[styles.ctaText, { color: p.bg }]}>Try {PRICES.trialDays} days free</Text>
      </Pressable>
      <Text style={[styles.fine, { color: p.ink3 }]}>
        Then {yearly ? `${PRICES.yearly} a year` : `${PRICES.monthly} a month`}. Cancel anytime in Settings.
      </Text>

      <View style={styles.links}>
        {freeLeft > 0 ? (
          <Pressable onPress={onContinue} hitSlop={8} accessibilityRole="button">
            <Text style={[styles.link, { color: p.ink }]}>
              Use a free plan ({freeLeft} left)
            </Text>
          </Pressable>
        ) : (
          <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button">
            <Text style={[styles.link, { color: p.ink2 }]}>Not now</Text>
          </Pressable>
        )}
        <Pressable onPress={() => undefined} hitSlop={8} accessibilityRole="button">
          <Text style={[styles.link, { color: p.ink2 }]}>Restore purchases</Text>
        </Pressable>
      </View>
    </View>
  );
}

function Plan({ on, onPress, label, price, sub, note }: { on: boolean; onPress: () => void; label: string; price: string; sub: string; note?: string }) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      style={[styles.plan, { borderColor: on ? p.ink : p.hairline, borderWidth: on ? 1.5 : StyleSheet.hairlineWidth }]}
    >
      <View style={styles.planTop}>
        <Text style={[styles.planLabel, { color: p.ink2 }]}>{label}</Text>
        {note && <Text style={[styles.planNote, { color: p.ink }]}>{note}</Text>}
      </View>
      <Text style={[styles.planPrice, { color: p.ink }]}>{price}</Text>
      <Text style={[styles.planSub, { color: p.ink3 }]}>{sub}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 12 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  close: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  title: { ...fonts.display, fontSize: 33, lineHeight: 37, letterSpacing: -1, marginTop: 10 },
  example: { ...fonts.quote, fontSize: 17, lineHeight: 24, marginTop: 10 },
  perks: { marginTop: 18, paddingTop: 16, gap: 14, borderTopWidth: StyleSheet.hairlineWidth },
  perk: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  perkTitle: { fontSize: 16, letterSpacing: -0.2 },
  perkBody: { fontSize: 14, lineHeight: 19, marginTop: 1 },
  plans: { flexDirection: 'row', gap: 10, marginTop: 22 },
  plan: { flex: 1, padding: 14, borderRadius: radius.md },
  planTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  planLabel: { fontSize: 13.5 },
  planNote: { fontSize: 11, letterSpacing: 0.8, textTransform: 'uppercase' },
  planPrice: { ...fonts.display, fontSize: 26, letterSpacing: -0.6, marginTop: 6 },
  planSub: { fontSize: 13, marginTop: 1 },
  cta: { height: 52, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', marginTop: 18 },
  ctaText: { fontSize: 17, letterSpacing: -0.2 },
  fine: { fontSize: 12.5, textAlign: 'center', marginTop: 8 },
  links: { flexDirection: 'row', justifyContent: 'center', gap: 22, marginTop: 14 },
  link: { fontSize: 14.5, textDecorationLine: 'underline' },
});
