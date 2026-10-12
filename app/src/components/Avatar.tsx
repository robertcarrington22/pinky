import { Image, StyleSheet, View } from 'react-native';

import { Text } from '@/components/Text';
import { photoUri } from '@/features/photo/photoUri';
import { luminance } from '@/lib/heat';
import type { Person } from '@/lib/types';
import { onColor, personColors, usePalette } from '@/theme';

export function personColor(p: Person) {
  return personColors[p.color % personColors.length];
}

/**
 * A person's face: their photo, or their initial on their color. From 32 pt up it glows softly
 * in that color (Robert, Oct 12, 2026: "colors should glow on user profiles"); pale tones
 * that can't glow on paper get a soft lift instead.
 */
export function Avatar({ person, size = 44, ring = false, glow = size >= 32 }: { person: Person; size?: number; ring?: boolean; glow?: boolean }) {
  const p = usePalette();
  const c = personColor(person);
  // A solid face in the person's tone, the initial in ink or white, a hairline so pale tones
  // keep an edge on paper.
  const light = luminance(c) > 0.45;
  const initial = light ? onColor.dark : onColor.light;
  const pale = luminance(c) > 0.7;
  const halo = glow
    ? { shadowColor: pale ? onColor.dark : c, shadowOpacity: pale ? 0.14 : 0.6, shadowRadius: Math.round(size * (pale ? 0.18 : 0.3)), shadowOffset: { width: 0, height: pale ? 2 : 0 } }
    : null;
  return (
    <View
      style={[
        styles.ring,
        { width: size + 8, height: size + 8, borderRadius: (size + 8) / 2, borderColor: ring ? (light ? p.ink3 : c) : 'transparent' },
      ]}
    >
      {person.photo ? (
        <Image
          source={{ uri: photoUri(person.photo) }}
          style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: p.fill }, halo]}
          accessibilityIgnoresInvertColors
        />
      ) : (
        <View style={[styles.face, { width: size, height: size, borderRadius: size / 2, backgroundColor: c, borderColor: p.hairline }, halo]}>
          <Text style={[styles.initial, { fontSize: size * 0.42, color: initial }]}>{person.name.slice(0, 1)}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  ring: { borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  face: { alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  initial: { fontWeight: '600' },
});
