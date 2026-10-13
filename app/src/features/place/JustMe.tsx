// "Just me": a place on your map that friends never see, not on your map, in their feed or in
// compare places, and it doesn't count toward taste match or the city's rankings. Your notes
// and photos there stay private too (the server enforces all of it: visits.only_me and the
// notes and photos rules). Robert, Oct 13, 2026: "add places without friends seeing it".
import { Pressable, StyleSheet, Switch, View } from 'react-native';

import { Icon } from '@/components/Glyph';
import { Text } from '@/components/Text';
import { usePalette } from '@/theme';

export function JustMe({ value, onChange }: { value: boolean; onChange: (next: boolean) => void }) {
  const p = usePalette();
  return (
    <Pressable onPress={() => onChange(!value)} style={styles.row} accessibilityRole="switch" accessibilityState={{ checked: value }} accessibilityLabel="Just me">
      <Icon name={value ? 'lock' : 'account-multiple-outline'} size={19} color={value ? p.ink : p.ink2} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.title, { color: p.ink }]}>Just me</Text>
        <Text style={[styles.sub, { color: p.ink2 }]}>{value ? 'Friends won’t see this place or anything you write about it.' : 'Friends who follow you can see this place.'}</Text>
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ false: p.hairline, true: p.ink }} thumbColor="#FFFFFF" ios_backgroundColor={p.hairline} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  title: { fontSize: 15.5, fontWeight: '500' },
  sub: { fontSize: 13, marginTop: 1, lineHeight: 17 },
});
