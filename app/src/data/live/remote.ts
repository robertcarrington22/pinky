// Writes to the live backend. Every change is applied on the phone first (store.ts) and
// then queued here, in order, in a small outbox kept on the phone. The outbox flushes
// whenever there's a signed-in session and a connection; anything that fails for a
// network reason waits for the next try, so adding a place on the subway still works.
// Ids for new places and notes are made on the phone (pin_place takes them), so nothing
// ever has to be renamed after the server answers. A change the server turns down for good,
// or that keeps failing for a day, is dropped (you're told once), so it can't hold up the rest.
import { AppState } from 'react-native';

import { choose } from '@/components/choose';
import { classify, countTry, shouldGiveUp, type Failure, type Tries } from '@/lib/outbox';
import type { Category, LatLng } from '@/lib/types';

import { storage } from '../storage';
import { supabase } from './client';
import { photoBytes } from './photoBytes';

export type PinOp = {
  kind: 'pin';
  placeId: string;
  /** True when the phone made this place (send its id as p_new_id). */
  isNew: boolean;
  name: string;
  category: Category;
  kindName?: string;
  coord: LatLng;
  address?: string;
  score: number | null;
  /** "fsq:<id>" when picked from the directory. */
  poiId?: string;
};
export type VisitOp = {
  kind: 'visit';
  placeId: string;
  patch: { status?: 'been' | 'want'; score?: number | null; visit_count?: number; only_me?: boolean };
};
export type ThoughtOp = {
  kind: 'thought';
  id: string;
  placeId: string;
  body: string;
  visitedOn: string;
  /** A photo on this phone ("photos/x.jpg" or a data URL on web), uploaded with the note. */
  photo?: string;
};
export type ShareOp = { kind: 'share'; id: string; shared: boolean };
/** `after`: held until then (ms since epoch) so Undo can take it back before it's sent. */
export type RemoveOp = { kind: 'remove'; placeId: string; after?: number };
/** A place sent to a friend (send_place), and your answer to one sent to you (respond_send). */
export type SendOp = { kind: 'send'; placeId: string; to: string; message: string | null };
export type AnswerOp = { kind: 'answer'; id: string; yes: boolean };
/** Your lists: make or rename one, delete one, and put a place on one or take it off. */
export type ListOp = { kind: 'list'; id: string; title: string; slug: string };
export type ListDeleteOp = { kind: 'listDelete'; id: string };
export type ListItemOp = { kind: 'listItem'; listId: string; placeId: string; add: boolean; position: number };
/** Plans with friends: make one (with its places), pick the place, delete it. */
export type PlanOp = { kind: 'plan'; id: string; title: string; slug: string; friendIds: string[]; placeIds: string[] };
export type PlanChooseOp = { kind: 'planChoose'; id: string; placeId: string };
export type PlanDeleteOp = { kind: 'planDelete'; id: string };
/** For everyone (migration *_community.sql): price and good-for on your visit, a photo for everyone, a fix. */
export type FactsOp = { kind: 'facts'; placeId: string; price: number | null; goodFor: string[] };
export type PhotoPublicOp = { kind: 'photoPublic'; id: string; on: boolean };
export type FlagOp = { kind: 'flag'; placeId: string; flag: 'closed' | 'hours' | 'location' };
export type ReportPhotoOp = { kind: 'reportPhoto'; path: string; reason: string };
export type UncheckOp = { kind: 'uncheck'; placeId: string; visitCount: number; firstVisitedOn: string | null };
export type Op = PinOp | VisitOp | ThoughtOp | ShareOp | RemoveOp | SendOp | AnswerOp | ListOp | ListDeleteOp | ListItemOp | PlanOp | PlanChooseOp | PlanDeleteOp | FactsOp | PhotoPublicOp | FlagOp | ReportPhotoOp | UncheckOp;

/** A queued change, with its counted tries (lib/outbox). */
type Queued = Op & Tries;

const KEY = 'pinky.outbox.v1';

