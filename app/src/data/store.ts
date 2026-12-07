// App state, the demo backend and the hook into the live one. Every write is applied
// here first (optimistic) and persisted on the phone. In live mode (data/live/config)
// each write is also queued for Supabase (data/live/remote) and the state is refreshed
// from the server (data/live/sync); in the demo it's Jess's seeded first months.
// Screens only ever call `api.*` and read via `useStore`.

import { getRandomBytes, randomUUID } from 'expo-crypto';
import { useSyncExternalStore } from 'react';

import { KINDS, kindFromName, type Kind } from '@/lib/kinds';
import { neighborhoodAt } from '@/lib/neighborhoods';
import { cleanTitle, slugFrom, toggled } from '@/lib/lists';
import { rankScore, type Rater } from '@/lib/rank';
import { clampScore } from '@/lib/score';
import { addSend, answerSend, cleanNote, completeSends } from '@/lib/sends';
import { putBack, takePlace, type Taken } from '@/lib/undo';
import type { Category, LatLng, Person, Place, PlaceList, Plan, Send, Thought, Visit } from '@/lib/types';

import { LIVE } from './live/config';
import { remote } from './live/remote';
import { ME, MOVED_IN, PEOPLE, PLACES, SEED_LISTS, SEED_PLANS, SEED_SENDS, SEED_THOUGHTS, SEED_VISITS } from './seed';
import { storage } from './storage';
import { streetAddress } from '@/lib/address';

export type State = {
  meId: string;
  people: Person[];
  places: Map<string, Place>;
  visits: Visit[];
  thoughts: Thought[];
  /** When you moved to New York ("Four months here"). */
  movedIn?: string | null;
  /** Live only: people asking to follow you, and people you've asked. */
  requests?: Person[];
  requested?: string[];
  /** Places sent between you and friends, both ways (lib/sends). */
  sends?: Send[];
  /** Your own lists, shareable as a link (lib/lists). */
  lists?: PlaceList[];
  /** Plans with friends you started (lib/plan). */
  plans?: Plan[];
};

const KEY = LIVE ? 'pinky.live.v1' : 'places.mock.v1';
/** How long an Undo is offered after taking something off your map. */
export const UNDO_MS = 6000;
const today = () => new Date().toISOString().slice(0, 10);
/** The Monday of a date's week (sends are dated to the week, like the server's). */
function weekOf(d: Date): string {
  const day = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day)).toISOString().slice(0, 10);
}

export const EMPTY: State = { meId: '', people: [], places: new Map(), visits: [], thoughts: [], movedIn: null, requests: [], requested: [], sends: [], lists: [], plans: [] };

function initialLive(): State {
  const saved = storage.get(KEY);
  if (!saved) return EMPTY;
  try {
    const s = JSON.parse(saved) as Omit<State, 'places'> & { places: Place[] };
    const places = s.places.map((p) => withKind({ ...p, address: streetAddress(p.address), neighborhoodId: neighborhoodAt(p.coord)?.id ?? 'unknown' }));
    return { ...EMPTY, ...s, places: new Map(places.map((p) => [p.id, p])) };
  } catch {
    return EMPTY;
  }
}

function initial(): State {
  if (LIVE) return initialLive();
  const base: State = {
    meId: ME,
    people: PEOPLE,
    places: new Map(PLACES.map((p) => [p.id, withKind(p)])),
    visits: SEED_VISITS,
    thoughts: SEED_THOUGHTS,
    movedIn: MOVED_IN,
    requests: [],
    requested: [],
    sends: SEED_SENDS,
    lists: SEED_LISTS,
    plans: SEED_PLANS,
  };
  const saved = storage.get(KEY);
  if (!saved) return base;
  try {
    const s = JSON.parse(saved) as { places: Place[]; visits: Visit[]; thoughts: Thought[]; sends?: Send[]; lists?: PlaceList[]; plans?: Plan[] };
    // Neighborhood ids come from the current shapes, so re-tag on load (ids change when the map is rebuilt).
    const places = s.places.map((p) => withKind({ ...p, address: streetAddress(p.address), neighborhoodId: neighborhoodAt(p.coord)?.id ?? 'unknown' }));
    // Saves from before the list existed have no list dates: borrow them from the seed.
    const seeded = new Map(SEED_VISITS.map((v) => [`${v.userId}:${v.placeId}`, v]));
    const visits = s.visits.map((v) => {
      const seed = seeded.get(`${v.userId}:${v.placeId}`);
      // Friends' sample visits gained dates (for the Friends feed); borrow them too.
      if (v.firstVisitedOn === null && seed?.firstVisitedOn) v = { ...v, firstVisitedOn: seed.firstVisitedOn, updatedAt: seed.updatedAt };
      if (v.listedOn !== undefined) return v;
      return { ...v, listedOn: seed?.listedOn ?? null, checkedOffOn: seed?.checkedOffOn ?? null };
    });
    return { ...base, places: new Map(places.map((p) => [p.id, p])), visits, thoughts: s.thoughts, sends: s.sends ?? SEED_SENDS, lists: s.lists ?? SEED_LISTS, plans: s.plans ?? SEED_PLANS };
  } catch {
    return base;
  }
}

