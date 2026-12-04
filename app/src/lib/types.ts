// Domain types shared by the app, the mock backend and the pure math modules.
// Keep this file free of React Native imports so `node --test` can load it.
import type { Kind } from './kinds.ts';

export type Category =
  | 'food'
  | 'coffee'
  | 'bar'
  | 'music'
  | 'museum'
  | 'park'
  | 'view'
  | 'shop'
  | 'other';

export type LatLng = { latitude: number; longitude: number };

export type Neighborhood = {
  id: string;
  name: string;
  borough: 'Manhattan' | 'Brooklyn' | 'Queens' | 'Bronx' | 'Staten Island';
  center: LatLng;
  /** The bigger neighborhood it's part of (East Village for Alphabet City); its own name if none. */
  area: string;
};

export type Place = {
  id: string;
  name: string;
  category: Category;
  /** Finer than category, for the icon (a butcher, a ramen bar). See lib/kinds.ts. */
  kind?: Kind;
  coord: LatLng;
  neighborhoodId: string;
  address?: string;
};

export type Person = {
  id: string;
  handle: string;
  name: string;
  /** Index into tokens.personColors. */
  color: number;
  /** Profile picture: a signed link (live) or a local file. None: their initial on their color. */
  photo?: string;
};

/** One row per person per place: "I've been" (with a score) or "I want to go". */
export type Visit = {
  userId: string;
  placeId: string;
  status: 'been' | 'want';
  /** 0–10; null when status is 'want'. */
  score: number | null;
  visitCount: number;
  /** ISO date (day precision). Private to the owner. */
  firstVisitedOn: string | null;
  updatedAt: string;
  /** ISO date it went on your list (want to go). */
  listedOn?: string | null;
  /** ISO date you checked it off your list (want -> been). */
  checkedOffOn?: string | null;
  /**
   * Just me: friends never see this place on your map, in their feed or in compare places, and
   * it never counts toward taste match or the city's rankings (visits.only_me, enforced by the
   * server's row rules). Your notes on it stay private too.
   */
  onlyMe?: boolean;
  /** Yours only, for everyone's benefit (lib/insights): what it costs, 1 ($) to 4 ($$$$). */
  priceLevel?: number | null;
  /** Yours only: what it's good for (GOOD_FOR in lib/insights). */
  goodFor?: string[];
};

/** A dated line in someone's journal for a place. Private unless shared. */
export type Thought = {
  id: string;
  userId: string;
  placeId: string;
  visitedOn: string;
  /** May be empty when the visit is just a photo. */
  body: string;
  shared: boolean;
  /** A photo from the visit (your meal, the room): a local file URI. Private with the thought. */
  photo?: string;
  /** The photo is shared with everyone on Pinky, without your name (lib/insights). */
  photoPublic?: boolean;
};

/**
 * A place one friend sent another, with a note (lib/sends). It shows on their Home until they
 * answer; when they score it, the sender sees the score (only if they can see that friend's map).
 */
export type Send = {
  id: string;
  /** You sent it (else it was sent to you). */
  fromMe: boolean;
  /** The friend at the other end. */
  other: Person;
  placeId: string;
  message: string | null;
  status: 'open' | 'accepted' | 'completed' | 'declined';
  /** Their score once they went: only on sends from you. */
  score: number | null;
  /** The week it was sent (ISO date of its Monday); never finer. */
  week: string;
};

/**
 * One of your own lists ("Coffee to work from"): a title and places in order, shareable as a
 * link (lib/lists). Only you see it in the app; the link's page never shows Just me places.
 */
export type PlaceList = {
  id: string;
  title: string;
  /** 12 hex characters, the link's key: pinky.expo.app/l/?s=SLUG. */
  slug: string;
  placeIds: string[];
  createdAt: string;
};

/**
 * A plan with friends (lib/plan): a few places to vote on, shared as a link anyone can vote
 * on with a first name (pinky.expo.app/p/?s=SLUG). Votes are read from the server when you
 * open the plan; the demo keeps a few of its own.
 */
export type Plan = {
  id: string;
  title: string;
  slug: string;
  friendIds: string[];
  placeIds: string[];
  /** The place you went with, once you pick. */
  chosenId: string | null;
  createdAt: string;
  /** Demo only: votes so far. */
  votes?: { placeId: string; name: string }[];
};

export type Lens =
  | { kind: 'me' }
  | { kind: 'friends' }
  | { kind: 'nyc' }
  /** Friends' picks: places friends gave 8+ that you haven't been to (lib/picks). */
  | { kind: 'picks' }
  | { kind: 'person'; id: string };

/** How a place should be drawn under the current lens. */
export type MarkerRole = 'mine' | 'want' | 'theirs' | 'both' | 'context' | 'rank';
