// Liquid Glass for floating controls (tab bar, map buttons, chips), iOS 26's own material: it
// bends and catches light from what's under it, and responds to touch when `interactive`.
//
// It needs the expo-glass-effect native module, which only exists in a build made after it was
// added (Dec 3, 2026). An older build, or iOS before 26, gets the frosted Glass instead, so this
// file is safe to send over the air. Web: LiquidGlass.web.tsx.
import { requireOptionalNativeModule } from 'expo';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { Glass } from '@/components/Glass';
import { usePalette } from '@/theme';

export type LiquidGlassProps = {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Shimmers and swells under a finger (buttons). */
  interactive?: boolean;
  /** The frosted fallback's blur (same prop as Glass, so the two swap). */
  intensity?: number;
};

type GlassModule = typeof import('expo-glass-effect');

function load(): GlassModule | null {
  if (Platform.OS !== 'ios' || !requireOptionalNativeModule('ExpoGlassEffect')) return null;
  // Required only once the native side is known to exist: importing it in an older build throws.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('expo-glass-effect') as GlassModule;
  return mod.isLiquidGlassAvailable() && mod.isGlassEffectAPIAvailable() ? mod : null;
}

const native = load();

export function LiquidGlass({ children, style, interactive, intensity = 70 }: LiquidGlassProps) {
  const p = usePalette();
  if (native) {
    return (
      <native.GlassView glassEffectStyle="regular" isInteractive={interactive} colorScheme={p.scheme} style={[styles.clip, style]}>
        {children}
      </native.GlassView>
    );
  }
  return (
    <Glass style={style} intensity={intensity}>
      {children}
    </Glass>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
});
