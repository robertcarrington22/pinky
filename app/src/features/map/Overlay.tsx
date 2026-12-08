// Floating chrome on top of the map: the live title (top-left) over a soft fade of the
// paper color, so pins slide under it instead of colliding with it, and the map
// controls (top-right).
import { LinearGradient } from 'expo-linear-gradient';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { Feather } from '@/components/Feather';
import { Glass } from '@/components/Glass';
import { Icon, type IconName } from '@/components/Glyph';
import { LiquidGlass } from '@/components/LiquidGlass';
import { Text } from '@/components/Text';
import { GLASS_CHROME } from '@/features/chrome';
import type { Person } from '@/lib/types';
import { fonts, radius, usePalette } from '@/theme';

// Floating controls: Liquid Glass (frosted Glass only in the dev-time classic chrome).
const Float = GLASS_CHROME ? LiquidGlass : Glass;

/** The paper color fading out under the status bar and title. */
export function TopFade() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  // The map blurs as it fades under the title, so pins and street names
  // dissolve there instead of showing through a wash of paint.
  if (GLASS_CHROME) return <Feather edge="top" height={insets.top + 104} />;
  return (
    <LinearGradient
      pointerEvents="none"
      colors={[p.bg + 'F2', p.bg + 'B3', p.bg + '00']}
      locations={[0, 0.55, 1]}
      style={[styles.fade, { height: insets.top + 104 }]}
    />
  );
}

/**
 * The title: where you're looking ("Williamsburg", "8 of your places"), or whose map
 * you're on ("Priya's map") with a way back to yours.
 */
export function NeighborhoodTitle({ name, sub, onClose, closeLabel }: { name: string | null; sub?: string; onClose?: () => void; closeLabel?: string }) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={[styles.title, { top: insets.top + 8 }]}>
      {name && (
        <Animated.View key={name} entering={FadeInDown.duration(260)} exiting={FadeOutUp.duration(180)} pointerEvents="box-none">
          <View style={styles.titleRow} pointerEvents="box-none">
            <Text
              style={[styles.hood, { color: p.ink, textShadowColor: p.halo }, name.length > 9 && { fontSize: name.length > 16 ? 21 : name.length > 12 ? 24 : 27, lineHeight: 32 }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {name}
            </Text>
            {onClose && (
              <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={closeLabel ?? 'Close'} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
                <Float style={styles.close} intensity={70} interactive>
                  <Icon name="close" size={16} color={p.ink} />
                </Float>
              </Pressable>
            )}
          </View>
          {sub ? <Text style={[styles.count, { color: p.ink2, textShadowColor: p.halo }]}>{sub}</Text> : null}
        </Animated.View>
      )}
    </View>
  );
}

/**
 * "Friends' picks", floating under the title on your map: the faces of the friends behind
 * them and how many there are. Tap to see what friends loved that you haven't been to.
 */
// Also opens the list on a friend's map or Friends' picks, which rest with no sheet at all
// (`label` "See the list"): a visible way in where a bare handle was a hidden swipe.
export function PicksChip({
  count,
  faces,
  onPress,
  label = 'Friends’ picks',
  a11y,
}: {
  count: number;
  faces: Person[];
  onPress: () => void;
  label?: string;
  a11y?: string;
}) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <Animated.View entering={FadeInDown.duration(260)} exiting={FadeOutUp.duration(180)} style={[styles.chipWrap, { top: insets.top + 70 }]}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={a11y ?? `Friends' picks: ${count} places friends loved that you haven't been to`}
        style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.96 : 1 }] })}
      >
        <Float style={styles.chip} intensity={70} interactive>
          <View style={styles.chipFaces}>
            {faces.slice(0, 3).map((f, i) => (
              <View key={f.id} style={[styles.chipFace, { marginLeft: i ? -6 : 0, borderColor: p.bg }]}>
                <Avatar person={f} size={20} glow={false} />
              </View>
            ))}
          </View>
          <Text style={[styles.chipText, { color: p.ink }]}>{label}</Text>
          <Text style={[styles.chipCount, { color: p.ink3 }]}>{count}</Text>
        </Float>
      </Pressable>
    </Animated.View>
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
    <Float style={[styles.controls, { top: insets.top + 10 }]} interactive>
      <Control icon="navigation-variant-outline" onPress={onLocate} label="Center on me" />
      <View style={[styles.sep, { backgroundColor: p.hairline }]} />
      <Control icon={is3d ? 'cube' : 'cube-outline'} onPress={onToggle3d} active={is3d} label="Tilt the map" />
    </Float>
  );
}

const styles = StyleSheet.create({
  fade: { position: 'absolute', left: 0, right: 0, top: 0 },
  title: { position: 'absolute', left: 18, right: 72 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  close: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  hood: {
    ...fonts.display,
    flexShrink: 1,
    fontSize: 30,
    lineHeight: 35,
    letterSpacing: -0.8,
    textShadowRadius: 10,
    textShadowOffset: { width: 0, height: 0 },
  },
  count: { fontSize: 13.5, fontWeight: '400', marginTop: 1, textShadowRadius: 6, textShadowOffset: { width: 0, height: 0 } },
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
  chipWrap: { position: 'absolute', left: 16 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 36, paddingLeft: 8, paddingRight: 14, borderRadius: radius.pill },
  chipFaces: { flexDirection: 'row' },
  chipFace: { borderWidth: 1.5, borderRadius: 12 },
  chipText: { fontSize: 14.5 },
  chipCount: { fontSize: 13.5 },
});
