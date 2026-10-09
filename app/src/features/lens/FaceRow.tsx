// "Whose map am I looking at?" One row of faces: You · Friends · NYC · each friend.
// Swiping scrolls the row only; it never fights the map.
import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import { Text } from '@/components/Text';
import { Avatar, personColor } from '@/components/Avatar';
import { Icon } from '@/components/Glyph';
import type { Lens, Person } from '@/lib/types';
import { usePalette } from '@/theme';

const SIZE = 46;

export function lensKey(l: Lens) {
  return l.kind === 'person' ? `person:${l.id}` : l.kind;
}

type Props = {
  me: Person;
  friends: Person[];
  lens: Lens;
  onChange: (l: Lens) => void;
  onPressMeAgain: () => void;
  badge?: number;
};

function FaceButton({ on, label, onPress, children }: { on: boolean; label: string; onPress: () => void; children: ReactNode }) {
  const p = usePalette();
  return (
    <Pressable onPress={onPress} style={styles.face} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={label}>
      <View style={{ transform: [{ scale: on ? 1.06 : 1 }] }}>{children}</View>
      <Text numberOfLines={1} style={[styles.label, { color: on ? p.ink : p.ink2, fontWeight: on ? '800' : '600' }]}>
        {label}
      </Text>
    </Pressable>
  );
}

function Ring({ on, color, children }: { on: boolean; color: string; children: ReactNode }) {
  return <View style={[styles.ring, { borderColor: on ? color : 'transparent' }]}>{children}</View>;
}

export function FaceRow({ me, friends, lens, onChange, onPressMeAgain, badge = 0 }: Props) {
  const p = usePalette();
  const active = lensKey(lens);
  const choose = (l: Lens) => () => {
    if (Platform.OS !== 'web') Haptics.selectionAsync();
    if (lensKey(l) === active && l.kind === 'me') onPressMeAgain();
    else onChange(l);
  };

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      <FaceButton on={active === 'me'} label="You" onPress={choose({ kind: 'me' })}>
        <View>
          <Avatar person={me} size={SIZE} ring={active === 'me'} />
          {badge > 0 && (
            <View style={[styles.badge, { backgroundColor: p.accent, borderColor: p.glassStrong }]}>
              <Text style={[styles.badgeText, { color: p.accentInk }]}>{badge}</Text>
            </View>
          )}
        </View>
      </FaceButton>
      <FaceButton on={active === 'friends'} label="Friends" onPress={choose({ kind: 'friends' })}>
        <Ring on={active === 'friends'} color={p.ink}>
          <View style={[styles.circle, { backgroundColor: p.fill }]}>
            {friends.slice(0, 3).map((f, i) => (
              <View
                key={f.id}
                style={[
                  styles.mini,
                  { backgroundColor: personColor(f), borderColor: p.glassStrong, left: 6 + i * 10, top: i % 2 === 0 ? 10 : 18, zIndex: 3 - i },
                ]}
              />
            ))}
          </View>
        </Ring>
      </FaceButton>
      <FaceButton on={active === 'nyc'} label="NYC" onPress={choose({ kind: 'nyc' })}>
        <Ring on={active === 'nyc'} color={p.ink}>
          <View style={[styles.circle, { backgroundColor: p.ink }]}>
            <Icon name="city-variant" size={22} color={p.bg} />
          </View>
        </Ring>
      </FaceButton>
      <View style={[styles.divider, { backgroundColor: p.hairline }]} />
      {friends.map((f) => (
        <FaceButton key={f.id} on={active === `person:${f.id}`} label={f.name} onPress={choose({ kind: 'person', id: f.id })}>
          <Avatar person={f} size={SIZE} ring={active === `person:${f.id}`} />
        </FaceButton>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: 12, gap: 4, alignItems: 'flex-start' },
  face: { width: 64, alignItems: 'center' },
  label: { marginTop: 3, fontSize: 12 },
  ring: { width: SIZE + 8, height: SIZE + 8, borderRadius: (SIZE + 8) / 2, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  circle: { width: SIZE, height: SIZE, borderRadius: SIZE / 2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  mini: { position: 'absolute', width: 18, height: 18, borderRadius: 9, borderWidth: 2 },
  divider: { width: StyleSheet.hairlineWidth, height: 40, marginTop: 8, marginHorizontal: 4 },
  badge: {
    position: 'absolute',
    right: 0,
    top: 0,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeText: { fontSize: 11, fontWeight: '600' },
});
