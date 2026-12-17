// Reads the live backend into the store: you, the people you follow (and who've asked to
// follow you), every visit and note you're allowed to see (RLS decides), and the places
// they point at. Runs after sign-in, when the app comes back to the front, and every few
// minutes while it's open. It never overwrites changes still waiting in the outbox.
import { AppState } from 'react-native';

import { KINDS, kindFromName, type Kind } from '@/lib/kinds';
import { LINK_SECONDS, isLocal, toSign, type Link } from '@/lib/links';
import { PAGE, readAll, readChunks } from '@/lib/paging';
import { neighborhoodAt } from '@/lib/neighborhoods';
import type { Category, Person, Place, PlaceList, Plan, Send, Thought, Visit } from '@/lib/types';

import { EMPTY, getState, replaceState } from '../store';
import { supabase } from './client';
import { flush, pending } from './remote';
import { streetAddress } from '@/lib/address';

export type SyncResult = 'ok' | 'offline' | 'signedOut' | 'noProfile';

export type ProfileRow = { id: string; handle: string; display_name: string; color: number; avatar_url?: string | null; moved_in_on?: string | null };
export const PROFILE_COLUMNS = 'id, handle, display_name, color, avatar_url';

/** sync_visits_page and sync_thoughts_page rows (supabase/migrations/*_privacy_fixes.sql, *_sync_paging.sql). */
type VisitRow = {
  user_id: string;
  place_id: string;
  status: Visit['status'];
  score: number | string | null;
  visit_count: number;
  first_visited_on: string | null;
  updated_at: string;
  listed_on: string | null;
  checked_off_on: string | null;
  only_me: boolean;
};
/** my_sends rows (supabase/migrations/*_sends.sql): each send with its place and the friend. */
type SendRow = {
  id: string;
  from_me: boolean;
  other_id: string;
  other_name: string;
  other_handle: string;
  other_color: number;
  place_id: string;
  place_name: string;
  category: Category;
  kind: string | null;
  address: string | null;
  lat: number;
  lng: number;
  message: string | null;
  status: Send['status'] | 'expired';
  score: number | string | null;
  week: string;
};
type ThoughtRow = { id: string; user_id: string; place_id: string; visited_on: string; body: string; shared: boolean; photo_path: string | null; created_at: string };

// Signed links by storage path, one map per bucket. They last a day and are re-signed once
// under half that (lib/links, docs/SECURITY.md S-09), so a link someone kept stops working
// soon after a block or unshare, and a friend's photo never goes stale on screen.
const photoLinks = new Map<string, Link>();
const avatarLinks = new Map<string, Link>();

async function sign(bucket: 'photos' | 'avatars', links: Map<string, Link>, paths: (string | null | undefined)[]) {
  const now = Date.now();
  const need = toSign(paths, links, now);
  if (!need.length) return;
  const { data } = await supabase.storage.from(bucket).createSignedUrls(need, LINK_SECONDS);
  for (const s of data ?? []) if (s.path && s.signedUrl) links.set(s.path, { url: s.signedUrl, expiresAt: now + LINK_SECONDS * 1000 });
}

/** Right after you pick a profile picture: show the one on this phone. */
export function rememberAvatar(path: string, uri: string) {
  avatarLinks.set(path, { url: uri, expiresAt: Infinity });
}
export async function signAvatars(rows: ProfileRow[]) {
  await sign('avatars', avatarLinks, rows.map((r) => r.avatar_url));
}
export const toPerson = (r: ProfileRow): Person => {
  const photo = r.avatar_url ? avatarLinks.get(r.avatar_url)?.url : undefined;
  return { id: r.id, handle: r.handle, name: r.display_name, color: r.color, ...(photo ? { photo } : {}) };
};

