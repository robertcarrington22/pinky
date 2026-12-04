// Things shared into Pinky (app/save.tsx). What arrives is kept on the phone until you're
// signed in, then read: lib/shared does the reading; this fills in what the link alone can't say,
// for free. A TikTok link's caption comes from TikTok's public oEmbed endpoint (no key, no
// cost); a Google Maps short link is followed to the full one, which names the place. Instagram
// posts aren't fetched (that would mean scraping), so you type the name; the post is kept.
import { parseShared, type Shared } from '@/lib/shared';

import { LIVE } from './live/config';
import { storage } from './storage';

const KEY = LIVE ? 'pinky.shared' : 'places.shared';

export type SharedPayload = { text?: string | null; url?: string | null; title?: string | null };

/** A share you walked away from stops waiting after an hour, so it never takes over a later launch. */
const KEEP_MS = 60 * 60 * 1000;

export const shares = {
  /** Something shared into Pinky in the last hour that hasn't been saved yet. */
  pending(): SharedPayload | null {
    try {
      const raw = storage.get(KEY);
      if (!raw) return null;
      const { at, ...p } = JSON.parse(raw) as SharedPayload & { at?: number };
      return at && Date.now() - at < KEEP_MS ? p : null;
    } catch {
      return null;
    }
  },
  remember: (p: SharedPayload) => storage.set(KEY, JSON.stringify({ ...p, at: Date.now() })),
  forget: () => storage.set(KEY, ''),
};

async function withTimeout<T>(p: Promise<T>, ms = 5000): Promise<T | null> {
  return Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]).catch(() => null);
}

/** TikTok's caption and author for a video link, or null. */
async function tiktokCaption(url: string): Promise<{ caption: string; author?: string } | null> {
  const res = await withTimeout(fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`));
  if (!res || !res.ok) return null;
  const j = (await res.json().catch(() => null)) as { title?: string; author_name?: string } | null;
  return j?.title ? { caption: j.title, author: j.author_name } : null;
}

/** A maps.app.goo.gl short link, followed to the long one (which names the place). */
async function expand(url: string): Promise<string> {
  const res = await withTimeout(fetch(url, { method: 'GET', redirect: 'follow' }));
  return res?.url && res.url !== url ? res.url : url;
}

/** Read what was shared, filling in the caption or the full link where we can, for free. */
export async function readShared(p: SharedPayload): Promise<Shared & { author?: string }> {
  let s = parseShared(p.text, p.url, p.title);
  if (s.source === 'tiktok' && s.url) {
    const t = await tiktokCaption(s.url);
    if (t) s = { ...parseShared([t.caption, p.text].filter(Boolean).join('\n'), s.url, p.title), source: 'tiktok' };
    return { ...s, author: t?.author };
  }
  if (s.source === 'google_maps' && s.url && /goo\.gl/.test(s.url)) {
    const long = await expand(s.url);
    if (long !== s.url) s = { ...parseShared(p.text?.replace(s.url, long) ?? long, long, p.title), url: s.url };
  }
  return s;
}
