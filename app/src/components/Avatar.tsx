import { Image, StyleSheet, View } from 'react-native';

import { Text } from '@/components/Text';
import { photoUri } from '@/features/photo/photoUri';
import { luminance } from '@/lib/heat';
import type { Person } from '@/lib/types';
import { onColor, personColors, usePalette } from '@/theme';

export function personColor(p: Person) {
  return personColors[p.color % personColors.length];
}

export function Avatar({ person, size = 44, ring = false }: { person: Person; size?: number; ring?: boolean }) {
  const p = usePalette();
  const c = personColor(person);
  const lum = luminance(c);
  // Black and white can't be a tint: black is a solid face with a white initial, white a
  // paper face with an ink one. Both get a hairline so they hold an edge in either theme.
  const solid = lum < 0.03 || lum > 0.8;
  const face = solid ? c : c + (p.scheme === 'dark' ? '38' : '24');
  const initial = lum < 0.03 ? onColor.light : lum > 0.8 ? onColor.dark : c;
  const ringColor = lum > 0.8 ? p.ink3 : c;
  return (
    <View
      style={[
        styles.ring,
        { width: size + 8, height: size + 8, borderRadius: (size + 8) / 2, borderColor: ring ? ringColor : 'transparent' },
      ]}
    >
      {person.photo ? (
        <Image
          source={{ uri: photoUri(person.photo) }}
          style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: p.fill }}
          accessibilityIgnoresInvertColors
        />
      ) : (
        // A soft tint with the initial in the person's color: identity without shouting.
        <View
          style={[
            styles.face,
            { width: size, height: size, borderRadius: size / 2, backgroundColor: face },
            solid && { borderWidth: StyleSheet.hairlineWidth, borderColor: p.hairline },
          ]}
        >
          <Text style={[styles.initial, { fontSize: size * 0.42, color: initial }]}>{person.name.slice(0, 1)}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  ring: { borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  face: { alignItems: 'center', justifyContent: 'center' },
  initial: { fontWeight: '600' },
});
