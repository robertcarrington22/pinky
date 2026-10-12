// Who's signed in, and the account actions: sign in with Apple or a 6-digit email code,
// make your profile (name, handle, color, picture), sign out, and follow people. In the demo build
// (not LIVE) you're always "ready" and none of this runs.
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import type { Person } from '@/lib/types';

import { EMPTY, api, getState, replaceState } from '../store';
import { supabase } from './client';
import { LIVE } from './config';
import { plus } from '../plus';
import { photoBytes } from './photoBytes';
import { remote } from './remote';
import { PROFILE_COLUMNS, type ProfileRow, refresh, rememberAvatar, signAvatars, startSync, toPerson } from './sync';

export type SessionStatus = 'loading' | 'signedOut' | 'needsProfile' | 'ready';

type Snapshot = { status: SessionStatus; email: string | null; suggestedName: string };
let snap: Snapshot = { status: LIVE ? 'loading' : 'ready', email: null, suggestedName: '' };
const listeners = new Set<() => void>();
function set(next: Partial<Snapshot>) {
  snap = { ...snap, ...next };
  listeners.forEach((l) => l());
}

export function useSession(): Snapshot {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snap,
    () => snap,
  );
}

/** Load what the server has and decide where you land. */
async function settle() {
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  if (!user) return set({ status: 'signedOut', email: null });
  // Someone else's cached map on this phone? Start clean.
  if (getState().meId && getState().meId !== user.id) replaceState(EMPTY);
  set({ email: user.email ?? null });
  const r = await refresh();
  if (r === 'noProfile') return set({ status: 'needsProfile' });
  if (r === 'signedOut') return set({ status: 'signedOut' });
  // 'ok', or 'offline' with your cached map: either way you're in.
  if (r === 'offline' && getState().meId !== user.id) {
    // Offline on a fresh install: we can't tell yet whether you have a profile.
    return set({ status: snap.status === 'ready' ? 'ready' : 'needsProfile' });
  }
  set({ status: 'ready' });
  startSync();
  void plus.refresh();
}

if (LIVE) {
  void settle();
  supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_IN') void settle();
    if (event === 'SIGNED_OUT') {
      remote.clear();
      replaceState(EMPTY);
      set({ status: 'signedOut', email: null });
    }
  });
}

const friendly = (msg: string) =>
  /rate limit|security purposes|after \d+ seconds/i.test(msg)
    ? 'Too many tries. Wait a minute and try again.'
    : /invalid|expired/i.test(msg)
      ? 'That code didn’t work. Check it, or send a new one.'
      : /fetch|network/i.test(msg)
        ? 'No connection. Try again when you’re back online.'
        : msg;

/** Upload a profile picture and point your profile at it; the old one is deleted. */
async function uploadAvatar(me: string, photo: string): Promise<string | null> {
  const bytes = await photoBytes(photo);
  if (!bytes) return 'Couldn’t read that photo. Try another.';
  const path = `${me}/avatar-${Date.now().toString(36)}.jpg`;
  const up = await supabase.storage.from('avatars').upload(path, bytes, { contentType: 'image/jpeg', upsert: true });
  if (up.error) return friendly(up.error.message);
  const old = await supabase.from('profiles').select('avatar_url').eq('id', me).maybeSingle();
  const { error } = await supabase.from('profiles').update({ avatar_url: path }).eq('id', me);
  if (error) return friendly(error.message);
  // Show the photo on this phone right away; others get a signed link on their next sync.
  rememberAvatar(path, photo);
  const prev = old.data?.avatar_url as string | null | undefined;
  if (prev && prev !== path) void supabase.storage.from('avatars').remove([prev]);
  return null;
}

