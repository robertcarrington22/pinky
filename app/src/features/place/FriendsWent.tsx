// The friends who went to a place: each one's score, then the notes and photos they chose to
// share (dated by the week, never the day). Tap a friend to open their page. The same block
// on the place card and on Home's diary, so "who went" reads one way everywhere.
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Glyph';
import { Photo } from '@/components/Photo';
import { Postmark, Quote, ScoreChip } from '@/components/Signature';
import { Text } from '@/components/Text';
import { weekLabel } from '@/lib/dates';
import type { FriendTake } from '@/lib/home';
import { usePalette } from '@/theme';

export function FriendsWent({ takes, now, inset = 0 }: { takes: FriendTake[]; now: Date; inset?: number }) {
  const p = usePalette();
  return (
    <View style={[styles.list, { paddingHorizontal: inset }]}>
      {takes.map((t) => (
        <View key={t.person.id} style={styles.take}>
          <Pressable
            onPress={() => router.push({ pathname: '/friend/[id]', params: { id: t.person.id } })}
            style={({ pressed }) => [styles.head, pressed && { opacity: 0.6 }]}
            accessibilityRole="button"
            accessibilityLabel={`${t.person.name}${t.score !== null ? `, ${t.score}` : ''}. Open their page.`}
          >
            <Avatar person={t.person} size={28} />
            <Text style={[styles.name, { color: p.ink }]}>{t.person.name}</Text>
            <ScoreChip score={t.score} size="sm" />
            <Icon name="chevron-right" size={18} color={p.ink3} />
          </Pressable>
          {t.notes.map((n) => (
            <View key={n.id} style={styles.note}>
              {n.photo && <Photo uri={n.photo} size={64} />}
              <View style={{ flex: 1 }}>
                {n.body ? <Quote style={styles.quote}>{n.body}</Quote> : null}
                <Postmark>{weekLabel(n.on, now)}</Postmark>
              </View>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 14 },
  take: { gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { flex: 1, fontSize: 15.5 },
  note: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', paddingLeft: 38 },
  quote: { fontSize: 16, lineHeight: 22, marginBottom: 2 },
});
