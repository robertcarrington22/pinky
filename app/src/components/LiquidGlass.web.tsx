// Web preview stand-in for LiquidGlass.tsx (same props): a clear, saturated backdrop blur with
// a bright rim along the top and a soft shadow, the way Liquid Glass reads on iPhone.
import { StyleSheet, View } from 'react-native';

import { usePalette } from '@/theme';

import type { LiquidGlassProps } from './LiquidGlass';

export function LiquidGlass({ children, style }: LiquidGlassProps) {
  const p = usePalette();
  return (
    <View style={[styles.clip, style, { boxShadow: `0 6px 20px ${p.glassShadow}` } as object]}>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: 'inherit',
          background: p.glassClear,
          backdropFilter: 'blur(18px) saturate(180%)',
          WebkitBackdropFilter: 'blur(18px) saturate(180%)',
          boxShadow: `inset 0 1px 0.5px ${p.glassRim}, inset 0 0 0 0.5px ${p.glassRim}`,
        }}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
});