export const account = {
  /** Email a 6-digit code. Creates the account the first time. */
  async sendEmailCode(email: string): Promise<string | null> {
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { shouldCreateUser: true } });
    return error ? friendly(error.message) : null;
  },

  async verifyEmailCode(email: string, code: string): Promise<string | null> {
    const { error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: 'email' });
    return error ? friendly(error.message) : null;
  },

  appleAvailable: Platform.OS === 'ios',

  /** One tap with Apple (iPhone). Returns an error message, or null when signed in. */
  async signInWithApple(): Promise<string | null> {
    try {
      const Apple = await import('expo-apple-authentication');
      const cred = await Apple.signInAsync({
        requestedScopes: [Apple.AppleAuthenticationScope.FULL_NAME, Apple.AppleAuthenticationScope.EMAIL],
      });
      if (!cred.identityToken) return 'Apple didn’t send a sign-in token. Try again.';
      const name = [cred.fullName?.givenName, cred.fullName?.familyName].filter(Boolean).join(' ');
      if (name) set({ suggestedName: name });
      const { error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: cred.identityToken });
      return error ? friendly(error.message) : null;
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === 'ERR_REQUEST_CANCELED') return null;
      return 'Sign in with Apple isn’t available right now. Use your email instead.';
    }
  },

  async handleTaken(handle: string): Promise<boolean> {
    const { data } = await supabase.from('profiles').select('id').eq('handle', handle).maybeSingle();
    const me = (await supabase.auth.getSession()).data.session?.user.id;
    return !!data && data.id !== me;
  },

  async createProfile(p: { name: string; handle: string; color: number; movedIn: string | null; photo?: string | null }): Promise<string | null> {
    const me = (await supabase.auth.getSession()).data.session?.user.id;
    if (!me) return 'You’re signed out. Sign in again.';
    const { error } = await supabase
      .from('profiles')
      .insert({ id: me, display_name: p.name.trim(), handle: p.handle, color: p.color, moved_in_on: p.movedIn });
    if (error) return /duplicate|unique/i.test(error.message) ? 'That handle is taken. Try another.' : friendly(error.message);
    // The picture is a nice-to-have: if it doesn't upload, you're still in.
    if (p.photo) await uploadAvatar(me, p.photo);
    await settle();
    return null;
  },

  /** A new profile picture (a photo from pickPhoto({ square: true })). */
  async setPhoto(photo: string): Promise<string | null> {
    const me = getState().meId;
    if (!me) return 'You’re signed out. Sign in again.';
    const msg = await uploadAvatar(me, photo);
    if (msg) return msg;
    await refresh();
    return null;
  },

  /** Your color on friends' maps. */
  async setColor(color: number): Promise<string | null> {
    const me = getState().meId;
    replaceState({ ...getState(), people: getState().people.map((x) => (x.id === me ? { ...x, color } : x)) });
    const { error } = await supabase.from('profiles').update({ color }).eq('id', me);
    if (error) return friendly(error.message);
    await refresh();
    return null;
  },

  async signOut() {
    await supabase.auth.signOut();
  },

  // People.
  async search(q: string): Promise<Person[]> {
    const term = q.trim().replace(/^@/, '').replace(/[%,()]/g, '');
    if (term.length < 2) return [];
    const me = getState().meId;
    const { data } = await supabase
      .from('profiles')
      .select(PROFILE_COLUMNS)
      .or(`handle.ilike.%${term}%,display_name.ilike.%${term}%`)
      .neq('id', me)
      .limit(20);
    const rows = (data ?? []) as ProfileRow[];
    await signAvatars(rows);
    return rows.map(toPerson);
  },

  async follow(id: string) {
    const me = getState().meId;
    replaceState({ ...getState(), requested: [...(getState().requested ?? []), id] });
    await supabase.from('follows').insert({ follower_id: me, followee_id: id });
    await refresh();
  },

  async accept(id: string) {
    const me = getState().meId;
    replaceState({ ...getState(), requests: (getState().requests ?? []).filter((p) => p.id !== id) });
    await supabase.from('follows').update({ status: 'accepted' }).eq('follower_id', id).eq('followee_id', me);
    await refresh();
  },

  async decline(id: string) {
    const me = getState().meId;
    replaceState({ ...getState(), requests: (getState().requests ?? []).filter((p) => p.id !== id) });
    await supabase.from('follows').delete().eq('follower_id', id).eq('followee_id', me);
  },

  async unfollow(id: string) {
    const me = getState().meId;
    await supabase.from('follows').delete().eq('follower_id', me).eq('followee_id', id);
    await refresh();
  },

  refresh,
};

// Development only, web preview: drive account and store actions from the console (the
// preview can't open a file picker for a test, for example).
if (__DEV__ && Platform.OS === 'web') Object.assign((globalThis as { __pinky?: object }).__pinky ?? {}, { account, api });
