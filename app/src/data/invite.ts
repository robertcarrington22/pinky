// Invite links (Robert, Oct 19, 2026): "Invite a friend" sends a link that lands them on your
// map. Every share makes a fresh one-time code (supabase/migrations/*_invites.sql). Opening the
// link (app/i.tsx) keeps the code on the phone until you're signed in and through first run;
// then you see who invited you, and one tap makes you friends both ways, no approval to wait for.
// The demo has no server: a code "demo-<person id>" stands for that seeded friend's invite.
import { Platform, Share } from 'react-native';

import { inviteText } from '@/lib/share';

import { LINKS } from './links';
import { LIVE } from './live/config';
import { supabase } from './live/client';
import { refresh } from './live/sync';
import { storage } from './storage';
import { getState } from './store';

/** Who sent an invite. */
export type Inviter = { id: string; name: string; handle: string };

const KEY = LIVE ? 'pinky.invite' : 'places.invite';
const DEMO = 'demo-';

type Row = { id: string; handle: string; display_name: string };
const toInviter = (r: Row): Inviter => ({ id: r.id, name: r.display_name, handle: r.handle });

export const invites = {
  /** The invite you opened, waiting for sign-in and first run. */
  pending: (): string | null => storage.get(KEY) || null,
  remember: (code: string) => storage.set(KEY, code),
  forget: () => storage.set(KEY, ''),

  /** A fresh link for one share, or null if one can't be made right now (offline). */
  async link(): Promise<string | null> {
    if (!LIVE) return LINKS.invite(`${DEMO}${getState().meId}`);
    const { data, error } = await supabase.rpc('create_invite');
    return error || typeof data !== 'string' ? null : LINKS.invite(data);
  },

  /** Who sent this invite, if it still works for you. Changes nothing. */
  async preview(code: string): Promise<Inviter | null> {
    if (!LIVE) return demoInviter(code);
    const { data, error } = await supabase.rpc('invite_preview', { p_code: code });
    const row = !error && Array.isArray(data) ? (data[0] as Row | undefined) : undefined;
    return row ? toInviter(row) : null;
  },

  /**
   * Say yes: friends both ways, then the inviter's map is loaded so it can open right away.
   * Null when the invite no longer works (used by someone else, expired, or your own).
   */
  async accept(code: string): Promise<Inviter | null> {
    if (!LIVE) return demoInviter(code);
    const { data, error } = await supabase.rpc('accept_invite', { p_code: code });
    const row = !error && Array.isArray(data) ? (data[0] as Row | undefined) : undefined;
    if (!row) return null;
    await refresh().catch(() => undefined);
    return toInviter(row);
  },
};

function demoInviter(code: string): Inviter | null {
  if (!code.startsWith(DEMO)) return null;
  const s = getState();
  const p = s.people.find((x) => x.id === code.slice(DEMO.length) && x.id !== s.meId);
  return p ? { id: p.id, name: p.name, handle: p.handle } : null;
}

/**
 * "Invite a friend" anywhere: the plain line, your handle, and a fresh link when there is one.
 * True once the share sheet says it went somewhere (any app, Copy included); false if you closed
 * it. The web preview has no real share sheet, so there it always counts.
 */
export async function shareInvite(handle?: string | null): Promise<boolean> {
  const link = await invites.link().catch(() => null);
  try {
    const r = await Share.share({ message: inviteText(handle, link) });
    return r.action === Share.sharedAction || Platform.OS === 'web';
  } catch {
    return Platform.OS === 'web';
  }
}
