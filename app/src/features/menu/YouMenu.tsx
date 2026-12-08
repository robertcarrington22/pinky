// The ⋯ menu on Home (Robert, Dec 3, 2026: "a three dot top right tab that has all the typical
// things", set like the Ledger place card). A page sheet: you (postmark, name, Edit), three
// tiles (From Beli, Invite, Your month), then rows (Notifications, Blocked people, Help, Privacy,
// Terms), sign out and delete account, and which build this is. Notifications, Blocked and Edit
// open in place. Account rows only exist in the live app; the demo shows the rest.
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { choose } from '@/components/choose';
import { CloseButton } from '@/components/CloseButton';
import { ColorSwatches } from '@/components/ColorSwatches';
import { Icon, type IconName } from '@/components/Glyph';
import { Postmark } from '@/components/Signature';
import { Text, TextInput } from '@/components/Text';
import { shareInvite } from '@/data/invite';
import { LINKS } from '@/data/links';
import { contactSettings, setFindable, setMyPhone, type ContactSettings } from '@/data/live/contacts';
import { LIVE } from '@/data/live/config';
import { allowPush, getNotifyPrefs, setNotifyPrefs, type NotifyPrefs } from '@/data/live/push';
import { account } from '@/data/live/session';
import { useStore } from '@/data/store';
import { pickPhoto } from '@/features/photo/pickPhoto';
import { normalizePhone } from '@/lib/contacts';
import { monthName } from '@/lib/dates';
import { lastMonth } from '@/lib/recap';
import { count } from '@/lib/words';
import { fonts, radius, usePalette } from '@/theme';

type Open = 'edit' | 'notify' | 'blocked' | null;

/** "Pinky 1.0.0 · build 7"; the web preview has no build number. */
function appVersion(): string {
  const v = Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '';
  const b = Application.nativeBuildVersion;
  return `Pinky ${v}${b ? ` · build ${b}` : ''}`;
}

