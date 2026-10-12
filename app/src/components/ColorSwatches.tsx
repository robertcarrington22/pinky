// "Your color on friends' maps": the person palette as a row of swatches. The chosen one
// carries a check, in ink or white so it reads on black and white swatches too.
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/Glyph';
import { luminance } from '@/lib/heat';
import { onColor, personColorNames, personColors, usePalette } from '@/theme';

export function ColorSwatches({ value, onChange }: { value: number; onChange: (i: number) => void }) {
  const p = usePalette();
  return (
    <View style={styles.row} accessibilityRole="radiogroup">
      {personColors.map((c, i) => {
        const light = luminance(c) > 0.45;
        return (
          <Pressable
            key={c}
            onPress={() => onChange(i)}
            style={({ pressed }) => [
              styles.swatch,
              { backgroundColor: c, borderColor: light || luminance(c) < 0.03 ? p.hairline : 'transparent', transform: [{ scale: pressed ? 0.92 : 1 }] },
            ]}
            accessibilityRole="radio"
            accessibilityState={{ selected: i === value }}
            accessibilityLabel={personColorNames[i]}
          >
            {i === value && <Icon name="check" size={18} color={light ? onColor.dark : onColor.light} />}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginTop: 2 },
  swatch: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
