// Find friends from your contacts (Robert, Oct 22, 2026; supabase/migrations/*_contacts.sql).
// The phone reads the emails and numbers in your contacts, hashes each one here, and asks which
// hashes belong to people on Pinky who can be found; the contacts never leave the phone and the
// server keeps nothing it's sent. A match is a suggestion: following still needs their yes.
// Also your own side: add a phone so friends who have it can find you, and turn finding off.
// Contacts need build 17 (expo-contacts is native); older builds don't offer it.
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import { HASH_PREFIX, batches, contactKeys, type ContactCard } from '@/lib/contacts';
import type { Person } from '@/lib/types';

import { getState } from '../store';
import { supabase } from './client';
import { type ProfileRow, signAvatars, toPerson } from './sync';

/** Whether this build can read contacts (iPhone, build 17 and later). */
export const contactsOffered = Platform.OS !== 'web' && requireOptionalNativeModule('ExpoContacts') !== null;

export type ContactsResult = { people: Person[] } | { denied: true } | { error: string };

async function sha256(s: string): Promise<string> {
  const Crypto = await import('expo-crypto');
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, HASH_PREFIX + s);
}

/** Ask for contacts (once), then who among them is on Pinky. */
export async function findFromContacts(): Promise<ContactsResult> {
  if (!contactsOffered) return { error: 'Update Pinky to find friends from your contacts.' };
  const Contacts = await import('expo-contacts/legacy');
  const perm = await Contacts.requestPermissionsAsync();
  if (perm.status !== 'granted') return { denied: true };
  const { data } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.Emails, Contacts.Fields.PhoneNumbers] });
  const cards: ContactCard[] = data.map((c) => ({
    emails: (c.emails ?? []).map((e) => e.email),
    // A number saved without +1 reads in the country the phone filed it under.
    phones: (c.phoneNumbers ?? []).map((n) => ({ number: n.number, country: n.countryCode })),
  }));
  const keys = contactKeys(cards);
  if (!keys.length) return { people: [] };
  const hashes = await Promise.all(keys.map(sha256));
  const rows: ProfileRow[] = [];
  for (const batch of batches(hashes)) {
    const { data: found, error } = await supabase.rpc('find_contacts', { p_hashes: batch });
    if (error) return { error: /too many lookups/i.test(error.message) ? 'You’ve checked a lot today. Try again tomorrow.' : 'Couldn’t check your contacts just now. Try again.' };
    rows.push(...((found ?? []) as ProfileRow[]));
  }
  const me = getState().meId;
  const unique = [...new Map(rows.filter((r) => r.id !== me).map((r) => [r.id, r])).values()];
  await signAvatars(unique);
  return { people: unique.map(toPerson) };
}

export type ContactSettings = { findable: boolean; phoneHint: string | null; hasEmail: boolean };

export async function contactSettings(): Promise<ContactSettings | null> {
  const { data, error } = await supabase.rpc('my_contact_settings');
  const row = (data as { findable: boolean; phone_hint: string | null; has_email: boolean }[] | null)?.[0];
  if (error || !row) return null;
  return { findable: row.findable, phoneHint: row.phone_hint, hasEmail: row.has_email };
}

/** Your phone as +E.164, or null to remove it. */
export async function setMyPhone(e164: string | null): Promise<string | null> {
  const { error } = await supabase.rpc('set_my_phone', { p_phone: e164 });
  return error ? 'Couldn’t save your number. Check it and try again.' : null;
}

export async function setFindable(on: boolean): Promise<string | null> {
  const { error } = await supabase.rpc('set_findable', { p_on: on });
  return error ? 'Couldn’t save that. Try again.' : null;
}