function load(): Queued[] {
  try {
    return JSON.parse(storage.get(KEY) || '[]') as Queued[];
  } catch {
    return [];
  }
}
let queue: Queued[] = load();
const save = () => storage.set(KEY, JSON.stringify(queue));

/** Photo paths uploaded this session: local path -> storage path. */
export const uploadedPhotos = new Map<string, string>();

/** Try again later. `counts`: the server answered (lib/outbox 'retry'), so it's a try toward giving up. */
class Retry extends Error {
  constructor(
    message: string,
    readonly counts = false,
  ) {
    super(message);
  }
}

/** Network trouble or a missing session waits; server trouble waits and counts; anything else is a real rejection. */
function check(error: Failure | null, status?: number) {
  if (!error) return;
  const verdict = classify({ ...error, status: error.status ?? status });
  if (verdict === 'reject') throw new Error(error.message ?? 'rejected');
  throw new Retry(error.message ?? '', verdict === 'retry');
}

async function me(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Retry('signed out');
  return id;
}

async function run(op: Op) {
  const uid = await me();
  switch (op.kind) {
    case 'pin': {
      const poi = op.poiId?.startsWith('fsq:') ? op.poiId.slice(4) : null;
      const { data, error, status } = await supabase.rpc('pin_place', {
        p_name: op.name,
        p_category: op.category,
        p_lat: op.coord.latitude,
        p_lng: op.coord.longitude,
        p_score: op.score,
        p_address: op.address ?? null,
        p_place_id: op.isNew ? null : op.placeId,
        p_poi_id: poi,
        p_kind: op.kindName ?? null,
        p_new_id: op.isNew ? op.placeId : null,
      });
      check(error, status);
      // Someone already added this directory place: the server kept theirs. Point anything
      // still queued for our id at the real one (the next refresh swaps it on screen too).
      const real = typeof data === 'string' ? data : null;
      if (real && real !== op.placeId) {
        queue = queue.map((o) => ('placeId' in o && o.placeId === op.placeId ? { ...o, placeId: real } : o));
        save();
      }
      return;
    }
    case 'visit': {
      const { error, status } = await supabase
        .from('visits')
        .update({ ...op.patch, updated_at: new Date().toISOString() })
        .eq('user_id', uid)
        .eq('place_id', op.placeId);
      check(error, status);
      return;
    }
    case 'thought': {
      let photoPath: string | null = null;
      if (op.photo) {
        photoPath = uploadedPhotos.get(op.photo) ?? `${uid}/${op.id}.jpg`;
        if (!uploadedPhotos.has(op.photo)) {
          const bytes = await photoBytes(op.photo);
          if (bytes) {
            const { error } = await supabase.storage.from('photos').upload(photoPath, bytes, { contentType: 'image/jpeg', upsert: true });
            if (error && classify(error as Failure) === 'reject') {
              // Refused for good (too big, not a picture, not allowed): keep the words, drop the photo.
              photoPath = null;
              droppedPhoto = true;
              queue = queue.map((o) => (o === op ? { ...o, photo: undefined } : o)); // not again on a retry
              save();
            } else {
              check(error as Failure | null);
              uploadedPhotos.set(op.photo, photoPath);
            }
          } else {
            photoPath = null; // the file is gone; keep the words
          }
        }
      }
      if (!op.body && !photoPath) return;
      // New or edited, by the phone-made id; the server checks it's yours and so is the photo.
      const { error, status } = await supabase.rpc('save_thought', {
        p_id: op.id,
        p_place: op.placeId,
        p_body: op.body,
        p_visited_on: op.visitedOn,
        p_photo_path: photoPath,
      });
      check(error, status);
      return;
    }
    case 'share': {
      const { error, status } = await supabase.from('thoughts').update({ shared: op.shared }).eq('id', op.id).eq('user_id', uid);
      check(error, status);
      return;
    }
    case 'send': {
      const { error } = await supabase.rpc('send_place', { p_to: op.to, p_place: op.placeId, p_message: op.message });
      check(error);
      return;
    }
    case 'answer': {
      const { error } = await supabase.rpc('respond_send', { p_id: op.id, p_yes: op.yes });
      check(error);
      return;
    }
    case 'list': {
      const { error } = await supabase.from('lists').upsert({ id: op.id, user_id: uid, title: op.title, slug: op.slug, updated_at: new Date().toISOString() }, { onConflict: 'id' });
      check(error);
      return;
    }
    case 'listDelete': {
      const { error } = await supabase.from('lists').delete().eq('id', op.id).eq('user_id', uid);
      check(error);
      return;
    }
    case 'listItem': {
      const { error } = op.add
        ? await supabase.from('list_items').upsert({ list_id: op.listId, place_id: op.placeId, position: op.position }, { onConflict: 'list_id,place_id' })
        : await supabase.from('list_items').delete().eq('list_id', op.listId).eq('place_id', op.placeId);
      check(error);
      return;
    }
    case 'plan': {
      const p = await supabase.from('plans').upsert({ id: op.id, user_id: uid, title: op.title, slug: op.slug, friend_ids: op.friendIds }, { onConflict: 'id' });
      check(p.error);
      const o = await supabase.from('plan_options').upsert(
        op.placeIds.map((place_id, position) => ({ plan_id: op.id, place_id, position })),
        { onConflict: 'plan_id,place_id' },
      );
      check(o.error);
      return;
    }
    case 'planChoose': {
      const { error } = await supabase.from('plans').update({ chosen_place_id: op.placeId }).eq('id', op.id).eq('user_id', uid);
      check(error);
      return;
    }
    case 'planDelete': {
      const { error } = await supabase.from('plans').delete().eq('id', op.id).eq('user_id', uid);
      check(error);
      return;
    }
    case 'uncheck': {
      const { error } = await supabase.rpc('undo_check_off', { p_place: op.placeId, p_visit_count: op.visitCount, p_first_visited_on: op.firstVisitedOn });
      check(error);
      return;
    }
    case 'facts': {
      const { error } = await supabase.rpc('set_visit_facts', { p_place: op.placeId, p_price: op.price, p_good_for: op.goodFor });
      check(error);
      return;
    }
    case 'photoPublic': {
      const { error } = await supabase.rpc('set_photo_public', { p_thought: op.id, p_public: op.on });
      check(error);
      return;
    }
    case 'flag': {
      const { error } = await supabase.rpc('flag_place', { p_place: op.placeId, p_kind: op.flag });
      check(error);
      return;
    }
    case 'reportPhoto': {
      const { error } = await supabase.rpc('report_photo', { p_path: op.path, p_reason: op.reason });
      check(error);
      return;
    }
    case 'remove': {
      const t = await supabase.from('thoughts').delete().eq('user_id', uid).eq('place_id', op.placeId);
      check(t.error, t.status);
      const v = await supabase.from('visits').delete().eq('user_id', uid).eq('place_id', op.placeId);
      check(v.error, v.status);
      return;
    }
  }
}

