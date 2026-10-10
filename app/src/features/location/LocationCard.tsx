// Asks for location the friendly way: say why first, then show the system prompt. Places
// opens where you're standing, so this comes back every launch until location is on.
// Also the "location is off" card, with a way to Settings and a fallback.
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';

import { Text } from '@/components/Text';
import { Glass } from '@/components/Glass';
import { Icon } from '@/components/Glyph';
import { fonts, radius, usePalette } from '@/theme';

type Props = {
  /** 'ask': never asked. 'off': turned off (or can't be asked again). */
  variant: 'ask' | 'off';
  /** Asked because you tapped "Drop a pin" (so the fallback drops at the map center). */
  dropping?: boolean;
  bottom: number;
  onAllow: () => void;
  /** 'ask': not now. 'off': drop at the map center instead. */
  onSecondary: () => void;
};

export function LocationCard({ variant, dropping, bottom, onAllow, onSecondary }: Props) {
  const p = usePalette();
  const ask = variant === 'ask';
  return (
    <Animated.View entering={FadeInDown.springify().damping(18)} exiting={FadeOutDown.duration(160)} style={[styles.wrap, { bottom }]}>
      <Glass style={styles.card} intensity={80} strong>
        <View style={styles.row}>
          <View style={[styles.icon, { backgroundColor: p.accent }]}>
            <Icon name="crosshairs-gps" size={20} color={p.accentInk} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: p.ink }]}>{ask ? 'Start where you are' : 'Location is off'}</Text>
            <Text style={[styles.body, { color: p.ink2 }]}>
              {ask
                ? 'Places opens the map where you’re standing and drops pins right there. It never saves where you go, only the places you add.'
                : dropping
                  ? 'Turn it on in Settings to pin where you’re standing, or drop this one at the middle of the map.'
                  : 'Places opens where you’re standing. Turn location on in Settings to start there every time.'}
            </Text>
          </View>
        </View>
        <View style={styles.actions}>
          <Pressable
            onPress={onSecondary}
            style={({ pressed }) => [styles.button, { backgroundColor: p.fill, opacity: pressed ? 0.7 : 1 }]}
            accessibilityRole="button"
          >
            <Text style={[styles.buttonText, { color: p.ink }]}>{!ask && dropping ? 'Use map center' : 'Not now'}</Text>
          </Pressable>
          <Pressable
            onPress={ask ? onAllow : () => Linking.openSettings().catch(() => undefined)}
            style={({ pressed }) => [styles.button, { backgroundColor: p.accent, flex: 1.4, transform: [{ scale: pressed ? 0.97 : 1 }] }]}
            accessibilityRole="button"
          >
            <Text style={[styles.buttonText, { color: p.accentInk }]}>{ask ? 'Turn on location' : 'Open Settings'}</Text>
          </Pressable>
        </View>
      </Glass>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12 },
  card: { borderRadius: radius.lg, padding: 16, gap: 14 },
  row: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  icon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  title: { ...fonts.displayBold, fontSize: 19, letterSpacing: -0.3 },
  body: { fontSize: 14.5, lineHeight: 20, marginTop: 3 },
  actions: { flexDirection: 'row', gap: 10 },
  button: { flex: 1, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 15, fontWeight: '600' },
});
