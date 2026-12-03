import { BlurView } from 'expo-blur';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { usePalette } from '@/theme';

/**
 * Frosted glass over the map. Everything floats; nothing is a solid bar. `strong` for cards
 * people read (the location ask, the map guide): nearly opaque, so pins never show through.
 */
export function Glass({
  children,
  style,
  intensity = 60,
  strong,
}: {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  intensity?: number;
  strong?: boolean;
  /** Ignored here; lets Glass and LiquidGlass swap. */
  interactive?: boolean;
}) {
  const p = usePalette();
  return (
    <View style={[styles.clip, { borderColor: p.hairline }, style]}>
      <BlurView tint={p.blurTint} intensity={intensity} style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: strong ? p.glassStrong : p.glass }]} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
});
