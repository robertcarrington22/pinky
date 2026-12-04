// Live app only, inside the Friends tab: people asking to follow you (approve or decline),
// people on Pinky who match your search (follow; they approve), and finding friends from your
// contacts (data/live/contacts, build 17+). ··· on a person reports or blocks them. Following
// someone shows their map once they say yes; they see yours only if they follow you. Your own
// account (picture, color, phone, notifications, blocked, sign out, delete) is in the ⋯ menu on
// Home (features/menu/YouMenu, Dec 3, 2026).
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Glyph';
import { Text } from '@/components/Text';
import { contactsOffered, findFromContacts, type ContactsResult } from '@/data/live/contacts';
import { account } from '@/data/live/session';
import { useStore } from '@/data/store';
import { personMenu } from '@/features/friends/personMenu';
import type { Person } from '@/lib/types';
import { fonts, radius, usePalette } from '@/theme';

export function LivePeople({ q }: { q: string }) {
  const p = usePalette();
  const people = useStore((s) => s.people);
  const requests = useStore((s) => s.requests);
  const requested = useStore((s) => s.requested);
  const [found, setFound] = useState<{ term: string; people: Person[] } | null>(null);
  const [fromContacts, setFromContacts] = useState<ContactsResult | 'loading' | null>(null);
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
  const others = (results ?? []).filter((x) => !following.has(x.id));

  const checkContacts = async () => {
    setFromContacts('loading');
    setFromContacts(await findFromContacts().catch(() => ({ error: 'Couldn’t check your contacts just now. Try again.' })));
  };

  const contactMatches = fromContacts && fromContacts !== 'loading' && 'people' in fromContacts ? fromContacts.people.filter((x) => !following.has(x.id)) : null;

  const more = (person: Person) => (
    <Pressable onPress={() => personMenu(person)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`More: report or block ${person.name}`} style={styles.more}>
      <Icon name="dots-horizontal" size={20} color={p.ink2} />
    </Pressable>
  );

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
              {more(person)}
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
                {more(person)}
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

      {contactsOffered && results === null && (
        <>
          {fromContacts === null || fromContacts === 'loading' ? (
            <Pressable
              onPress={checkContacts}
              disabled={fromContacts === 'loading'}
              style={({ pressed }) => [styles.contactsRow, { borderBottomColor: p.hairline, opacity: pressed ? 0.6 : 1 }]}
              accessibilityRole="button"
            >
              <Icon name="account-multiple-outline" size={22} color={p.ink} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.notifyTitle, { color: p.ink }]}>Find friends from your contacts</Text>
                <Text style={[styles.fine, { color: p.ink2 }]}>Your contacts stay on your phone.</Text>
              </View>
              {fromContacts === 'loading' ? <ActivityIndicator color={p.ink2} /> : <Icon name="chevron-right" size={18} color={p.ink3} />}
            </Pressable>
          ) : (
            <>
              <Text style={[styles.section, { color: p.ink3 }]}>From your contacts</Text>
              {'denied' in fromContacts && (
                <Pressable onPress={() => void Linking.openSettings()} accessibilityRole="button">
                  <Text style={[styles.none, { color: p.ink2 }]}>
                    Pinky needs your contacts for this. <Text style={{ color: p.ink, textDecorationLine: 'underline' }}>Open Settings</Text>
                  </Text>
                </Pressable>
              )}
              {'error' in fromContacts && <Text style={[styles.none, { color: p.ink2 }]}>{fromContacts.error}</Text>}
              {contactMatches && contactMatches.length === 0 && (
                <Text style={[styles.none, { color: p.ink2 }]}>None of your contacts are on Pinky yet. Invite them below.</Text>
              )}
              {(contactMatches ?? []).map((person) => {
                const isAsked = asked.has(person.id);
                return (
                  <View key={person.id} style={[styles.row, { borderBottomColor: p.hairline }]}>
                    <Avatar person={person} size={40} />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.name, { color: p.ink }]}>{person.name}</Text>
                      <Text style={[styles.sub, { color: p.ink2 }]}>@{person.handle}</Text>
                    </View>
                    {more(person)}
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
        </>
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
  you: { marginHorizontal: 20, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  youRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  edit: { paddingTop: 14, paddingLeft: 2 },
  link: { fontSize: 15, textDecorationLine: 'underline' },
  label: { fontSize: 13.5, marginTop: 16, marginBottom: 8 },
  error: { fontSize: 14, marginTop: 10 },
  fine: { fontSize: 13.5 },
  notifyRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  notifyTitle: { fontSize: 15 },
  more: { width: 30, height: 34, alignItems: 'center', justifyContent: 'center' },
  blockedRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  links: { flexDirection: 'row', gap: 20, marginTop: 18 },
  contactsRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 20, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  phoneRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  phoneInput: { flex: 1, height: 40, borderRadius: radius.md, paddingHorizontal: 12, fontSize: 15 },
});