let flushing: Promise<void> | null = null;
let dropped = 0;
let droppedPhoto = false;

/** Once per flush that lost something (S-16): the change is already on screen, so say it didn't stick. */
function tellDropped() {
  if (dropped) {
    choose('A change didn’t save', 'Pinky couldn’t save something you just changed, so it won’t be there after the next refresh. Try it again.', [{ label: 'OK' }]);
  } else if (droppedPhoto) {
    choose('A photo didn’t save', 'Your words did. Try adding the photo again.', [{ label: 'OK' }]);
  }
  dropped = 0;
  droppedPhoto = false;
}
const listeners = new Set<() => void>();

/** Send everything waiting, in order. Resolves when the outbox is empty or stuck on the network. */
export function flush(): Promise<void> {
  if (flushing) return flushing;
  flushing = (async () => {
    while (queue.length) {
      const op = queue[0];
      // A removal waiting out its Undo window holds the line (order matters), then goes.
      if (op.kind === 'remove' && op.after && op.after > Date.now()) {
        setTimeout(() => void flush(), op.after - Date.now() + 50);
        break;
      }
      try {
        await run(op);
      } catch (e) {
        if (e instanceof Retry) {
          const now = Date.now();
          const head = queue[0]; // run() may have updated it (a dropped photo, a renamed place)
          const tried = e.counts ? { ...head, ...countTry(head, now) } : head;
          if (!shouldGiveUp(tried, now)) {
            if (tried !== head) {
              queue = [tried, ...queue.slice(1)];
              save();
            }
            break;
          }
        }
        // The server said no for good (a bad value, a place that no longer exists), or kept
        // failing for a day: drop it so the rest can go.
        dropped++;
        if (__DEV__) console.warn('[pinky] dropped a change the server rejected', op.kind, (e as Error).message);
      }
      queue = queue.slice(1);
      save();
    }
  })().finally(() => {
    flushing = null;
    tellDropped();
    listeners.forEach((l) => l());
  });
  return flushing;
}

