import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/Text';
import type { Person } from '@/lib/types';
import { personColors, usePalette } from '@/theme';

export function personColor(p: Person) {
  return personColors[p.color % personColors.length];
}

export function Avatar({ person, size = 44, ring = false }: { person: Person; size?: number; ring?: boolean }) {
  const p = usePalette();
  const c = personColor(person);
  return (
    <View
      style={[
        styles.ring,
        { width: size + 8, height: size + 8, borderRadius: (size + 8) / 2, borderColor: ring ? c : 'transparent' },
      ]}
    >
      {/* A soft tint with the initial in the person's color: identity without shouting. */}
      <View style={[styles.face, { width: size, height: size, borderRadius: size / 2, backgroundColor: c + (p.scheme === 'dark' ? '38' : '24') }]}>
        <Text style={[styles.initial, { fontSize: size * 0.42, color: c }]}>
          {person.name.slice(0, 1)}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  ring: { borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  face: { alignItems: 'center', justifyContent: 'center' },
  initial: { fontWeight: '600' },
});