let state = initial();
const listeners = new Set<() => void>();

function commit(next: State) {
  state = next;
  listeners.forEach((l) => l());
  const { places, ...rest } = next;
  storage.set(
    KEY,
    JSON.stringify(LIVE ? { ...rest, places: [...places.values()] } : { places: [...places.values()], visits: next.visits, thoughts: next.thoughts, sends: next.sends, lists: next.lists, plans: next.plans }),
  );
}

/** Live: swap in what the server says (data/live/sync), or clear on sign-out. */
export function replaceState(next: State) {
  commit(next);
}

export function useStore<T>(select: (s: State) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => select(state),
    () => select(state),
  );
}

export const getState = () => state;

// Live ids are real UUIDs made on the phone, so the server keeps them.
const uid = (prefix: string) => (LIVE ? randomUUID() : `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`);

function upsertVisit(visits: Visit[], next: Visit): Visit[] {
  const i = visits.findIndex((v) => v.userId === next.userId && v.placeId === next.placeId);
  if (i === -1) return [...visits, next];
  const copy = visits.slice();
  copy[i] = next;
  return copy;
}

/** A kind that fits the category, else the one the name suggests, else none. */
function fitKind(kind: Kind | undefined, name: string, category: Category): Kind | undefined {
  if (kind && KINDS[kind]?.category === category) return kind;
  return kindFromName(name, category);
}

/** Places saved before kinds existed (and the seed) get one from their name. */
function withKind(p: Place): Place {
  return p.kind ? p : { ...p, kind: fitKind(undefined, p.name, p.category) };
}

export type PinInput = {
  name: string;
  category: Category;
  /** From the directory when picked there; otherwise guessed from the name. */
  kind?: Kind;
  coord: LatLng;
  address?: string;
  /** null = "Not yet" (want to go). */
  score: number | null;
  thought?: string;
  /** A photo from the visit, saved with the thought. */
  photo?: string;
  existingPlaceId?: string;
  /** The directory id ("fsq:...") when picked from "What's here?" or search; lets the server dedupe. */
  poiId?: string;
  /** Just me: hidden from friends (see Visit.onlyMe). */
  onlyMe?: boolean;
};

