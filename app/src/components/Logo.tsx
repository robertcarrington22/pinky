// The Pinky. wordmark: Gloock, all ink, period included. The same mark as the app icon and the
// splash, the period tucked TIGHT em closer than Gloock sets it (Robert, Oct 19, 2026: "closer
// period"; docs/brand/assets/make_icons.py uses the same number).
import type { StyleProp, TextStyle } from 'react-native';

import { Text } from '@/components/Text';
import { logo, usePalette } from '@/theme';

const TRACK = 0.02; // em, the whole word
const TIGHT = 0.09; // em, the period, on top of the tracking

export function Logo({ size = 36, style }: { size?: number; style?: StyleProp<TextStyle> }) {
  const p = usePalette();
  return (
    <Text
      accessibilityRole="header"
      accessibilityLabel="Pinky"
      style={[{ fontFamily: logo.family, fontSize: size, lineHeight: Math.round(size * 1.15), letterSpacing: -size * TRACK, color: p.ink }, style]}
    >
      Pink
      {/* Spacing after the y is what sets the period's place. */}
      <Text style={{ fontFamily: logo.family, letterSpacing: -size * (TRACK + TIGHT) }}>y</Text>.
    </Text>
  );
}