export async function refresh(): Promise<SyncResult> {
  const { data } = await supabase.auth.getSession();
  const me = data.session?.user.id;
  if (!me) return 'signedOut';

  await flush();
  if (pending() > 0) return 'offline'; // unsent changes win; try again later

  const prof = await supabase.from('profiles').select(`${PROFILE_COLUMNS}, moved_in_on`).eq('id', me).maybeSingle();
  if (prof.error) return 'offline';
  if (!prof.data) return 'noProfile';

  // Everything below is read in pages or chunks: one response stops at the API's row cap,
  // and past it friends' places would go missing without a word (lib/paging, S-13).
  let from = 0;
  const edges = await readAll<{ follower_id: string; followee_id: string; status: string }>(async () => {
    const r = await supabase.from('follows').select('follower_id, followee_id, status').order('follower_id').order('followee_id').range(from, from + PAGE - 1);
    from += PAGE;
    return r;
  });
  if (edges.error) return 'offline';
  const rows = edges.data;
  const following = rows.filter((r) => r.follower_id === me && r.status === 'accepted').map((r) => r.followee_id as string);
  const requested = rows.filter((r) => r.follower_id === me && r.status === 'pending').map((r) => r.followee_id as string);
  const askers = rows.filter((r) => r.followee_id === me && r.status === 'pending').map((r) => r.follower_id as string);
  const ids = [me, ...following];
  const others = [...new Set([...following, ...askers])];

  // Visits and notes come through sync_visits_page / sync_thoughts_page: the same row rules,
  // and other people's dates only to the week (their exact dates aren't readable; S-06).
  const [profs, visitRows, thoughtRows, sendRows, listRows, itemRows, planRows, optionRows, mineRows] = await Promise.all([
    readChunks(others, 100, (chunk) => supabase.from('profiles').select(PROFILE_COLUMNS).in('id', chunk)),
    readAll<VisitRow>((after) =>
      supabase.rpc('sync_visits_page', { p_users: ids, p_after_user: after?.user_id ?? null, p_after_place: after?.place_id ?? null, p_limit: PAGE }),
    ),
    readAll<ThoughtRow>((after) => supabase.rpc('sync_thoughts_page', { p_users: ids, p_after: after?.id ?? null, p_limit: PAGE })),
    supabase.rpc('my_sends'),
    // Your lists (row rules: only yours).
    supabase.from('lists').select('id, title, slug, created_at').eq('user_id', me).order('created_at', { ascending: false }),
    supabase.from('list_items').select('list_id, place_id, position, added_at').order('position').order('added_at'),
    // Plans you started (row rules: only yours).
    supabase.from('plans').select('id, title, slug, friend_ids, chosen_place_id, created_at').eq('user_id', me).order('created_at', { ascending: false }).limit(20),
    supabase.from('plan_options').select('plan_id, place_id, position').order('position'),
    // What you gave everyone: price, good-for, photos shared with everyone (lib/insights).
    supabase.rpc('my_contributions'),
  ]);
  if (profs.error || visitRows.error || thoughtRows.error) return 'offline';
  // Sends are new (Oct 20, 2026): if the server doesn't have them yet, the rest still syncs.
  const srows = (sendRows.error ? [] : (sendRows.data ?? [])) as SendRow[];
  const vrows = visitRows.data;
  const trows = thoughtRows.data;
  // Lists are new (Oct 21, 2026): if the server doesn't have them yet, the rest still syncs.
  const lrows = (listRows.error ? [] : (listRows.data ?? [])) as { id: string; title: string; slug: string; created_at: string }[];
  const irows = (itemRows.error ? [] : (itemRows.data ?? [])) as { list_id: string; place_id: string }[];
  const prows = (planRows.error ? [] : (planRows.data ?? [])) as { id: string; title: string; slug: string; friend_ids: string[]; chosen_place_id: string | null; created_at: string }[];
  const orows = (optionRows.error ? [] : (optionRows.data ?? [])) as { plan_id: string; place_id: string }[];
  const crows = (mineRows.error ? [] : (mineRows.data ?? [])) as { place_id: string; price_level: number | null; good_for: string[]; public_photo_ids: string[] }[];
  const mineFacts = new Map(crows.map((c) => [c.place_id, c]));
  const publicPhotos = new Set(crows.flatMap((c) => c.public_photo_ids ?? []));

  const placeIds = [...new Set([...vrows.map((v) => v.place_id), ...trows.map((t) => t.place_id), ...irows.map((i) => i.place_id), ...orows.map((o) => o.place_id)])];
  const info = await readChunks(placeIds, PAGE, (chunk) => supabase.rpc('places_info', { p_ids: chunk }));
  if (info.error) return 'offline';

  const places = new Map<string, Place>();
  const addPlace = (r: { id: string; name: string; category: Category; kind: string | null; address: string | null; lat: number; lng: number }) => {
    const coord = { latitude: r.lat, longitude: r.lng };
    const kind = r.kind && (KINDS as Record<string, { category: Category }>)[r.kind]?.category === r.category ? (r.kind as Kind) : kindFromName(r.name, r.category);
    places.set(r.id, { id: r.id, name: r.name, category: r.category, kind, coord, address: streetAddress(r.address), neighborhoodId: neighborhoodAt(coord)?.id ?? 'unknown' });
  };
  for (const r of (info.data ?? []) as Parameters<typeof addPlace>[0][]) addPlace(r);
  // A place sent to you may be on nobody's map you can see yet: it comes with the send.
  for (const r of srows) if (!places.has(r.place_id)) addPlace({ id: r.place_id, name: r.place_name, category: r.category, kind: r.kind, address: r.address, lat: r.lat, lng: r.lng });
  const sends: Send[] = srows
    .filter((r) => r.status !== 'expired')
    .map((r) => ({
      id: r.id,
      fromMe: r.from_me,
      other: { id: r.other_id, handle: r.other_handle, name: r.other_name, color: r.other_color },
      placeId: r.place_id,
      message: r.message,
      status: r.status as Send['status'],
      score: r.score === null ? null : Number(r.score),
      week: r.week,
    }));

  const visits: Visit[] = vrows
    .filter((v) => places.has(v.place_id))
    .map((v) => ({
      userId: v.user_id,
      placeId: v.place_id,
      status: v.status,
      score: v.score === null ? null : Number(v.score),
      visitCount: v.visit_count,
      firstVisitedOn: v.first_visited_on,
      updatedAt: v.updated_at,
      listedOn: v.listed_on,
      checkedOffOn: v.checked_off_on,
      onlyMe: !!v.only_me,
      ...(v.user_id === me && mineFacts.has(v.place_id)
        ? { priceLevel: mineFacts.get(v.place_id)!.price_level, goodFor: mineFacts.get(v.place_id)!.good_for ?? [] }
        : {}),
    }));

  // Photos: keep the copy already on this phone; otherwise a short private link (above).
  const local = new Map(getState().thoughts.flatMap((t) => (t.photo && isLocal(t.photo) ? [[t.id, t.photo] as const] : [])));
  await sign('photos', photoLinks, trows.filter((t) => !local.has(t.id)).map((t) => t.photo_path));
  const thoughts: Thought[] = trows
    .filter((t) => places.has(t.place_id))
    .map((t) => {
      const photo = local.get(t.id) ?? (t.photo_path ? photoLinks.get(t.photo_path)?.url : undefined);
      return { id: t.id, userId: t.user_id, placeId: t.place_id, visitedOn: t.visited_on, body: t.body, shared: t.shared, ...(photo ? { photo } : {}), ...(publicPhotos.has(t.id) ? { photoPublic: true } : {}) };
    });

  await signAvatars([prof.data as ProfileRow, ...((profs.data ?? []) as ProfileRow[])]);
  const byId = new Map(((profs.data ?? []) as ProfileRow[]).map((r) => [r.id, toPerson(r)]));
  const people = [toPerson(prof.data as ProfileRow), ...following.map((id) => byId.get(id)).filter((p): p is Person => !!p)];
  const requests = askers.map((id) => byId.get(id)).filter((p): p is Person => !!p);

  // Friends' faces where we have them (their photo); the send's own row otherwise.
  const known = new Map([...people, ...requests].map((x) => [x.id, x]));
  for (const x of sends) x.other = known.get(x.other.id) ?? x.other;
  const lists: PlaceList[] = lrows.map((l) => ({
    id: l.id,
    title: l.title,
    slug: l.slug,
    placeIds: irows.filter((i) => i.list_id === l.id && places.has(i.place_id)).map((i) => i.place_id),
    createdAt: l.created_at,
  }));
  const plans: Plan[] = prows.map((x) => ({
    id: x.id,
    title: x.title,
    slug: x.slug,
    friendIds: x.friend_ids ?? [],
    placeIds: orows.filter((o) => o.plan_id === x.id && places.has(o.place_id)).map((o) => o.place_id),
    chosenId: x.chosen_place_id,
    createdAt: x.created_at,
  }));
  replaceState({ ...EMPTY, meId: me, people, places, visits, thoughts, movedIn: prof.data.moved_in_on ?? null, requests, requested, sends, lists, plans });
  return 'ok';
}

let timer: ReturnType<typeof setInterval> | null = null;

/** Keep the map fresh while the app is open. */
export function startSync() {
  if (timer) return;
  timer = setInterval(() => {
    if (AppState.currentState === 'active') void refresh();
  }, 3 * 60_000);
  AppState.addEventListener('change', (s) => {
    if (s === 'active') void refresh();
  });
}
