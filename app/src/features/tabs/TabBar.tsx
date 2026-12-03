// The tab bar: Home, Map, Friends. Just the words, a small dot under the one you're on,
// on a floating Liquid Glass capsule (frosted glass on builds or iPhones without it). A light
// haptic on every switch.
import * as Haptics from 'expo-haptics';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Feather } from '@/components/Feather';
import { Glass } from '@/components/Glass';
import { LiquidGlass } from '@/components/LiquidGlass';
import { Text } from '@/components/Text';
import { GLASS_CHROME } from '@/features/chrome';
import { fonts, radius, usePalette } from '@/theme';

/** Height of the bar above the home indicator. Screens pad by this plus the bottom inset. */
export const TAB_BAR_HEIGHT = 54;

export function useTabBarHeight(): number {
  return TAB_BAR_HEIGHT + useSafeAreaInsets().bottom;
}

const TABS: Record<string, string> = { home: 'Home', index: 'Map', friends: 'Friends' };

type Props = {
  state: { index: number; routes: { key: string; name: string }[] };
  navigation: {
    emit: (e: { type: 'tabPress'; target: string; canPreventDefault: true }) => { defaultPrevented: boolean };
    navigate: (name: string) => void;
  };
};

export function TabBar({ state, navigation }: Props) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const tabs = (
    <View style={styles.row}>
      {state.routes.map((route, i) => {
        const label = TABS[route.name];
        if (!label) return null;
        const focused = state.index === i;
        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={label}
            onPress={() => {
              const e = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (focused || e.defaultPrevented) return;
              if (Platform.OS !== 'web') Haptics.selectionAsync();
              navigation.navigate(route.name);
            }}
            style={({ pressed }) => [styles.tab, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Text style={[styles.label, { color: focused ? p.ink : p.ink3 }]}>{label}</Text>
            <View style={[styles.dot, { backgroundColor: focused ? p.accent : 'transparent' }]} />
          </Pressable>
        );
      })}
    </View>
  );
  if (GLASS_CHROME) {
    // The words float on a Liquid Glass capsule, and what scrolls under it
    // dissolves into a feathered blur instead of meeting a line.
    return (
      <View pointerEvents="box-none" style={[styles.bar, { height: TAB_BAR_HEIGHT + insets.bottom }]}>
        <Feather edge="bottom" height={TAB_BAR_HEIGHT + insets.bottom + 28} />
        <LiquidGlass style={[styles.capsule, { bottom: insets.bottom ? insets.bottom - 6 : 8 }]}>{tabs}</LiquidGlass>
      </View>
    );
  }
  return (
    <Glass style={[styles.bar, { paddingBottom: insets.bottom, height: TAB_BAR_HEIGHT + insets.bottom }]} intensity={80}>
      {tabs}
    </Glass>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, borderLeftWidth: 0, borderRightWidth: 0, borderBottomWidth: 0 },
  capsule: { position: 'absolute', left: 20, right: 20, height: TAB_BAR_HEIGHT - 8, borderRadius: radius.pill },
  row: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 5, paddingTop: 2 },
  label: { ...fonts.displayMedium, fontSize: 15, letterSpacing: -0.1 },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
});
