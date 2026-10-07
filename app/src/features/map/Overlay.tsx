// Floating chrome on top of the map: the live neighborhood title (top-left)
// and the map controls (top-right).
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/Glass';
import { Icon, type IconName } from '@/components/Glyph';
import { fonts, usePalette } from '@/theme';

export function NeighborhoodTitle({ name, borough, count, noun }: { name: string | null; borough?: string; count: number; noun: string }) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="none" style={[styles.title, { top: insets.top + 8 }]}>
      {name && (
        <Animated.View key={name} entering={FadeInDown.duration(260)} exiting={FadeOutUp.duration(180)}>
          <Text
            style={[styles.hood, { color: p.ink, textShadowColor: p.halo }, name.length > 13 && { fontSize: name.length > 17 ? 24 : 28, lineHeight: 34 }]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {name}
          </Text>
          <Text style={[styles.count, { color: p.ink2, textShadowColor: p.halo }]}>
            {count > 0 ? `${count} ${noun}` : borough}
          </Text>
        </Animated.View>
      )}
    </View>
  );
}

function Control({ icon, onPress, active, label }: { icon: IconName; onPress: () => void; active?: boolean; label: string }) {
  const p = usePalette();
  return (
    <Pressable onPress={onPress} accessibilityLabel={label} style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.92 : 1 }] })}>
      <Icon name={icon} size={20} color={active ? p.accent : p.ink} />
    </Pressable>
  );
}

export function MapControls({ onLocate, onToggle3d, is3d }: { onLocate: () => void; onToggle3d: () => void; is3d: boolean }) {
  const insets = useSafeAreaInsets();
  const p = usePalette();
  return (
    <Glass style={[styles.controls, { top: insets.top + 10 }]}>
      <Control icon="navigation-variant-outline" onPress={onLocate} label="Center on me" />
      <View style={[styles.sep, { backgroundColor: p.hairline }]} />
      <Control icon={is3d ? 'cube' : 'cube-outline'} onPress={onToggle3d} active={is3d} label="Tilt the map" />
    </Glass>
  );
}

const styles = StyleSheet.create({
  title: { position: 'absolute', left: 18, right: 90 },
  hood: {
    fontFamily: fonts.display,
    fontSize: 34,
    lineHeight: 38,
    letterSpacing: -1,
    textTransform: 'uppercase',
    textShadowRadius: 10,
    textShadowOffset: { width: 0, height: 0 },
  },
  count: { fontSize: 14, fontWeight: '700', marginTop: 1, textShadowRadius: 6, textShadowOffset: { width: 0, height: 0 } },
  controls: {
    position: 'absolute',
    right: 14,
    width: 44,
    borderRadius: 14,
    alignItems: 'center',
    paddingVertical: 11,
    gap: 11,
  },
  sep: { width: 24, height: StyleSheet.hairlineWidth },
});
