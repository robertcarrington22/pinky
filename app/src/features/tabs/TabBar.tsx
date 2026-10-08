// The tab bar: Home, Map, Friends. Frosted glass floating over the map like the rest of
// the chrome, the map in the middle as home base, a light haptic on every switch.
import * as Haptics from 'expo-haptics';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/Glass';
import { Icon, type IconName } from '@/components/Glyph';
import { fonts, usePalette } from '@/theme';

/** Height of the bar above the home indicator. Screens pad by this plus the bottom inset. */
export const TAB_BAR_HEIGHT = 58;

export function useTabBarHeight(): number {
  return TAB_BAR_HEIGHT + useSafeAreaInsets().bottom;
}

const TABS: Record<string, { label: string; icon: IconName; active: IconName }> = {
  home: { label: 'Home', icon: 'home-variant-outline', active: 'home-variant' },
  index: { label: 'Map', icon: 'map-outline', active: 'map' },
  friends: { label: 'Friends', icon: 'account-group-outline', active: 'account-group' },
};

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
  return (
    <Glass style={[styles.bar, { paddingBottom: insets.bottom, height: TAB_BAR_HEIGHT + insets.bottom }]} intensity={80}>
      <View style={styles.row}>
        {state.routes.map((route, i) => {
          const tab = TABS[route.name];
          if (!tab) return null;
          const focused = state.index === i;
          const color = focused ? p.accent : p.ink2;
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={tab.label}
              onPress={() => {
                const e = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (focused || e.defaultPrevented) return;
                if (Platform.OS !== 'web') Haptics.selectionAsync();
                navigation.navigate(route.name);
              }}
              style={({ pressed }) => [styles.tab, { opacity: pressed ? 0.6 : 1 }]}
            >
              <Icon name={focused ? tab.active : tab.icon} size={25} color={color} />
              <Text style={[styles.label, { color }]}>{tab.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </Glass>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, borderLeftWidth: 0, borderRightWidth: 0, borderBottomWidth: 0 },
  row: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingTop: 6 },
  label: { ...fonts.displayBold, fontSize: 11.5, letterSpacing: 0.1 },
});
