// The place card. Robert picked Ledger (Dec 3, 2026) and made it everyone's card on Dec 8, so it
// reads the scraper's details (data/summaries). Dev only: the other cards stay to compare side
// by side, with `?card=<key>` on the web preview (e.g. ?card=current) or the chips under the card.
import { useSyncExternalStore, type ComponentType } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/Text';
import type { State } from '@/data/store';
import { radius, usePalette } from '@/theme';

import { PlaceCard } from '../PlaceCard';
import { DecideCard } from './Decide';
import { DiaryCard } from './Diary';
import { LedgerCard } from './Ledger';

export type CardProps = { s: State; placeId: string; onClose: () => void };
type Variant = { key: string; label: string; Card: ComponentType<CardProps> };

export const CARD_VARIANTS: Variant[] = [
  { key: 'current', label: 'Current', Card: PlaceCard },
  { key: 'ledger', label: 'Ledger', Card: LedgerCard },
  { key: 'diary', label: 'Diary', Card: DiaryCard },
  { key: 'decide', label: 'Decide', Card: DecideCard },
];

let chosen = 'ledger';
if (__DEV__ && Platform.OS === 'web' && typeof window !== 'undefined') {
  chosen = new URLSearchParams(window.location.search).get('card') ?? 'ledger';
}
const listeners = new Set<() => void>();
const setChosen = (key: string) => {
  chosen = key;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The place card to show: Ledger, or (dev only) the variant picked for comparison. */
export function PlaceCardAny(props: CardProps) {
  const key = useSyncExternalStore(subscribe, () => chosen);
  if (!__DEV__) return <LedgerCard {...props} />;
  const v = CARD_VARIANTS.find((x) => x.key === key) ?? CARD_VARIANTS[1];
  return (
    <View>
      <v.Card {...props} />
      <VariantChips current={v.key} />
    </View>
  );
}

function VariantChips({ current }: { current: string }) {
  const p = usePalette();
  if (CARD_VARIANTS.length < 2) return null;
  return (
    <View style={styles.row} accessibilityLabel="Dev: compare place cards">
      {CARD_VARIANTS.map((v) => (
        <Pressable
          key={v.key}
          onPress={() => setChosen(v.key)}
          style={[styles.chip, v.key === current ? { backgroundColor: p.ink } : { borderColor: p.hairline, borderWidth: StyleSheet.hairlineWidth }]}
        >
          <Text style={[styles.chipText, { color: v.key === current ? p.bg : p.ink2 }]}>{v.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 16, marginTop: 28 },
  chip: { height: 28, paddingHorizontal: 12, borderRadius: radius.pill, justifyContent: 'center' },
  chipText: { fontSize: 12.5 },
});
