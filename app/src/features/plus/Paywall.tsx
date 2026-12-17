// The Pinky+ paywall, in the sheet: what Ask Pinky does for you (with the kind of request it
// answers), what stays free, two plans, one ink button. Quiet, like the rest of the app: no
// gradients, no countdowns, no badges shouting. The copy sells the specifics: your taste, your
// friends weighed by how they rate, checked before you go, a plan not a list (docs/DESIGN.md
// §13). Live builds sell through the App Store (data/billing.ts), with StoreKit's localized
// prices and trial eligibility; the demo flips a flag (data/plus.ts). App Review 3.1.2
// wants the plan's name, length and price, Restore purchases, and working Terms and Privacy
// links on this screen.
import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { CloseButton } from '@/components/CloseButton';
import { Icon, type IconName } from '@/components/Glyph';
import { Postmark } from '@/components/Signature';
import { Text } from '@/components/Text';
import { choose } from '@/components/choose';
import { plans as storePlans, STORE_ON, type StorePlan } from '@/data/billing';
import { LINKS } from '@/data/links';
import { plus, PRICES, usePlus } from '@/data/plus';
import { fonts, radius, usePalette } from '@/theme';

const PERKS: { icon: IconName; title: string; body: string }[] = [
  { icon: 'heart-outline', title: 'It knows your taste', body: 'Your 9s, your notes, and what you’ve told it.' },
  { icon: 'account-multiple-outline', title: 'Plans with your friends', body: 'Their scores, weighed by how alike you rate.' },
  { icon: 'clock-check-outline', title: 'Checked before you go', body: 'Open then, walk-in or booking, real prices.' },
  { icon: 'map-marker-path', title: 'A plan, not a list', body: 'Stops in order, on your map, sent in a tap.' },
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
  const example = query?.trim() || 'Saturday with Mo, somewhere we’d both love, under $60 each.';

  // What the App Store sells this person (localized prices, whether the trial is still theirs).
  // Until it answers, and in the demo, the placeholder prices with the trial.
  const [store, setStore] = useState<StorePlan[] | null>(null);
  useEffect(() => {
    if (STORE_ON) void storePlans().then(setStore);
  }, []);
  const shown = (id: 'yearly' | 'monthly') =>
    store?.find((x) => x.id === id) ??
    (id === 'yearly'
      ? { id, price: PRICES.yearly, perMonth: PRICES.yearlyPerMonth, trialDays: PRICES.trialDays }
      : { id, price: PRICES.monthly, perMonth: null, trialDays: PRICES.trialDays });
  const y = shown('yearly');
  const m = shown('monthly');
  const chosen = yearly ? y : m;
  const trial = chosen.trialDays;
  const per = yearly ? `${y.price} a year` : `${m.price} a month`;

  const [restoring, setRestoring] = useState(false);
  const restore = async () => {
    setRestoring(true);
    const on = await plus.restore();
    setRestoring(false);
    if (on) return onContinue();
    choose('Nothing to restore', 'There’s no Pinky+ subscription on this Apple ID yet.', [{ label: 'OK', cancel: true }]);
  };

  const [buying, setBuying] = useState(false);
  const start = async () => {
    if (buying) return;
    setBuying(true);
    const result = await plus.subscribe(yearly ? 'yearly' : 'monthly');
    setBuying(false);
    if (result === 'cancelled') return;
    if (result === 'pending') {
      return choose('Almost there', 'Apple is still confirming your subscription. Pinky+ turns on as soon as it does.', [{ label: 'OK', cancel: true }]);
    }
    if (result === 'failed') {
      return choose('Couldn’t subscribe', 'The App Store didn’t go through. Try again in a minute.', [{ label: 'OK', cancel: true }]);
    }
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onContinue();
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.top}>
        <Postmark>Pinky+</Postmark>
        <CloseButton onPress={onClose} label="Not now" />
      </View>

      <Animated.Text entering={FadeInDown.duration(320)} style={[styles.title, { color: p.ink }]}>
        New York, planned around you.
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

      <Text style={[styles.free, { color: p.ink2 }]}>Your map, your friends’ maps and search stay free. Always.</Text>

      <View style={styles.plans}>
        <Plan on={yearly} onPress={() => setYearly(true)} label="Yearly" price={y.price} sub={y.perMonth ? `${y.perMonth} a month` : 'a year'} note="Best value" />
        <Plan on={!yearly} onPress={() => setYearly(false)} label="Monthly" price={m.price} sub="a month" />
      </View>

      <Pressable
        onPress={() => void start()}
        disabled={buying}
        accessibilityRole="button"
        accessibilityState={{ busy: buying }}
        style={({ pressed }) => [styles.cta, { backgroundColor: p.ink, opacity: buying ? 0.6 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] }]}
      >
        {/* No trial left on this Apple ID: never promise one (App Review 3.1.2). */}
        <Text style={[styles.ctaText, { color: p.bg }]}>{trial > 0 ? `Try ${trial} days free` : 'Subscribe'}</Text>
      </Pressable>
      <Text style={[styles.fine, { color: p.ink3 }]}>
        Pinky+ {yearly ? 'Yearly' : 'Monthly'}: {trial > 0 ? `${trial} days free, then ${per}` : per}. Renews
        automatically until you cancel, at least a day before it renews, in Settings.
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
        <Pressable onPress={restore} disabled={restoring} hitSlop={8} accessibilityRole="button">
          <Text style={[styles.link, { color: p.ink2, opacity: restoring ? 0.5 : 1 }]}>Restore purchases</Text>
        </Pressable>
      </View>
      <View style={styles.legal}>
        <Pressable onPress={() => void Linking.openURL(LINKS.terms)} hitSlop={8} accessibilityRole="link">
          <Text style={[styles.legalText, { color: p.ink3 }]}>Terms of Use</Text>
        </Pressable>
        <Pressable onPress={() => void Linking.openURL(LINKS.privacy)} hitSlop={8} accessibilityRole="link">
          <Text style={[styles.legalText, { color: p.ink3 }]}>Privacy Policy</Text>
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
  title: { ...fonts.display, fontSize: 33, lineHeight: 37, letterSpacing: -1, marginTop: 10 },
  example: { ...fonts.quote, fontSize: 17, lineHeight: 24, marginTop: 10 },
  perks: { marginTop: 16, paddingTop: 14, gap: 12, borderTopWidth: StyleSheet.hairlineWidth },
  perk: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  perkTitle: { fontSize: 16, letterSpacing: -0.2 },
  perkBody: { fontSize: 14, lineHeight: 19, marginTop: 1 },
  free: { fontSize: 13.5, lineHeight: 19, marginTop: 16 },
  plans: { flexDirection: 'row', gap: 10, marginTop: 16 },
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
  legal: { flexDirection: 'row', justifyContent: 'center', gap: 18, marginTop: 12 },
  legalText: { fontSize: 12.5, textDecorationLine: 'underline' },
});
