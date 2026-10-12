// Live app only, inside the Friends tab: people asking to follow you (approve or decline),
// people on Pinky who match your search (follow; they approve), and who you're signed in as.
// Following someone shows their map once they say yes; they see yours only if they follow you.
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { Text } from '@/components/Text';
import { account } from '@/data/live/session';
import { useStore } from '@/data/store';
import type { Person } from '@/lib/types';
import { fonts, radius, usePalette } from '@/theme';

export function LivePeople({ q }: { q: string }) {
  const p = usePalette();
  const meId = useStore((s) => s.meId);
  const people = useStore((s) => s.people);
  const requests = useStore((s) => s.requests);
  const requested = useStore((s) => s.requested);
  const [found, setFound] = useState<{ term: string; people: Person[] } | null>(null);
  const term = q.trim();
  const active = term.length >= 2;

  // Ask the server once typing pauses.
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => {
      account
        .search(term)
        .then((people) => setFound({ term, people }))
        .catch(() => setFound({ term, people: [] }));
    }, 300);
    return () => clearTimeout(t);
  }, [term, active]);
  const results = active ? (found?.term === term ? found.people : []) : null;
  const searching = active && found?.term !== term;

  const following = new Set(people.map((x) => x.id));
  const asked = new Set(requested ?? []);
  const me = people.find((x) => x.id === meId);
  const others = (results ?? []).filter((x) => !following.has(x.id));

  return (
    <View>
      {(requests ?? []).length > 0 && (
        <>
          <Text style={[styles.section, { color: p.ink3 }]}>Want to see your map</Text>
          {(requests ?? []).map((person) => (
            <View key={person.id} style={[styles.row, { borderBottomColor: p.hairline }]}>
              <Avatar person={person} size={40} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.name, { color: p.ink }]}>{person.name}</Text>
                <Text style={[styles.sub, { color: p.ink2 }]}>@{person.handle}</Text>
              </View>
              <Pressable onPress={() => account.decline(person.id)} style={[styles.btn, { backgroundColor: p.fill }]} accessibilityRole="button">
                <Text style={[styles.btnText, { color: p.ink }]}>Not now</Text>
              </Pressable>
              <Pressable onPress={() => account.accept(person.id)} style={[styles.btn, { backgroundColor: p.accent }]} accessibilityRole="button">
                <Text style={[styles.btnText, { color: p.accentInk }]}>Approve</Text>
              </Pressable>
            </View>
          ))}
        </>
      )}

      {results !== null && (
        <>
          <Text style={[styles.section, { color: p.ink3 }]}>On Pinky</Text>
          {searching && <ActivityIndicator color={p.ink2} style={{ marginVertical: 10 }} />}
          {!searching && others.length === 0 && (
            <Text style={[styles.none, { color: p.ink2 }]}>Nobody by that name yet. Invite them below.</Text>
          )}
          {others.map((person) => {
            const isAsked = asked.has(person.id);
            return (
              <View key={person.id} style={[styles.row, { borderBottomColor: p.hairline }]}>
                <Avatar person={person} size={40} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.name, { color: p.ink }]}>{person.name}</Text>
                  <Text style={[styles.sub, { color: p.ink2 }]}>@{person.handle}</Text>
                </View>
                <Pressable
                  onPress={() => !isAsked && account.follow(person.id)}
                  disabled={isAsked}
                  style={[styles.btn, { backgroundColor: isAsked ? p.fill : p.accent }]}
                  accessibilityRole="button"
                >
                  <Text style={[styles.btnText, { color: isAsked ? p.ink2 : p.accentInk }]}>{isAsked ? 'Asked' : 'Follow'}</Text>
                </Pressable>
              </View>
            );
          })}
        </>
      )}

      {me && results === null && (
        <View style={styles.footer}>
          <Text style={[styles.fine, { color: p.ink3 }]}>Signed in as @{me.handle}</Text>
          <Pressable onPress={() => account.signOut()} accessibilityRole="button" hitSlop={8}>
            <Text style={[styles.fine, { color: p.ink2, textDecorationLine: 'underline' }]}>Sign out</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingHorizontal: 20, marginTop: 14, marginBottom: 2, fontSize: 13.5 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 20, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  name: { ...fonts.display, fontSize: 17 },
  sub: { fontSize: 13.5, marginTop: 1 },
  btn: { height: 34, paddingHorizontal: 14, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  btnText: { fontSize: 14 },
  none: { paddingHorizontal: 20, paddingVertical: 12, fontSize: 15 },
  footer: { flexDirection: 'row', gap: 10, justifyContent: 'center', paddingVertical: 18 },
  fine: { fontSize: 13.5 },
});
