// Web preview stand-in for Feather.tsx (same props): one backdrop blur, masked so it fades out
// from the edge, under a wash of the surface color.
import { StyleSheet, View } from 'react-native';

import { usePalette } from '@/theme';

import type { FeatherProps } from './Feather';

export function Feather({ edge, height, color, style }: FeatherProps) {
  const p = usePalette();
  const c = color ?? p.bg;
  const dir = edge === 'top' ? 'to bottom' : 'to top';
  const mask = `linear-gradient(${dir}, #000 0%, #000 30%, transparent 100%)`;
  return (
    <View pointerEvents="none" style={[styles.wrap, edge === 'top' ? { top: 0 } : { bottom: 0 }, { height }, style]}>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backdropFilter: 'blur(14px) saturate(140%)',
          WebkitBackdropFilter: 'blur(14px) saturate(140%)',
          maskImage: mask,
          WebkitMaskImage: mask,
          background: `linear-gradient(${dir}, ${c}D9 0%, ${c}8C 45%, ${c}00 100%)`,
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0 },
});
