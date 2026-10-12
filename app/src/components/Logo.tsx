// The Pinky. wordmark: Gloock, in ink, with the pink period. The same mark as the app icon.
import type { StyleProp, TextStyle } from 'react-native';

import { Text } from '@/components/Text';
import { logo, usePalette } from '@/theme';

export function Logo({ size = 36, style }: { size?: number; style?: StyleProp<TextStyle> }) {
  const p = usePalette();
  return (
    <Text
      accessibilityRole="header"
      accessibilityLabel="Pinky"
      style={[{ fontFamily: logo.family, fontSize: size, lineHeight: Math.round(size * 1.15), letterSpacing: -size * 0.02, color: p.ink }, style]}
    >
      Pinky<Text style={{ fontFamily: logo.family, color: logo.dot }}>.</Text>
    </Text>
  );
}
