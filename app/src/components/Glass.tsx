import { BlurView } from 'expo-blur';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { usePalette } from '@/theme';

/** Frosted glass over the map. Everything floats; nothing is a solid bar. */
export function Glass({ children, style, intensity = 60 }: { children?: ReactNode; style?: StyleProp<ViewStyle>; intensity?: number }) {
  const p = usePalette();
  return (
    <View style={[styles.clip, { borderColor: p.hairline }, style]}>
      <BlurView tint={p.blurTint} intensity={intensity} style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: p.glass }]} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
});
