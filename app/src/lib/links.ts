// Signed links for photos and profile pictures (data/live/sync.ts). A signed link works for
// whoever holds it until it runs out, even after a block, an unshare or Just me, so links are
// short (a day) and the app re-signs one once it's under half its life. docs/SECURITY.md S-09.

export const LINK_SECONDS = 24 * 60 * 60;

/** A link and when it stops working (ms since epoch; Infinity for a copy on this phone). */
export type Link = { url: string; expiresAt: number };

/** A photo on this phone ("photos/x.jpg", a file or data URL), not a link from the server. */
export const isLocal = (uri: string) => !/^https?:\/\//i.test(uri);

/** Good for at least half its life still. */
export function fresh(link: Link | undefined, now: number, seconds = LINK_SECONDS): link is Link {
  return !!link && link.expiresAt - now > (seconds * 1000) / 2;
}

/** The storage paths that need a new link: no link yet, or one past half its life. */
export function toSign(paths: (string | null | undefined)[], links: Map<string, Link>, now: number, seconds = LINK_SECONDS): string[] {
  return [...new Set(paths.filter((p): p is string => !!p && !fresh(links.get(p), now, seconds)))];
}
