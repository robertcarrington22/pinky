// A feathered edge: content that scrolls under chrome dissolves into a blur instead of being
// cut by a line, the way iOS does under its bars. The blur is strongest at the edge and fades
// to nothing, with a wash of the surface color so text never fights what's over it.
//
// iPhone: stacked blur bands (each shorter than the last, so the blur builds toward the edge)
// under a color gradient. expo-blur is already in the build, so this ships over the air; a true
// masked blur would need a new native module. Web: Feather.web.tsx (backdrop-filter + mask).
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { usePalette } from '@/theme';

export type FeatherProps = {
  /** Which edge of the screen (or panel) the blur sits on. */
  edge: 'top' | 'bottom';
  /** How far the feather reaches in from the edge. */
  height: number;
  /** The surface color to wash toward (a 6-digit hex). Defaults to the paper. */
  color?: string;
  style?: StyleProp<ViewStyle>;
};

const BANDS = 4;

export function Feather({ edge, height, color, style }: FeatherProps) {
  const p = usePalette();
  const c = color ?? p.bg;
  const at = edge === 'top' ? { top: 0 } : { bottom: 0 };
  return (
    <View pointerEvents="none" style={[styles.wrap, at, { height }, style]}>
      {Array.from({ length: BANDS }, (_, i) => (
        <BlurView key={i} tint={p.blurTint} intensity={9} style={[styles.band, at, { height: height * (1 - i / BANDS) }]} />
      ))}
      <LinearGradient
        colors={[c + 'D9', c + '8C', c + '00']}
        locations={[0, 0.45, 1]}
        start={{ x: 0.5, y: edge === 'top' ? 0 : 1 }}
        end={{ x: 0.5, y: edge === 'top' ? 1 : 0 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, overflow: 'hidden' },
  band: { position: 'absolute', left: 0, right: 0 },
});
