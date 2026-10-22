// Live app only, inside the Friends tab: people asking to follow you (approve or decline),
// people on Pinky who match your search (follow; they approve), and you: your picture and
// color (tap Edit to change them), who you blocked, the privacy policy, terms and support,
// sign out and delete your account (App Store 5.1.1(v)). ··· on a person reports or blocks them.
// Following someone shows their map once they say yes; they see yours only if they follow you.
// Find friends from your contacts (data/live/contacts, build 17+), and under Edit: your phone so
// friends can find you, and whether they can.
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Switch, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { choose } from '@/components/choose';
import { Icon } from '@/components/Glyph';
import { ColorSwatches } from '@/components/ColorSwatches';
import { Text, TextInput } from '@/components/Text';
import { contactSettings, contactsOffered, findFromContacts, setFindable, setMyPhone, type ContactSettings, type ContactsResult } from '@/data/live/contacts';
import { allowPush, getNotifyPrefs, setNotifyPrefs, type NotifyPrefs } from '@/data/live/push';
import { account } from '@/data/live/session';
import { LINKS } from '@/data/links';
import { useStore } from '@/data/store';
import { personMenu } from '@/features/friends/personMenu';
import { pickPhoto } from '@/features/photo/pickPhoto';
import { normalizePhone } from '@/lib/contacts';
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
  const [blocked, setBlocked] = useState<{ id: string; handle: string; name: string }[]>([]);
  // Notifications (data/live/push): the two switches, read when you open Edit.
  const [prefs, setPrefs] = useState<NotifyPrefs | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [fromContacts, setFromContacts] = useState<ContactsResult | 'loading' | null>(null);
  const [contactPrefs, setContactPrefs] = useState<ContactSettings | null>(null);
  const [phone, setPhone] = useState('');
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
  // Who you blocked, while your account is open for editing.
  useEffect(() => {
    if (editing) account.blocked().then(setBlocked).catch(() => setBlocked([]));
    if (editing) getNotifyPrefs().then(setPrefs).catch(() => setPrefs({ sends: true, weekly: true }));
    if (editing) contactSettings().then(setContactPrefs).catch(() => setContactPrefs(null));
  }, [editing]);
  const results = active ? (found?.term === term ? found.people : []) : null;
  const searching = active && found?.term !== term;

  const following = new Set(people.map((x) => x.id));
  const asked = new Set(requested ?? []);
  const me = people.find((x) => x.id === meId);
  const others = (results ?? []).filter((x) => !following.has(x.id));

  const checkContacts = async () => {
    setFromContacts('loading');
    setFromContacts(await findFromContacts().catch(() => ({ error: 'Couldn’t check your contacts just now. Try again.' })));
  };

  const savePhone = async () => {
    const e164 = normalizePhone(phone);
    if (!e164) return setError('That phone number doesn’t look right.');
    setError(null);
    const msg = await setMyPhone(e164);
    if (msg) return setError(msg);
    setPhone('');
    setContactPrefs((c) => (c ? { ...c, phoneHint: e164.slice(-2) } : c));
  };

  const removePhone = async () => {
    const msg = await setMyPhone(null);
    if (msg) return setError(msg);
    setContactPrefs((c) => (c ? { ...c, phoneHint: null } : c));
  };

  const contactMatches = fromContacts && fromContacts !== 'loading' && 'people' in fromContacts ? fromContacts.people.filter((x) => !following.has(x.id)) : null;

  const changePhoto = async () => {
    const picked = await pickPhoto({ square: true }).catch(() => null);
    if (!picked) return;
    setUploading(true);
    setError(null);
    const msg = await account.setPhoto(picked);
    setUploading(false);
    if (msg) setError(msg);
  };

  const unblock = async (id: string) => {
    setBlocked((b) => b.filter((x) => x.id !== id));
    const msg = await account.unblock(id);
    if (msg) setError(msg);
  };

  const deleteAccount = () =>
    choose(
      'Delete your account?',
      'This permanently deletes your profile, places, scores, notes, photos, your list and who you follow. It can’t be undone.',
      [
        {
          label: 'Delete account',
          destructive: true,
          onPress: async () => {
            setDeleting(true);
            setError(null);
            const r = await account.deleteAccount();
            setDeleting(false);
            if (!r) return; // Cancelled at Apple's prompt.
            if ('error' in r) return setError(r.error);
            choose(
              'Your account is deleted',
              r.appleRevoked === false
                ? 'Everything you kept in Pinky is gone. To also remove Pinky from your Apple ID, open Settings, tap your name, then Sign in with Apple.'
                : 'Everything you kept in Pinky is gone. Thanks for trying it.',
              [{ label: 'OK', cancel: true }],
            );
          },
        },
        { label: 'Cancel', cancel: true },
      ],
    );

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
              {contactPrefs && (
                <>
                  <Text style={[styles.label, { color: p.ink2 }]}>Your phone</Text>
                  {contactPrefs.phoneHint ? (
                    <View style={styles.blockedRow}>
                      <Text style={[styles.fine, { color: p.ink, flex: 1 }]}>Number ending in {contactPrefs.phoneHint}</Text>
                      <Pressable onPress={removePhone} hitSlop={8} accessibilityRole="button" accessibilityLabel="Remove your phone number">
                        <Text style={[styles.fine, { color: p.ink, textDecorationLine: 'underline' }]}>Remove</Text>
                      </Pressable>
                    </View>
                  ) : (
                    <View style={styles.phoneRow}>
                      <TextInput
                        value={phone}
                        onChangeText={(t) => setPhone(t.slice(0, 24))}
                        placeholder="(212) 555-0123"
                        placeholderTextColor={p.ink3}
                        keyboardType="phone-pad"
                        autoComplete="tel"
                        textContentType="telephoneNumber"
                        style={[styles.phoneInput, { color: p.ink, backgroundColor: p.fill }]}
                        accessibilityLabel="Your phone number"
                      />
                      <Pressable onPress={savePhone} disabled={!phone.trim()} style={[styles.btn, { backgroundColor: p.fill, opacity: phone.trim() ? 1 : 0.5 }]} accessibilityRole="button">
                        <Text style={[styles.btnText, { color: p.ink }]}>Save</Text>
                      </Pressable>
                    </View>
                  )}
                  <Text style={[styles.fine, { color: p.ink3, marginTop: 4 }]}>So friends who have your number can find you. Never shown to anyone.</Text>
                  <View style={styles.notifyRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.notifyTitle, { color: p.ink }]}>Let friends find me from their contacts</Text>
                      <Text style={[styles.fine, { color: p.ink2 }]}>By your email{contactPrefs.phoneHint ? ' or phone' : ''}. They still need your yes to see your map.</Text>
                    </View>
                    <Switch
                      value={contactPrefs.findable}
                      onValueChange={async (on) => {
                        setContactPrefs({ ...contactPrefs, findable: on });
                        const msg = await setFindable(on);
                        if (msg) setError(msg);
                      }}
                      trackColor={{ true: p.ink, false: p.hairline }}
                      thumbColor="#FFFFFF"
                      ios_backgroundColor={p.hairline}
                      accessibilityLabel="Let friends find me from their contacts"
                    />
                  </View>
                </>
              )}
              {prefs && (
                <>
                  <Text style={[styles.label, { color: p.ink2 }]}>Notifications</Text>
                  {(
                    [
                      ['sends', 'When a friend sends you a place', 'Right away, with their note.'],
                      ['weekly', 'Your week on Pinky', 'Sunday morning, one line. Friends’ visits are never sent as they happen.'],
                    ] as const
                  ).map(([key, title, sub]) => (
                    <View key={key} style={styles.notifyRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.notifyTitle, { color: p.ink }]}>{title}</Text>
                        <Text style={[styles.fine, { color: p.ink2 }]}>{sub}</Text>
                      </View>
                      <Switch
                        value={prefs[key]}
                        onValueChange={async (on) => {
                          const next = { ...prefs, [key]: on };
                          setPrefs(next);
                          if (on) await allowPush();
                          await setNotifyPrefs(next);
                        }}
                        trackColor={{ true: p.ink, false: p.hairline }}
                        thumbColor="#FFFFFF"
                        ios_backgroundColor={p.hairline}
                        accessibilityLabel={title}
                      />
                    </View>
                  ))}
                </>
              )}
              {blocked.length > 0 && (
                <>
                  <Text style={[styles.label, { color: p.ink2 }]}>Blocked</Text>
                  {blocked.map((b) => (
                    <View key={b.id} style={styles.blockedRow}>
                      <Text style={[styles.fine, { color: p.ink, flex: 1 }]}>
                        {b.name} <Text style={{ color: p.ink3 }}>@{b.handle}</Text>
                      </Text>
                      <Pressable onPress={() => unblock(b.id)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Unblock ${b.name}`}>
                        <Text style={[styles.fine, { color: p.ink, textDecorationLine: 'underline' }]}>Unblock</Text>
                      </Pressable>
                    </View>
                  ))}
                </>
              )}
              {error && <Text style={[styles.error, { color: p.ink }]}>{error}</Text>}
              <View style={styles.links}>
                {(
                  [
                    ['Privacy', LINKS.privacy],
                    ['Terms', LINKS.terms],
                    ['Support', LINKS.support],
                  ] as const
                ).map(([label, url]) => (
                  <Pressable key={label} onPress={() => void Linking.openURL(url)} hitSlop={8} accessibilityRole="link">
                    <Text style={[styles.fine, { color: p.ink2, textDecorationLine: 'underline' }]}>{label}</Text>
                  </Pressable>
                ))}
              </View>
              <View style={styles.links}>
                <Pressable onPress={() => account.signOut()} accessibilityRole="button" hitSlop={8}>
                  <Text style={[styles.fine, { color: p.ink2, textDecorationLine: 'underline' }]}>Sign out</Text>
                </Pressable>
                <Pressable onPress={deleteAccount} disabled={deleting} accessibilityRole="button" hitSlop={8}>
                  {deleting ? (
                    <ActivityIndicator color={p.ink2} />
                  ) : (
                    <Text style={[styles.fine, { color: p.ink2, textDecorationLine: 'underline' }]}>Delete account</Text>
                  )}
                </Pressable>
              </View>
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
  notifyRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  notifyTitle: { fontSize: 15 },
  more: { width: 30, height: 34, alignItems: 'center', justifyContent: 'center' },
  blockedRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  links: { flexDirection: 'row', gap: 20, marginTop: 18 },
  contactsRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 20, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  phoneRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  phoneInput: { flex: 1, height: 40, borderRadius: radius.md, paddingHorizontal: 12, fontSize: 15 },
});
