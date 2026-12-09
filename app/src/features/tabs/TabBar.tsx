// The tab bar: Home, Map, Friends. Just the words, a small dot under the one you're on,
// on a floating Liquid Glass capsule (frosted glass on builds or iPhones without it). A light
// haptic on every switch.
//
// Search sits in the same capsule, at the far right after Friends (Robert, Dec 5 and Dec 8, 2026),
// but never on Home: you can't search from Home (Robert, Dec 8 and Dec 9, 2026), so there the
// three tabs have the whole capsule.
// Tapping it goes to the Map and turns the capsule into the search field with an X; the results
// fill the Map's sheet (features/search/searchBar). While you type, the bar rides on top of the
// keyboard.
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { Animated, Keyboard, Platform, Pressable, StyleSheet, type TextInput as RNTextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Feather } from '@/components/Feather';
import { Glass } from '@/components/Glass';
import { Icon } from '@/components/Glyph';
import { LiquidGlass } from '@/components/LiquidGlass';
import { Text, TextInput } from '@/components/Text';
import { GLASS_CHROME } from '@/features/chrome';
import { searchBar, useSearchBar } from '@/features/search/searchBar';
import { rememberSearch } from '@/features/sheet/SearchStarters';
import { fonts, radius, usePalette } from '@/theme';

/** Height of the bar above the home indicator. Screens pad by this plus the bottom inset. */
export const TAB_BAR_HEIGHT = 54;
const CAPSULE_H = TAB_BAR_HEIGHT - 8;
const SIDE = 20;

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

/** How far the keyboard reaches up the screen (0 when it's down). */
function useKeyboardHeight(): Animated.Value {
  const [lift] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      Animated.timing(lift, { toValue: e.endCoordinates.height, duration: ios ? e.duration || 250 : 0, useNativeDriver: true }).start();
    });
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', (e) => {
      Animated.timing(lift, { toValue: 0, duration: ios ? e.duration || 250 : 0, useNativeDriver: true }).start();
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [lift]);
  return lift;
}

export function TabBar({ state, navigation }: Props) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const search = useSearchBar();
  const input = useRef<RNTextInput>(null);
  const keyboard = useKeyboardHeight();
  // Only search rides the keyboard (a note on a place card must not lift the tabs). The gate is
  // multiplied in rather than the transform being added and removed: a native-driven transform
  // that is taken off the style keeps its last value, which left the bar stuck mid-screen over
  // the place card after picking a result (build 23, Dec 7).
  const [gate] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(gate, { toValue: search.open ? 1 : 0, duration: 200, useNativeDriver: true }).start();
  }, [gate, search.open]);
  const onMap = state.routes[state.index]?.name === 'index';
  const onHome = state.routes[state.index]?.name === 'home';
  const searchable = !onHome || search.open;

  // Opening the field puts the cursor in it (not when search comes back after a card: you're
  // looking at results, tap the field to type); closing it puts the keyboard away.
  useEffect(() => {
    if (search.open) {
      if (!search.focus) return;
      const t = setTimeout(() => input.current?.focus(), 60);
      return () => clearTimeout(t);
    }
    Keyboard.dismiss();
  }, [search.open, search.focus]);

  const openSearch = () => {
    if (Platform.OS !== 'web') Haptics.selectionAsync();
    if (!onMap) navigation.navigate('index');
    searchBar.open();
  };
  const closeSearch = () => {
    if (Platform.OS !== 'web') Haptics.selectionAsync();
    searchBar.close();
  };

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

  const field = (
    <View style={styles.field}>
      <Icon name="magnify" size={19} color={p.ink2} />
      <TextInput
        ref={input}
        value={search.query}
        onChangeText={searchBar.setQuery}
        placeholder="Places, friends, lists"
        placeholderTextColor={p.ink3}
        style={[styles.input, { color: p.ink }]}
        onSubmitEditing={() => rememberSearch(search.query)}
        returnKeyType="search"
        autoCorrect={false}
        accessibilityLabel="Search"
      />
      {search.query.length > 0 && (
        <Pressable onPress={() => searchBar.setQuery('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear search">
          <Icon name="close-circle" size={18} color={p.ink3} />
        </Pressable>
      )}
    </View>
  );

  const button = (
    <Pressable
      onPress={search.open ? closeSearch : openSearch}
      accessibilityRole="button"
      accessibilityLabel={search.open ? 'Close search' : 'Search'}
      hitSlop={6}
      style={({ pressed }) => [styles.circleTap, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Icon name={search.open ? 'close' : 'magnify'} size={22} color={p.ink} />
    </Pressable>
  );

  // Riding on the keyboard: the bar's bottom edge sits a little above it.
  // A keyboard k tall moves the bar up by k + 8 - rest, so its bottom edge lands 8 above it.
  const rest = insets.bottom ? insets.bottom - 6 : 8;
  const flatUntil = Math.max(rest - 8, 0);
  const lifted = {
    transform: [
      {
        translateY: Animated.multiply(keyboard, gate).interpolate({
          inputRange: flatUntil > 0 ? [0, flatUntil, 2000] : [0, 2000],
          outputRange: flatUntil > 0 ? [0, 0, -(2000 + 8 - rest)] : [0, -(2000 + 8 - rest)],
          extrapolate: 'clamp',
        }),
      },
    ],
  };

  if (GLASS_CHROME) {
    // The words float on a Liquid Glass capsule, and what scrolls under it
    // dissolves into a feathered blur instead of meeting a line.
    return (
      <Animated.View pointerEvents="box-none" style={[styles.bar, { height: TAB_BAR_HEIGHT + insets.bottom }, lifted]}>
        <Feather edge="bottom" height={TAB_BAR_HEIGHT + insets.bottom + 28} />
        <LiquidGlass style={[styles.capsule, { bottom: rest }]}>
          <View style={styles.row}>
            {search.open ? field : tabs}
            {searchable && <View style={styles.slot}>{button}</View>}
          </View>
        </LiquidGlass>
      </Animated.View>
    );
  }
  return (
    <Animated.View style={[styles.bar, lifted]}>
      <Glass style={[styles.flat, { paddingBottom: insets.bottom, height: TAB_BAR_HEIGHT + insets.bottom }]} intensity={80}>
        <View style={styles.flatRow}>
          {search.open ? <View style={[styles.flatField, { backgroundColor: p.fill }]}>{field}</View> : tabs}
          {searchable && <View style={styles.flatButton}>{button}</View>}
        </View>
      </Glass>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  flat: { borderLeftWidth: 0, borderRightWidth: 0, borderBottomWidth: 0 },
  flatRow: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingLeft: 8, paddingRight: 4 },
  flatField: { flex: 1, height: 40, borderRadius: radius.pill },
  flatButton: { width: 52, alignItems: 'center', justifyContent: 'center' },
  capsule: { position: 'absolute', left: SIDE, right: SIDE, height: CAPSULE_H, borderRadius: radius.pill },
  slot: { width: CAPSULE_H + 4, alignSelf: 'stretch' },
  circleTap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  row: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 5, paddingTop: 2 },
  label: { ...fonts.displayMedium, fontSize: 15, letterSpacing: -0.1 },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
  field: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 },
  input: { flex: 1, minWidth: 0, fontSize: 16.5, height: CAPSULE_H },
});
