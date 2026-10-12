// The sheet's X: a solid, high-contrast circle so it reads at a glance on paper or night
// (Robert, Oct 12, 2026: "make the x more defined so the user can see it").
import { Pressable, StyleSheet } from 'react-native';

import { Icon } from '@/components/Glyph';
import { usePalette } from '@/theme';

export function CloseButton({ onPress, label = 'Close' }: { onPress: () => void; label?: string }) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.close, { backgroundColor: p.ink, opacity: pressed ? 0.7 : 1 }]}
    >
      <Icon name="close-thick" size={17} color={p.bg} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  close: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