export const pending = () => queue.length;
export function onFlushed(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

function enqueue(op: Op) {
  queue = [...queue, op];
  save();
  void flush();
}

export const remote = {
  pinPlace: (op: Omit<PinOp, 'kind'>) => enqueue({ kind: 'pin', ...op }),
  updateVisit: (placeId: string, patch: VisitOp['patch']) => enqueue({ kind: 'visit', placeId, patch }),
  addThought: (op: Omit<ThoughtOp, 'kind'>) => enqueue({ kind: 'thought', ...op }),
  setThoughtShared: (id: string, shared: boolean) => enqueue({ kind: 'share', id, shared }),
  sendPlace: (op: Omit<SendOp, 'kind'>) => enqueue({ kind: 'send', ...op }),
  respondSend: (id: string, yes: boolean) => enqueue({ kind: 'answer', id, yes }),
  saveList: (op: Omit<ListOp, 'kind'>) => enqueue({ kind: 'list', ...op }),
  deleteList: (id: string) => enqueue({ kind: 'listDelete', id }),
  listItem: (op: Omit<ListItemOp, 'kind'>) => enqueue({ kind: 'listItem', ...op }),
  savePlan: (op: Omit<PlanOp, 'kind'>) => enqueue({ kind: 'plan', ...op }),
  choosePlan: (id: string, placeId: string) => enqueue({ kind: 'planChoose', id, placeId }),
  deletePlan: (id: string) => enqueue({ kind: 'planDelete', id }),
  setFacts: (placeId: string, price: number | null, goodFor: string[]) => enqueue({ kind: 'facts', placeId, price, goodFor }),
  setPhotoPublic: (id: string, on: boolean) => enqueue({ kind: 'photoPublic', id, on }),
  flagPlace: (placeId: string, flag: FlagOp['flag']) => enqueue({ kind: 'flag', placeId, flag }),
  reportPhoto: (path: string, reason: string) => enqueue({ kind: 'reportPhoto', path, reason }),
  undoCheckOff: (placeId: string, visitCount: number, firstVisitedOn: string | null) => enqueue({ kind: 'uncheck', placeId, visitCount, firstVisitedOn }),
  /** `holdMs`: wait this long before sending, so `cancelRemove` can still take it back. */
  removePlace: (placeId: string, holdMs = 0) => enqueue({ kind: 'remove', placeId, ...(holdMs ? { after: Date.now() + holdMs } : {}) }),
  /** Undo: drop a removal that hasn't been sent yet. False once it's gone to the server. */
  cancelRemove: (placeId: string): boolean => {
    const i = queue.findIndex((o) => o.kind === 'remove' && o.placeId === placeId && !!o.after && o.after > Date.now());
    if (i === -1) return false;
    queue = queue.filter((_, k) => k !== i);
    save();
    void flush();
    return true;
  },
  /** Forget anything waiting (signing out). */
  clear: () => {
    queue = [];
    save();
  },
};

// Coming back to the app is a good moment to retry.
AppState.addEventListener('change', (s) => {
  if (s === 'active') void flush();
});