export const api = {
  /** One call for the most important action in the app (mirrors `rpc pin_place`). */
  pinPlace(input: PinInput): string {
    const s = state;
    let placeId = input.existingPlaceId;
    let places = s.places;
    if (!placeId) {
      placeId = uid('p');
      places = new Map(places);
      places.set(placeId, {
        id: placeId,
        name: input.name.trim(),
        category: input.category,
        kind: fitKind(input.kind, input.name, input.category),
        coord: input.coord,
        address: input.address,
        neighborhoodId: neighborhoodAt(input.coord)?.id ?? 'unknown',
      });
    }
    const prev = s.visits.find((v) => v.userId === s.meId && v.placeId === placeId);
    const been = input.score !== null;
    const visits = upsertVisit(s.visits, {
      userId: s.meId,
      placeId,
      status: been ? 'been' : 'want',
      score: been ? clampScore(input.score!) : null,
      visitCount: been ? Math.max(1, prev?.visitCount ?? 0) : 0,
      firstVisitedOn: been ? (prev?.firstVisitedOn ?? today()) : null,
      updatedAt: new Date().toISOString(),
      listedOn: been ? (prev?.listedOn ?? null) : (prev?.listedOn ?? today()),
      checkedOffOn: been && prev?.status === 'want' ? today() : (prev?.checkedOffOn ?? null),
      onlyMe: input.onlyMe ?? prev?.onlyMe ?? false,
    });
    const body = input.thought?.trim() ?? '';
    const thought: Thought | null =
      body || input.photo ? { id: uid('t'), userId: s.meId, placeId, visitedOn: today(), body, shared: false, ...(input.photo ? { photo: input.photo } : {}) } : null;
    const thoughts = thought ? [...s.thoughts, thought] : s.thoughts;
    const onlyMe = input.onlyMe ?? prev?.onlyMe ?? false;
    const sends = been ? completeSends(s.sends ?? [], placeId, onlyMe) : s.sends;
    commit({ ...s, places, visits, thoughts, sends });
    if (LIVE) {
      const place = places.get(placeId)!;
      remote.pinPlace({
        placeId,
        isNew: !input.existingPlaceId,
        name: input.name.trim() || place.name,
        category: place.category,
        kindName: place.kind,
        coord: place.coord,
        address: place.address,
        score: been ? clampScore(input.score!) : null,
        poiId: input.poiId,
      });
      // pin_place leaves only_me alone on an existing visit, so set it whenever it was chosen.
      if (input.onlyMe !== undefined && input.onlyMe !== (prev?.onlyMe ?? false)) remote.updateVisit(placeId, { only_me: input.onlyMe });
      if (thought) remote.addThought({ id: thought.id, placeId, body: thought.body, visitedOn: thought.visitedOn, photo: thought.photo });
    }
    return placeId;
  },

  /**
   * Import from Beli in the demo (live imports go through `import_visits`, then a refresh): many
   * places at once, with no visit date (Beli doesn't say when), and a place already on your map
   * stays as it is. Returns how many were added.
   */
  importLocal(items: { name: string; category: Category; kind?: Kind; coord: LatLng; address?: string; placeId?: string; score: number | null }[]): number {
    const s = state;
    const places = new Map(s.places);
    let visits = s.visits;
    let added = 0;
    for (const it of items) {
      let placeId = it.placeId && places.has(it.placeId) ? it.placeId : undefined;
      if (!placeId) {
        const same = [...places.values()].find((p) => p.name.toLowerCase() === it.name.toLowerCase() && Math.abs(p.coord.latitude - it.coord.latitude) < 0.001 && Math.abs(p.coord.longitude - it.coord.longitude) < 0.001);
        placeId = same?.id;
      }
      if (!placeId) {
        placeId = uid('p');
        places.set(placeId, { id: placeId, name: it.name, category: it.category, kind: fitKind(it.kind, it.name, it.category), coord: it.coord, address: it.address, neighborhoodId: neighborhoodAt(it.coord)?.id ?? 'unknown' });
      }
      if (visits.some((v) => v.userId === s.meId && v.placeId === placeId)) continue;
      const been = it.score !== null;
      visits = upsertVisit(visits, {
        userId: s.meId,
        placeId,
        status: been ? 'been' : 'want',
        score: been ? clampScore(it.score!) : null,
        visitCount: been ? 1 : 0,
        firstVisitedOn: null,
        updatedAt: new Date().toISOString(),
        listedOn: null,
        checkedOffOn: null,
        onlyMe: false,
      });
      added += 1;
    }
    commit({ ...s, places, visits });
    return added;
  },

  rescore(placeId: string, score: number) {
    const s = state;
    const prev = s.visits.find((v) => v.userId === s.meId && v.placeId === placeId);
    commit({
      ...s,
      visits: upsertVisit(s.visits, {
        userId: s.meId,
        placeId,
        status: 'been',
        score: clampScore(score),
        visitCount: Math.max(1, prev?.visitCount ?? 0),
        firstVisitedOn: prev?.firstVisitedOn ?? today(),
        updatedAt: new Date().toISOString(),
        listedOn: prev?.listedOn ?? null,
        // Scoring something on your list is checking it off.
        checkedOffOn: prev?.status === 'want' ? today() : (prev?.checkedOffOn ?? null),
        onlyMe: prev?.onlyMe ?? false,
      }),
      // Scoring a place a friend sent you closes it (the server's trigger does the same).
      sends: completeSends(s.sends ?? [], placeId, prev?.onlyMe ?? false),
    });
    if (LIVE) remote.updateVisit(placeId, { status: 'been', score: clampScore(score), visit_count: Math.max(1, prev?.visitCount ?? 0) });
  },

  /**
   * Undo a check-off (Robert, Oct 22, 2026: scored a list place by accident): the place goes
   * back on your list exactly as `prev` had it. Friends' sends it closed stay closed.
   */
  undoCheckOff(prev: Visit) {
    const s = state;
    const now = s.visits.find((v) => v.userId === s.meId && v.placeId === prev.placeId);
    if (!now || now.status !== 'been' || prev.status !== 'want') return;
    commit({ ...s, visits: upsertVisit(s.visits, { ...prev, updatedAt: new Date().toISOString() }) });
    if (LIVE) remote.undoCheckOff(prev.placeId, prev.visitCount, prev.firstVisitedOn ?? null);
  },

  /**
   * You turned up at a place on your list and stayed (auto check-in). It's pinned and
   * checked off now; the score waits for you. No-op unless it's on your list.
   */
  arrive(placeId: string): boolean {
    const s = state;
    const prev = s.visits.find((v) => v.userId === s.meId && v.placeId === placeId);
    if (!prev || prev.status !== 'want') return false;
    commit({
      ...s,
      visits: upsertVisit(s.visits, {
        ...prev,
        status: 'been',
        score: null,
        visitCount: 1,
        firstVisitedOn: today(),
        checkedOffOn: today(),
        updatedAt: new Date().toISOString(),
      }),
    });
    if (LIVE) remote.updateVisit(placeId, { status: 'been', score: null, visit_count: 1 });
    return true;
  },

  beenAgain(placeId: string) {
    const s = state;
    const prev = s.visits.find((v) => v.userId === s.meId && v.placeId === placeId);
    if (!prev || prev.status !== 'been') return;
    commit({ ...s, visits: upsertVisit(s.visits, { ...prev, visitCount: prev.visitCount + 1, updatedAt: new Date().toISOString() }) });
    if (LIVE) remote.updateVisit(placeId, { visit_count: prev.visitCount + 1 });
  },

  /** Just me, or back to friends: who can see this place on your map. */
  setOnlyMe(placeId: string, onlyMe: boolean) {
    const s = state;
    const prev = s.visits.find((v) => v.userId === s.meId && v.placeId === placeId);
    if (!prev || !!prev.onlyMe === onlyMe) return;
    commit({ ...s, visits: upsertVisit(s.visits, { ...prev, onlyMe, updatedAt: new Date().toISOString() }) });
    if (LIVE) remote.updateVisit(placeId, { only_me: onlyMe });
  },

  wantToGo(placeId: string) {
    const s = state;
    if (s.visits.some((v) => v.userId === s.meId && v.placeId === placeId)) return;
    commit({
      ...s,
      visits: [
        ...s.visits,
        { userId: s.meId, placeId, status: 'want', score: null, visitCount: 0, firstVisitedOn: null, updatedAt: new Date().toISOString(), listedOn: today() },
      ],
    });
    const place = s.places.get(placeId);
    if (LIVE && place) {
      remote.pinPlace({ placeId, isNew: false, name: place.name, category: place.category, kindName: place.kind, coord: place.coord, address: place.address, score: null });
    }
  },

  addThought(placeId: string, body: string, photo?: string) {
    const s = state;
    if (!body.trim() && !photo) return;
    const t: Thought = { id: uid('t'), userId: s.meId, placeId, visitedOn: today(), body: body.trim(), shared: false, ...(photo ? { photo } : {}) };
    commit({ ...s, thoughts: [...s.thoughts, t] });
    if (LIVE) remote.addThought({ id: t.id, placeId, body: t.body, visitedOn: t.visitedOn, photo });
  },

  toggleThoughtShared(id: string) {
    const s = state;
    const t = s.thoughts.find((x) => x.id === id);
    commit({ ...s, thoughts: s.thoughts.map((x) => (x.id === id ? { ...x, shared: !x.shared } : x)) });
    if (LIVE && t) remote.setThoughtShared(id, !t.shared);
  },

  /**
   * Take a place off your map or list, with your notes and photos for it. Returns what was
   * taken, for `restorePlace` (Undo). Live, the server delete waits out the Undo window.
   */
  removePlace(placeId: string): Taken {
    const s = state;
    const { visits, thoughts, taken } = takePlace(s.meId, placeId, s.visits, s.thoughts);
    commit({ ...s, visits, thoughts });
    if (LIVE) remote.removePlace(placeId, UNDO_MS + 1000);
    return taken;
  },

  /** Undo a removal: everything comes back as it was. */
  restorePlace(taken: Taken) {
    const s = state;
    commit({ ...s, ...putBack(s.meId, taken, s.visits, s.thoughts) });
    if (!LIVE || remote.cancelRemove(taken.placeId)) return;
    // Too late to hold it back: send it all again (photos only when still on this phone).
    const place = s.places.get(taken.placeId);
    const v = taken.visit;
    if (place && v) {
      remote.pinPlace({ placeId: place.id, isNew: false, name: place.name, category: place.category, kindName: place.kind, coord: place.coord, address: place.address, score: v.status === 'been' ? v.score : null });
      if (v.onlyMe) remote.updateVisit(place.id, { only_me: true });
    }
    for (const t of taken.thoughts) {
      remote.addThought({ id: t.id, placeId: taken.placeId, body: t.body, visitedOn: t.visitedOn, photo: t.photo?.startsWith('http') ? undefined : t.photo });
      if (t.shared) remote.setThoughtShared(t.id, true);
    }
  },

  /** Send a place to a friend with a note; it lands on their Home. Again: the note changes. */
  sendPlace(placeId: string, toId: string, note?: string) {
    const s = state;
    const other = s.people.find((x) => x.id === toId);
    if (!other || toId === s.meId || !s.places.has(placeId)) return;
    const message = cleanNote(note);
    const send: Send = { id: uid('s'), fromMe: true, other, placeId, message, status: 'open', score: null, week: weekOf(new Date()) };
    commit({ ...s, sends: addSend(s.sends ?? [], send) });
    if (LIVE) remote.sendPlace({ placeId, to: toId, message });
  },

  /** "Add to your list" (yes: it goes on your list) or "Not for me". */
  respondSend(id: string, yes: boolean) {
    const s = state;
    const send = s.sends?.find((x) => x.id === id);
    if (!send || send.fromMe || send.status !== 'open') return;
    commit({ ...s, sends: answerSend(s.sends ?? [], id, yes) });
    if (yes) api.wantToGo(send.placeId);
    if (LIVE) remote.respondSend(id, yes);
  },

  /** A new list, optionally starting with a place. Returns its id ('' when the title is empty). */
  createList(title: string, placeId?: string): string {
    const s = state;
    const t = cleanTitle(title);
    if (!t) return '';
    const list: PlaceList = { id: uid('l'), title: t, slug: slugFrom(getRandomBytes(6)), placeIds: placeId ? [placeId] : [], createdAt: new Date().toISOString() };
    commit({ ...s, lists: [list, ...(s.lists ?? [])] });
    if (LIVE) {
      remote.saveList({ id: list.id, title: list.title, slug: list.slug });
      if (placeId) remote.listItem({ listId: list.id, placeId, add: true, position: 0 });
    }
    return list.id;
  },

  renameList(id: string, title: string) {
    const s = state;
    const t = cleanTitle(title);
    const list = s.lists?.find((l) => l.id === id);
    if (!t || !list || list.title === t) return;
    commit({ ...s, lists: (s.lists ?? []).map((l) => (l.id === id ? { ...l, title: t } : l)) });
    if (LIVE) remote.saveList({ id, title: t, slug: list.slug });
  },

  deleteList(id: string) {
    const s = state;
    commit({ ...s, lists: (s.lists ?? []).filter((l) => l.id !== id) });
    if (LIVE) remote.deleteList(id);
  },

  /** Put the place on the list (at the end), or take it off. */
  toggleInList(listId: string, placeId: string) {
    const s = state;
    const list = s.lists?.find((l) => l.id === listId);
    if (!list) return;
    const next = toggled(list, placeId);
    commit({ ...s, lists: (s.lists ?? []).map((l) => (l.id === listId ? next : l)) });
    if (LIVE) remote.listItem({ listId, placeId, add: next.placeIds.includes(placeId), position: next.placeIds.indexOf(placeId) });
  },

  /** What a place costs and what it's good for, on your visit, for everyone (lib/insights). */
  setVisitFacts(placeId: string, price: number | null, goodFor: string[]) {
    const s = state;
    const prev = s.visits.find((v) => v.userId === s.meId && v.placeId === placeId);
    if (!prev) return;
    commit({ ...s, visits: upsertVisit(s.visits, { ...prev, priceLevel: price, goodFor }) });
    if (LIVE) remote.setFacts(placeId, price, goodFor);
  },

  /** Share a photo with everyone on Pinky (without your name), or take it back. Never on Just me. */
  setPhotoPublic(thoughtId: string, on: boolean) {
    const s = state;
    const t = s.thoughts.find((x) => x.id === thoughtId && x.userId === s.meId && !!x.photo);
    if (!t) return;
    if (on && s.visits.some((v) => v.userId === s.meId && v.placeId === t.placeId && v.onlyMe)) return;
    commit({ ...s, thoughts: s.thoughts.map((x) => (x.id === thoughtId ? { ...x, photoPublic: on } : x)) });
    if (LIVE) remote.setPhotoPublic(thoughtId, on);
  },

  /** "Something wrong?": closed for good, wrong hours, wrong spot. Pinky checks with everyone's reports. */
  flagPlace(placeId: string, flag: 'closed' | 'hours' | 'location') {
    if (LIVE) remote.flagPlace(placeId, flag);
  },

  /** Report a photo someone shared with everyone. Two reports take it down. */
  reportPhoto(path: string, reason: 'not_the_place' | 'offensive' | 'person' | 'other') {
    if (LIVE) remote.reportPhoto(path, reason);
  },

  /** A plan with friends: these places to vote on. Returns it (for its link). */
  createPlan(title: string, friendIds: string[], placeIds: string[]): Plan | null {
    const s = state;
    const t = cleanTitle(title);
    if (!t || placeIds.length === 0) return null;
    const plan: Plan = { id: uid('pl'), title: t, slug: slugFrom(getRandomBytes(6)), friendIds, placeIds, chosenId: null, createdAt: new Date().toISOString() };
    commit({ ...s, plans: [plan, ...(s.plans ?? [])] });
    if (LIVE) remote.savePlan({ id: plan.id, title: plan.title, slug: plan.slug, friendIds, placeIds });
    return plan;
  },

  /**
   * Go with this place: it goes on your list (unless you've been), and to every Pinky friend
   * on the plan as a sent place ("We're going"), so it lands on their Home.
   */
  choosePlan(id: string, placeId: string) {
    const s = state;
    const plan = s.plans?.find((x) => x.id === id);
    if (!plan || !plan.placeIds.includes(placeId)) return;
    commit({ ...s, plans: (s.plans ?? []).map((x) => (x.id === id ? { ...x, chosenId: placeId } : x)) });
    if (LIVE) remote.choosePlan(id, placeId);
    if (!state.visits.some((v) => v.userId === s.meId && v.placeId === placeId)) api.wantToGo(placeId);
    for (const f of plan.friendIds) api.sendPlace(placeId, f, `We’re going: ${plan.title}`);
  },

  deletePlan(id: string) {
    const s = state;
    commit({ ...s, plans: (s.plans ?? []).filter((x) => x.id !== id) });
    if (LIVE) remote.deletePlan(id);
  },

  resetDemo() {
    if (LIVE) return;
    storage.set(KEY, '');
    commit({ ...initial(), visits: SEED_VISITS, thoughts: SEED_THOUGHTS, sends: SEED_SENDS, lists: SEED_LISTS, plans: SEED_PLANS, places: new Map(PLACES.map((p) => [p.id, p])) });
  },
};

/**
 * Mock stand-in for the `leaderboard_city` materialized view. In mock mode every
 * seeded person counts as an eligible rater; the live rule lives in SQL.
 */
export function mockRanking(s: State, limit = 25): string[] {
  const raters = new Map<string, Rater>();
  for (const p of s.people) {
    const all = s.visits.filter((v) => v.userId === p.id && v.score !== null).map((v) => v.score!);
    raters.set(p.id, { allScores: all, eligible: all.length >= 5 });
  }
  const byPlace = new Map<string, { rater: Rater; score: number; verified: boolean }[]>();
  for (const v of s.visits) {
    if (v.status !== 'been' || v.score === null) continue;
    const r = raters.get(v.userId);
    if (!r) continue;
    const arr = byPlace.get(v.placeId) ?? [];
    arr.push({ rater: r, score: v.score, verified: true });
    byPlace.set(v.placeId, arr);
  }
  return [...byPlace.entries()]
    .filter(([, ratings]) => ratings.length >= 2)
    .map(([placeId, ratings]) => [placeId, rankScore(ratings, 7, 2)] as const)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([placeId]) => placeId);
}
