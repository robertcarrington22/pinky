// "Your color on friends' maps": one main color, then a shade of it. The top row is the main
// colors; picking one keeps your shade position, so your face updates right away. The row
// under it is that color's shades, light to dark, and the chosen one carries a check.
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/Glyph';
import { luminance } from '@/lib/heat';
import { colorThemes, MAIN_ORDER, MAIN_SHADE, onColor, personColorNames, SHADES, usePalette } from '@/theme';

export function ColorSwatches({ value, onChange }: { value: number; onChange: (i: number) => void }) {
  const p = usePalette();
  const main = Math.min(colorThemes.length - 1, Math.floor(value / SHADES));
  const shade = value % SHADES;

  return (
    <View style={styles.wrap}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.mains} accessibilityRole="tablist">
        {MAIN_ORDER.map((ti) => {
          const t = colorThemes[ti];
          const on = ti === main;
          return (
            <Pressable
              key={t.name}
              onPress={() => onChange(ti * SHADES + shade)}
              style={({ pressed }) => [styles.ring, { borderColor: on ? p.ink : 'transparent', transform: [{ scale: pressed ? 0.92 : 1 }] }]}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={t.name}
            >
              <View style={[styles.main, { backgroundColor: t.shades[MAIN_SHADE], borderColor: p.hairline }]} />
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={[styles.row, styles.shades]} accessibilityRole="radiogroup">
        {colorThemes[main].shades.map((c, si) => {
          const index = main * SHADES + si;
          const light = luminance(c) > 0.45;
          return (
            <Pressable
              key={c}
              onPress={() => onChange(index)}
              style={({ pressed }) => [styles.swatch, { backgroundColor: c, borderColor: p.hairline, transform: [{ scale: pressed ? 0.92 : 1 }] }]}
              accessibilityRole="radio"
              accessibilityState={{ selected: index === value }}
              accessibilityLabel={personColorNames[index]}
            >
              {index === value && <Icon name="check" size={16} color={light ? onColor.dark : onColor.light} />}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12, marginTop: 2 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  mains: { gap: 4, paddingRight: 8 },
  ring: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  main: { width: 30, height: 30, borderRadius: 15, borderWidth: StyleSheet.hairlineWidth },
  shades: { gap: 9 },
  swatch: { width: 30, height: 30, borderRadius: 15, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
