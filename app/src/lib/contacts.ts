// Find friends from your contacts (data/contacts.ts). The emails and phone numbers on a contact
// card, written the one way the server writes them (supabase/migrations/*_contacts.sql:
// lowercase emails, phones as +E.164), so the same person hashes the same on both sides. The
// hash itself is sha256(HASH_PREFIX + key), hex. Pure: no React Native.
import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';

export const HASH_PREFIX = 'pinky:';
/** find_contacts takes at most this many hashes a call. */
export const HASHES_PER_CALL = 3000;

export function normalizeEmail(raw: string): string | null {
  const e = raw.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

/** "+12122289682", or null when it isn't a real number. Numbers without a country code are read as `country`. */
export function normalizePhone(raw: string, country: CountryCode = 'US'): string | null {
  const n = parsePhoneNumberFromString(raw.trim(), country);
  return n && n.isValid() ? n.number : null;
}

/** "Phone ending in 82" for your own number in settings. */
export function phoneHint(e164: string): string {
  return e164.slice(-2);
}

/** A phone as the address book has it; `country` is where it was filed ("us"), if known. */
export type ContactPhone = string | { number?: string; country?: string };
export type ContactCard = { emails?: (string | undefined)[]; phones?: (ContactPhone | undefined)[] };

const region = (cc: string | undefined, fallback: CountryCode): CountryCode =>
  cc && /^[a-z]{2}$/i.test(cc) ? (cc.toUpperCase() as CountryCode) : fallback;

/** Every email and phone across these contacts, normalized and once each. */
export function contactKeys(cards: ContactCard[], country: CountryCode = 'US'): string[] {
  const keys = new Set<string>();
  for (const c of cards) {
    for (const e of c.emails ?? []) {
      const k = e && normalizeEmail(e);
      if (k) keys.add(k);
    }
    for (const ph of c.phones ?? []) {
      if (!ph) continue;
      const k = typeof ph === 'string' ? normalizePhone(ph, country) : ph.number ? normalizePhone(ph.number, region(ph.country, country)) : null;
      if (k) keys.add(k);
    }
  }
  return [...keys];
}

/** Split into calls the server accepts. */
export function batches<T>(items: T[], size = HASHES_PER_CALL): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