export function YouMenu({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const meId = useStore((s) => s.meId);
  const people = useStore((s) => s.people);
  const visits = useStore((s) => s.visits);
  const movedIn = useStore((s) => s.movedIn);
  const me = people.find((x) => x.id === meId);
  const been = visits.filter((v) => v.userId === meId && v.status === 'been').length;

  const [open, setOpen] = useState<Open>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [prefs, setPrefs] = useState<NotifyPrefs | null>(null);
  const [blocked, setBlocked] = useState<{ id: string; handle: string; name: string }[] | null>(null);
  const [contactPrefs, setContactPrefs] = useState<ContactSettings | null>(null);
  const [phone, setPhone] = useState('');

  // Read each part when it opens, so the sheet itself opens instantly.
  useEffect(() => {
    if (!LIVE) return;
    if (open === 'notify') getNotifyPrefs().then(setPrefs).catch(() => setPrefs({ sends: true, weekly: true }));
    if (open === 'blocked') account.blocked().then(setBlocked).catch(() => setBlocked([]));
    if (open === 'edit') contactSettings().then(setContactPrefs).catch(() => setContactPrefs(null));
  }, [open]);

  const toggle = (o: Open) => setOpen((cur) => (cur === o ? null : o));
  // Close the sheet first, then go: a pushed screen under a page sheet would stay hidden.
  const go = (fn: () => void) => {
    onClose();
    setTimeout(fn, Platform.OS === 'ios' ? 350 : 0);
  };

  const changePhoto = async () => {
    const picked = await pickPhoto({ square: true }).catch(() => null);
    if (!picked) return;
    setUploading(true);
    setError(null);
    const msg = await account.setPhoto(picked);
    setUploading(false);
    if (msg) setError(msg);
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

  const unblock = async (id: string) => {
    setBlocked((b) => (b ?? []).filter((x) => x.id !== id));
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
            onClose();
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

  const since = movedIn ? `Here since ${monthName(movedIn)}${movedIn.slice(0, 4) !== String(new Date().getFullYear()) ? ` ${movedIn.slice(0, 4)}` : ''}` : 'Your New York';
  const sw = { trackColor: { true: p.ink, false: p.hairline }, thumbColor: '#FFFFFF', ios_backgroundColor: p.hairline } as const;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal onRequestClose={onClose}
      // Opens fresh each time: nothing left expanded from last time.
      onShow={() => {
        setOpen(null);
        setError(null);
      }}
    >
      <ScrollView
        style={{ backgroundColor: p.bg }}
        contentContainerStyle={{ paddingTop: Platform.OS === 'ios' ? 18 : insets.top + 18, paddingBottom: insets.bottom + 28, paddingHorizontal: 18 }}
        keyboardShouldPersistTaps="handled"
      >
        {/* You: postmark, name, Edit. */}
        <Animated.View entering={FadeInDown.duration(280)} style={styles.head}>
          <Pressable onPress={LIVE ? changePhoto : undefined} disabled={!LIVE || uploading} accessibilityRole="button" accessibilityLabel="Change your photo">
            {me ? <Avatar person={me} size={48} glow={false} /> : <View style={[styles.blank, { backgroundColor: p.fill }]} />}
            {uploading && <ActivityIndicator color={p.ink} style={StyleSheet.absoluteFill} />}
          </Pressable>
          <View style={{ flex: 1 }}>
            <Postmark>{since}</Postmark>
            <Text style={[styles.name, { color: p.ink }]} numberOfLines={1}>
              {me?.name ?? 'You'}
            </Text>
            <Text style={[styles.sub, { color: p.ink3 }]}>
              {me ? `@${me.handle} · ` : ''}
              {count(been, 'place')}
            </Text>
          </View>
          {LIVE && me ? (
            <Pressable onPress={() => toggle('edit')} hitSlop={10} accessibilityRole="button" accessibilityState={{ expanded: open === 'edit' }}>
              <Text style={[styles.edit, { color: p.ink2 }]}>{open === 'edit' ? 'Done' : 'Edit'}</Text>
            </Pressable>
          ) : (
            <CloseButton onPress={onClose} />
          )}
        </Animated.View>

        {open === 'edit' && me && (
          <Animated.View entering={FadeInDown.duration(220)} style={[styles.panel, { backgroundColor: p.fill }]}>
            <Pressable onPress={changePhoto} disabled={uploading} accessibilityRole="button" hitSlop={6}>
              <Text style={[styles.link, { color: p.ink }]}>{me.photo ? 'Change photo' : 'Add a photo'}</Text>
            </Pressable>
            <Text style={[styles.label, { color: p.ink2 }]}>Your color on friends’ maps</Text>
            <ColorSwatches value={me.color} onChange={(c) => void account.setColor(c)} />
            {contactPrefs && (
              <>
                <Text style={[styles.label, { color: p.ink2 }]}>Your phone</Text>
                {contactPrefs.phoneHint ? (
                  <View style={styles.line}>
                    <Text style={[styles.small, { color: p.ink, flex: 1 }]}>Number ending in {contactPrefs.phoneHint}</Text>
                    <Pressable onPress={removePhone} hitSlop={8} accessibilityRole="button" accessibilityLabel="Remove your phone number">
                      <Text style={[styles.small, styles.under, { color: p.ink }]}>Remove</Text>
                    </Pressable>
                  </View>
                ) : (
                  <View style={styles.line}>
                    <TextInput
                      value={phone}
                      onChangeText={(t) => setPhone(t.slice(0, 24))}
                      placeholder="(212) 555-0123"
                      placeholderTextColor={p.ink3}
                      keyboardType="phone-pad"
                      autoComplete="tel"
                      textContentType="telephoneNumber"
                      style={[styles.input, { color: p.ink, backgroundColor: p.bg }]}
                      accessibilityLabel="Your phone number"
                    />
                    <Pressable onPress={savePhone} disabled={!phone.trim()} style={[styles.pill, { borderColor: p.ink3, opacity: phone.trim() ? 1 : 0.5 }]} accessibilityRole="button">
                      <Text style={[styles.small, { color: p.ink }]}>Save</Text>
                    </Pressable>
                  </View>
                )}
                <Text style={[styles.fine, { color: p.ink3 }]}>So friends who have your number can find you. Never shown to anyone.</Text>
                <View style={styles.line}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.small, { color: p.ink }]}>Let friends find me from their contacts</Text>
                    <Text style={[styles.fine, { color: p.ink2 }]}>By your email{contactPrefs.phoneHint ? ' or phone' : ''}. They still need your yes to see your map.</Text>
                  </View>
                  <Switch
                    value={contactPrefs.findable}
                    onValueChange={async (on) => {
                      setContactPrefs({ ...contactPrefs, findable: on });
                      const msg = await setFindable(on);
                      if (msg) setError(msg);
                    }}
                    {...sw}
                    accessibilityLabel="Let friends find me from their contacts"
                  />
                </View>
              </>
            )}
          </Animated.View>
        )}

        {/* Tiles. */}
        <Animated.View entering={FadeInDown.delay(60).duration(280)} style={styles.tiles}>
          <Tile icon="tray-arrow-down" label="From Beli" onPress={() => go(() => router.push('/import-beli'))} />
          <Tile icon="account-plus-outline" label="Invite" onPress={() => void shareInvite(me?.handle)} />
          <Tile icon="calendar-month-outline" label="Your month" onPress={() => go(() => router.push({ pathname: '/recap', params: { month: lastMonth(new Date().toISOString().slice(0, 10)) } }))} />
        </Animated.View>

        {/* Rows. */}
        <Animated.View entering={FadeInDown.delay(120).duration(280)} style={[styles.rows, { borderTopColor: p.hairline }]}>
          {LIVE && (
            <Row icon="bell-outline" label="Notifications" open={open === 'notify'} onPress={() => toggle('notify')}>
              {prefs &&
                (
                  [
                    ['sends', 'When a friend sends you a place', 'Right away, with their note.'],
                    ['weekly', 'Your week on Pinky', 'Sunday morning, one line. Friends’ visits are never sent as they happen.'],
                  ] as const
                ).map(([key, title, sub]) => (
                  <View key={key} style={styles.line}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.small, { color: p.ink }]}>{title}</Text>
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
                      {...sw}
                      accessibilityLabel={title}
                    />
                  </View>
                ))}
            </Row>
          )}
          {LIVE && (
            <Row icon="cancel" label="Blocked people" open={open === 'blocked'} onPress={() => toggle('blocked')}>
              {blocked === null ? (
                <ActivityIndicator color={p.ink2} style={{ alignSelf: 'flex-start' }} />
              ) : blocked.length === 0 ? (
                <Text style={[styles.small, { color: p.ink2 }]}>Nobody. Block someone from the ⋯ next to their name.</Text>
              ) : (
                blocked.map((b) => (
                  <View key={b.id} style={styles.line}>
                    <Text style={[styles.small, { color: p.ink, flex: 1 }]}>
                      {b.name} <Text style={{ color: p.ink3 }}>@{b.handle}</Text>
                    </Text>
                    <Pressable onPress={() => unblock(b.id)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Unblock ${b.name}`}>
                      <Text style={[styles.small, styles.under, { color: p.ink }]}>Unblock</Text>
                    </Pressable>
                  </View>
                ))
              )}
            </Row>
          )}
          <Row icon="help-circle-outline" label="Help and support" onPress={() => void Linking.openURL(LINKS.support)} />
          <Row icon="lock-outline" label="Privacy" onPress={() => void Linking.openURL(LINKS.privacy)} />
          <Row icon="file-document-outline" label="Terms" onPress={() => void Linking.openURL(LINKS.terms)} />
        </Animated.View>

        {error && <Text style={[styles.error, { color: p.ink }]}>{error}</Text>}

        {LIVE && (
          <Animated.View entering={FadeInDown.delay(180).duration(280)} style={styles.foot}>
            <Pressable onPress={() => go(() => void account.signOut())} accessibilityRole="button" hitSlop={10}>
              <Text style={[styles.small, { color: p.ink2 }]}>Sign out</Text>
            </Pressable>
            <Pressable onPress={deleteAccount} disabled={deleting} accessibilityRole="button" hitSlop={10}>
              {deleting ? <ActivityIndicator color={p.ink2} /> : <Text style={[styles.small, { color: p.ink2 }]}>Delete account</Text>}
            </Pressable>
          </Animated.View>
        )}

        {/* Which build this is, so a TestFlight install can be told from the last one. */}
        <View style={styles.version}>
          <Postmark>{appVersion()}</Postmark>
        </View>
      </ScrollView>
    </Modal>
  );
}

/** One of the three tiles: icon over word, on the fill. */
function Tile({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const p = usePalette();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.tile, { backgroundColor: p.fill, opacity: pressed ? 0.6 : 1 }]}>
      <Icon name={icon} size={20} color={p.ink} />
      <Text style={[styles.tileLabel, { color: p.ink }]}>{label}</Text>
    </Pressable>
  );
}

/** A Ledger row: outline icon, words, chevron. With children it opens in place. */
function Row({ icon, label, onPress, open, children }: { icon: IconName; label: string; onPress: () => void; open?: boolean; children?: ReactNode }) {
  const p = usePalette();
  const opens = open !== undefined;
  return (
    <View style={[styles.rowWrap, { borderBottomColor: p.hairline }]}>
      <Pressable
        onPress={onPress}
        accessibilityRole={opens ? 'button' : 'link'}
        accessibilityState={opens ? { expanded: open } : undefined}
        style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}
      >
        <Icon name={icon} size={18} color={p.ink2} />
        <Text style={[styles.rowText, { color: p.ink }]}>{label}</Text>
        <Icon name={open ? 'chevron-up' : opens ? 'chevron-down' : 'chevron-right'} size={18} color={p.ink3} />
      </Pressable>
      {open && children ? (
        <Animated.View entering={FadeInDown.duration(200)} style={styles.rowBody}>
          {children}
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  blank: { width: 48, height: 48, borderRadius: 24 },
  name: { ...fonts.display, fontSize: 28, lineHeight: 32, letterSpacing: -0.7, marginTop: 2 },
  sub: { fontSize: 13, marginTop: 1 },
  edit: { fontSize: 14.5, textDecorationLine: 'underline' },
  panel: { marginTop: 14, padding: 14, borderRadius: radius.md },
  label: { fontSize: 13, marginTop: 14, marginBottom: 8 },
  link: { fontSize: 14.5, textDecorationLine: 'underline' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  input: { flex: 1, height: 40, borderRadius: radius.sm, paddingHorizontal: 12, fontSize: 15 },
  pill: { height: 36, paddingHorizontal: 16, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  small: { fontSize: 14, lineHeight: 19 },
  under: { textDecorationLine: 'underline' },
  fine: { fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  tiles: { flexDirection: 'row', gap: 6, marginTop: 18 },
  tile: { flex: 1, minHeight: 64, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 10, paddingHorizontal: 4 },
  tileLabel: { fontSize: 11.5, lineHeight: 14, textAlign: 'center' },
  rows: { marginTop: 16, borderTopWidth: StyleSheet.hairlineWidth },
  rowWrap: { borderBottomWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 46, paddingVertical: 10 },
  rowText: { flex: 1, fontSize: 14.5, lineHeight: 19 },
  rowBody: { paddingLeft: 30, paddingBottom: 12, gap: 4 },
  error: { fontSize: 14, marginTop: 12 },
  foot: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 18 },
  version: { alignItems: 'center', marginTop: 26 },
});
