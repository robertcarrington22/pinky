// Live app only, inside the Friends tab: people asking to follow you (approve or decline),
// people on Pinky who match your search (follow; they approve), and you: your picture and
// color (tap Edit to change them) and sign out.
// Following someone shows their map once they say yes; they see yours only if they follow you.
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { ColorSwatches } from '@/components/ColorSwatches';
import { Text } from '@/components/Text';
import { account } from '@/data/live/session';
import { useStore } from '@/data/store';
import { pickPhoto } from '@/features/photo/pickPhoto';
import type { Person } from '@/lib/types';
import { fonts, radius, usePalette } from '@/theme';

export function LivePeople({ q }: { q: string }) {
  const p = usePalette();
  const meId = useStore((s) => s.meId);
  const people = useStore((s) => s.people);
  const requests = useStore((s) => s.requests);
  const requested = useStore((s) => s.requested);
  const [found, setFound] = useState<{ term: string; people: Person[] } | null>(null);
  const [editing, setEditing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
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

  const changePhoto = async () => {
    const picked = await pickPhoto({ square: true }).catch(() => null);
    if (!picked) return;
    setUploading(true);
    setError(null);
    const msg = await account.setPhoto(picked);
    setUploading(false);
    if (msg) setError(msg);
  };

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
        <View style={[styles.you, { borderBottomColor: p.hairline }]}>
          <View style={styles.youRow}>
            <Pressable onPress={changePhoto} disabled={uploading} accessibilityRole="button" accessibilityLabel="Change your photo">
              <Avatar person={me} size={48} />
              {uploading && <ActivityIndicator color={p.ink} style={StyleSheet.absoluteFill} />}
            </Pressable>
            <View style={{ flex: 1 }}>
              <Text style={[styles.name, { color: p.ink }]}>{me.name}</Text>
              <Text style={[styles.sub, { color: p.ink2 }]}>@{me.handle}</Text>
            </View>
            <Pressable onPress={() => setEditing((e) => !e)} style={[styles.btn, { backgroundColor: p.fill }]} accessibilityRole="button">
              <Text style={[styles.btnText, { color: p.ink }]}>{editing ? 'Done' : 'Edit'}</Text>
            </Pressable>
          </View>
          {editing && (
            <View style={styles.edit}>
              <Pressable onPress={changePhoto} disabled={uploading} accessibilityRole="button" hitSlop={6}>
                <Text style={[styles.link, { color: p.ink }]}>{me.photo ? 'Change photo' : 'Add a photo'}</Text>
              </Pressable>
              <Text style={[styles.label, { color: p.ink2 }]}>Your color on friends’ maps</Text>
              <ColorSwatches value={me.color} onChange={(c) => void account.setColor(c)} />
              {error && <Text style={[styles.error, { color: p.ink }]}>{error}</Text>}
              <Pressable onPress={() => account.signOut()} accessibilityRole="button" hitSlop={8} style={{ marginTop: 18 }}>
                <Text style={[styles.fine, { color: p.ink2, textDecorationLine: 'underline' }]}>Sign out</Text>
              </Pressable>
            </View>
          )}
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
  you: { marginHorizontal: 20, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  youRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  edit: { paddingTop: 14, paddingLeft: 2 },
  link: { fontSize: 15, textDecorationLine: 'underline' },
  label: { fontSize: 13.5, marginTop: 16, marginBottom: 8 },
  error: { fontSize: 14, marginTop: 10 },
  fine: { fontSize: 13.5 },
});
