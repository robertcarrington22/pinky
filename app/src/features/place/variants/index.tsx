// Dev only: alternative place cards to compare side by side (Robert, Dec 2, 2026). Each takes
// the same props as PlaceCard. Pick one on the web preview with `?card=<key>` (e.g.
// http://localhost:8141/?card=ledger), or tap the chips under the card in a dev build. A
// release build always shows the current card. Delete the losers once Robert picks.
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

let chosen = 'current';
if (__DEV__ && Platform.OS === 'web' && typeof window !== 'undefined') {
  chosen = new URLSearchParams(window.location.search).get('card') ?? 'current';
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

/** The place card to show: the current one, or (dev only) the variant picked for comparison. */
export function PlaceCardAny(props: CardProps) {
  const key = useSyncExternalStore(subscribe, () => chosen);
  if (!__DEV__) return <PlaceCard {...props} />;
  const v = CARD_VARIANTS.find((x) => x.key === key) ?? CARD_VARIANTS[0];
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
