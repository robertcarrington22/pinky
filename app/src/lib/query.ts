// A search that understands how you ask (Robert, Oct 19, 2026: "better search engine"). One box
// reads a whole thought, "ramen east village sam open late", into what it understood: the kind
// of place, the neighborhood, a friend, and when; what's left is a name or your own words. Each
// understood piece becomes a tag you can tap off. Pure, so it's tested; panels.tsx filters with it
// and the directory RPC (search_directory) gets the type and the spot.
//
// There's no price yet (no free source has it), so "cheap" isn't read as a filter; price words are
// set aside so they don't count as part of a name ("cheap ramen east village open plate").
//
// Smarter (Oct 21, 2026): it forgives spelling ("ramne in willamsburg"), but never "corrects" a
// word that's in the name of a place you know; it reads facts ("outdoor", "takeout", "vegan",
// from OpenStreetMap), whose places ("friends loved", "new to me", "on my list"), "near me",
// and boroughs ("tacos brooklyn").
import type { Category } from './types.ts';

export type QueryType = { label: string; details: string[]; words: string[]; category?: Category };
export type QueryTag = {
  kind: 'type' | 'hood' | 'person' | 'when' | 'feature' | 'scope' | 'near' | 'borough';
  label: string;
  /** The words as understood (spelling fixed). */
  phrase: string;
  /** The words as you typed them, when they were fixed ("ramne"). */
  said?: string;
};
/** Facts OpenStreetMap knows for some places (data/details). */
export type QueryFeature = 'outdoor' | 'takeaway' | 'vegetarian';
/** Whose places: friends' 8+ only, places you haven't been, or your list. */
export type QueryScope = 'friends' | 'new' | 'list';

export type Query<H, P> = {
  /** What's left: a name, or your own words. */
  text: string;
  type?: QueryType;
  hood?: H;
  person?: P;
  when?: 'now' | 'late';
  features: QueryFeature[];
  scope?: QueryScope;
  /** "near me", "nearby": close to where you are, nearest first. */
  nearMe?: boolean;
  borough?: string;
  tags: QueryTag[];
};

// Words people use for a kind of place -> the directory's types (scripts/fsq/extract_details.py),
// words that also count when they're in the name ("Ivan Ramen"), and a category for the broad ones.
const TYPES: { says: string[]; label: string; details?: string[]; words?: string[]; category?: Category }[] = [
  { says: ['ramen'], label: 'Ramen', details: ['Ramen', 'Noodles'], words: ['ramen'] },
  { says: ['noodles', 'noodle'], label: 'Noodles', details: ['Noodles', 'Ramen'], words: ['noodle'] },
  { says: ['sushi', 'omakase'], label: 'Sushi', details: ['Sushi'], words: ['sushi', 'omakase'] },
  { says: ['pizza', 'slice', 'slices'], label: 'Pizza', details: ['Pizza'], words: ['pizza'] },
  { says: ['bagel', 'bagels'], label: 'Bagels', details: ['Bagels'], words: ['bagel'] },
  { says: ['taco', 'tacos'], label: 'Tacos', details: ['Tacos', 'Mexican'], words: ['taco'] },
  { says: ['burger', 'burgers'], label: 'Burgers', details: ['Burgers'], words: ['burger'] },
  { says: ['dumpling', 'dumplings', 'soup dumplings', 'xiao long bao'], label: 'Dumplings', details: ['Dumplings', 'Dim sum', 'Shanghai'], words: ['dumpling'] },
  { says: ['dim sum'], label: 'Dim sum', details: ['Dim sum', 'Cantonese'], words: ['dim sum'] },
  { says: ['korean bbq', 'kbbq'], label: 'Korean BBQ', details: ['Korean bbq', 'Korean'] },
  { says: ['bbq', 'barbecue'], label: 'BBQ', details: ['BBQ', 'Korean bbq'] },
  { says: ['hot pot', 'hotpot'], label: 'Hot pot', details: ['Hotpot'] },
  { says: ['coffee', 'cafe', 'café', 'espresso', 'latte'], label: 'Coffee', details: ['Coffee'], category: 'coffee' },
  { says: ['tea'], label: 'Tea', details: ['Tea', 'Bubble tea'] },
  { says: ['boba', 'bubble tea'], label: 'Bubble tea', details: ['Bubble tea'] },
  { says: ['bakery', 'bakeries', 'pastry', 'pastries', 'croissant', 'croissants'], label: 'Bakery', details: ['Bakery', 'Pastry'] },
  { says: ['dessert', 'desserts', 'sweets'], label: 'Dessert', details: ['Desserts', 'Ice cream', 'Gelato', 'Bakery', 'Cupcake', 'Donuts', 'Pastry'] },
  { says: ['ice cream', 'gelato'], label: 'Ice cream', details: ['Ice cream', 'Gelato', 'Frozen yogurt'] },
  { says: ['brunch', 'breakfast'], label: 'Breakfast', details: ['Breakfast', 'Diner', 'Bagels', 'Bakery'] },
  { says: ['deli', 'bodega', 'sandwich', 'sandwiches'], label: 'Sandwiches', details: ['Deli', 'Sandwiches'] },
  { says: ['seafood', 'oysters', 'oyster'], label: 'Seafood', details: ['Seafood'], words: ['oyster'] },
  { says: ['steak', 'steakhouse'], label: 'Steakhouse', details: ['Steakhouse'] },
  { says: ['vegetarian', 'vegan'], label: 'Vegetarian', details: ['Vegetarian'] },
  { says: ['halal'], label: 'Halal', details: ['Halal'] },
  { says: ['natural wine', 'wine', 'wine bar'], label: 'Wine', details: ['Wine bar', 'Winery'], words: ['wine', 'vino'] },
  { says: ['cocktail', 'cocktails', 'cocktail bar'], label: 'Cocktails', details: ['Cocktail bar', 'Speakeasy', 'Lounge'] },
  { says: ['speakeasy'], label: 'Speakeasy', details: ['Speakeasy'] },
  { says: ['dive', 'dive bar'], label: 'Dive bar', details: ['Dive bar'] },
  { says: ['beer', 'beers', 'brewery'], label: 'Beer', details: ['Beer bar', 'Beer garden', 'Brewery', 'Pub', 'Gastropub'] },
  { says: ['rooftop', 'roof'], label: 'Rooftop', details: ['Rooftop bar', 'Roof deck'], words: ['rooftop', 'roof'] },
  { says: ['bar', 'bars', 'drinks', 'drink'], label: 'Bars', category: 'bar' },
  { says: ['jazz'], label: 'Jazz', details: ['Jazz club'], words: ['jazz'] },
  { says: ['comedy', 'stand up', 'standup'], label: 'Comedy', details: ['Comedy club'], words: ['comedy'] },
  { says: ['live music', 'concert', 'concerts', 'gig'], label: 'Live music', details: ['Live music', 'Concert hall', 'Rock club', 'Jazz club'] },
  { says: ['club', 'clubs', 'dancing'], label: 'Clubs', details: ['Club'] },
  { says: ['movies', 'movie', 'cinema', 'film'], label: 'Movies', details: ['Movies', 'Indie movies'] },
  { says: ['museum', 'museums'], label: 'Museums', category: 'museum' },
  { says: ['gallery', 'galleries', 'art'], label: 'Art', details: ['Gallery', 'Art museum', 'Public art', 'Street art'] },
  { says: ['park', 'parks', 'picnic'], label: 'Parks', category: 'park' },
  { says: ['view', 'views', 'lookout', 'skyline'], label: 'Views', category: 'view' },
  { says: ['bookstore', 'bookstores', 'books'], label: 'Books', details: ['Bookstore', 'Used bookstore'] },
  { says: ['vintage', 'thrift'], label: 'Vintage', details: ['Vintage and thrift', 'Antique'] },
  { says: ['records', 'vinyl'], label: 'Records', details: ['Records'] },
];

// Cuisines by their own name ("italian", "thai"...): the directory's type is the capitalized word.
const CUISINES = [
  'Italian', 'Chinese', 'Mexican', 'Japanese', 'Korean', 'Thai', 'Indian', 'French', 'Greek', 'Spanish', 'Vietnamese',
  'Caribbean', 'Peruvian', 'Mediterranean', 'Middle Eastern', 'Turkish', 'Lebanese', 'Ethiopian', 'African', 'Cuban',
  'Colombian', 'Brazilian', 'Filipino', 'Taiwanese', 'Szechuan', 'Cantonese', 'Malay', 'Israeli', 'Afghan', 'Pakistani',
  'Bangladeshi', 'Moroccan', 'Russian', 'Tibetan', 'Himalayan', 'Persian', 'Portuguese', 'Argentinian', 'German',
  'American', 'New American', 'Southern food', 'Cajun and Creole', 'Latin American', 'Puerto Rican', 'Salvadoran',
  'Venezuelan', 'Kosher', 'Tapas', 'Falafel', 'Fried chicken', 'Wings', 'Diner', 'Soup', 'Salads', 'Poke',
];

const WHEN: { says: string[]; when: 'now' | 'late'; label: string }[] = [
  { says: ['open late', 'late night', 'late-night', 'after midnight', 'late'], when: 'late', label: 'Open late' },
  { says: ['open now', 'right now', 'open'], when: 'now', label: 'Open now' },
];

const FEATURES: { says: string[]; feature: QueryFeature; label: string }[] = [
  { says: ['outdoor seating', 'outdoor', 'outdoors', 'outside', 'patio', 'garden', 'backyard', 'sidewalk'], feature: 'outdoor', label: 'Outdoor seating' },
  { says: ['takeout', 'take out', 'takeaway', 'to go', 'pickup'], feature: 'takeaway', label: 'Takeout' },
  { says: ['vegetarian friendly', 'veggie', 'plant based'], feature: 'vegetarian', label: 'Vegetarian options' },
];

const SCOPES: { says: string[]; scope: QueryScope; label: string }[] = [
  { says: ['friends loved', 'my friends loved', 'friends love', 'friends like', 'friends liked', 'loved by friends', 'friend picks', 'friends picks'], scope: 'friends', label: 'Friends loved' },
  { says: ["haven't been", 'havent been', 'never been', 'not been', 'new to me', "haven't tried", 'havent tried', 'somewhere new', 'new places', 'new spots'], scope: 'new', label: 'New to you' },
  { says: ['on my list', 'my list', 'to try', 'want to go', 'saved'], scope: 'list', label: 'Your list' },
];

const NEAR = ['near me', 'nearby', 'around here', 'close by', 'close to me', 'walking distance', 'around me'];

const FILLER = new Set(
  'a an the in at on near around by for of to with and or some any good great best spot spots place places food liked loved likes loves took recommended rec recs from that this my me i want find where is are was'.split(
    ' ',
  ),
);

// Everyday words that are one letter from something Pinky reads but mean what they say: "a date"
// isn't "late", "cozy" isn't "cozi", "night" isn't "nigh". Never spell-corrected.
const PLAIN = new Set(
  'date dates dating night nights cozy cute nice quiet loud chill vibe vibes romantic dinner lunch drink drinks group groups solo work working birthday special view views first friend sunday saturday friday weekend'.split(
    ' ',
  ),
);

// Price words: Pinky doesn't know prices yet, so "cheap" is understood and set aside, never matched
// against names, which would leave nothing.
const PRICE = /(^| )(cheap|cheaper|cheapest|affordable|inexpensive|budget|expensive|pricey|fancy|splurge|upscale|(under|below|less than) \d+( dollars| bucks)?)(?= |$)/g;

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Find a phrase as whole words in the folded query; returns its span. */
function findPhrase(q: string, phrase: string): [number, number] | null {
  const p = fold(phrase);
  if (!p) return null;
  const re = new RegExp(`(^| )${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}('s)?(?= |$)`);
  const m = re.exec(q);
  return m ? [m.index + m[1].length, m.index + m[0].length] : null;
}

/** Edit distance with swapped neighbors counting as one ("ramne" -> "ramen" is 1). */
export function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/**
 * Fix a misspelled word to the closest one Pinky reads (types, cuisines, neighborhoods, friends,
 * facts): one letter off for 4 to 6 letters, two for longer words. Words in the names of places
 * you know (`known`) are never touched, nor are short words or ones it already knows.
 */
function correct(q: string, vocab: Set<string>, known: Set<string>): { q: string; fixed: Map<string, string> } {
  const fixed = new Map<string, string>();
  const words = q.split(' ').map((w) => {
    const bare = w.replace(/'s$/, '');
    if (bare.length < 4 || vocab.has(bare) || known.has(bare) || FILLER.has(bare) || PLAIN.has(bare) || /\d/.test(bare)) return w;
    const allowed = bare.length >= 7 ? 2 : 1;
    let best: string | null = null;
    let bestD = allowed + 1;
    for (const v of vocab) {
      if (Math.abs(v.length - bare.length) > allowed) continue;
      const dist = editDistance(bare, v);
      if (dist < bestD) {
        best = v;
        bestD = dist;
      }
    }
    if (!best) return w;
    fixed.set(best, bare);
    return w.endsWith("'s") ? `${best}'s` : best;
  });
  return { q: words.join(' '), fixed };
}

/**
 * Read a search. `hoods` and `people` are what to look for by name (neighborhoods; your friends);
 * they come back as given. Longest phrases win ("east village" before "village"). `boroughs`:
 * the city's boroughs by name; `known`: names of places you know, whose words are never
 * spell-corrected (so "Raman's" stays a name).
 */
export function parseQuery<H extends { name: string }, P extends { name: string }>(
  raw: string,
  opts: { hoods: H[]; people: P[]; boroughs?: string[]; known?: string[] },
): Query<H, P> {
  const vocab = new Set<string>();
  const addWords = (phrase: string) => fold(phrase).split(' ').forEach((w) => w.length >= 4 && vocab.add(w.replace(/'s$/, '')));
  for (const t of TYPES) t.says.forEach(addWords);
  CUISINES.forEach(addWords);
  for (const f of FEATURES) f.says.forEach(addWords);
  // Words it reads for when, whose and where are known too, so they're never "fixed" ("late" isn't "latte").
  for (const w of WHEN) w.says.forEach(addWords);
  for (const sc of SCOPES) sc.says.forEach(addWords);
  NEAR.forEach(addWords);
  opts.hoods.forEach((h) => addWords(h.name));
  opts.people.forEach((x) => addWords(x.name));
  (opts.boroughs ?? []).forEach(addWords);
  const known = new Set((opts.known ?? []).flatMap((n) => fold(n).split(' ')).map((w) => w.replace(/'s$/, '')));
  const corrected = correct(fold(raw).replace(PRICE, ' ').replace(/\s+/g, ' ').trim(), vocab, known);
  let q = corrected.q;
  const out: Query<H, P> = { text: '', features: [], tags: [] };
  const take = (span: [number, number]) => {
    const phrase = q.slice(span[0], span[1]).trim();
    q = `${q.slice(0, span[0])} ${q.slice(span[1])}`.replace(/\s+/g, ' ').trim();
    return phrase;
  };
  /** What you typed for a phrase, when any of its words were fixed. */
  const said = (phrase: string) => {
    const back = phrase.split(' ').map((w) => corrected.fixed.get(w.replace(/'s$/, '')) ?? w).join(' ');
    return back !== phrase ? back : undefined;
  };
  const tag = (t: Omit<QueryTag, 'said'>) => {
    const s2 = said(t.phrase);
    out.tags.push(s2 ? { ...t, said: s2 } : t);
  };

  for (const sc of SCOPES) {
    const hit = sc.says.map((s) => findPhrase(q, s)).find(Boolean);
    if (hit) {
      out.scope = sc.scope;
      tag({ kind: 'scope', label: sc.label, phrase: take(hit) });
      break;
    }
  }
  const near = NEAR.map((s) => findPhrase(q, s)).find(Boolean);
  if (near) {
    out.nearMe = true;
    tag({ kind: 'near', label: 'Near you', phrase: take(near) });
  }
  for (const f of FEATURES) {
    const hit = f.says.map((s) => findPhrase(q, s)).find(Boolean);
    if (hit) {
      out.features.push(f.feature);
      tag({ kind: 'feature', label: f.label, phrase: take(hit) });
    }
  }

  for (const w of WHEN) {
    const hit = w.says.map((s) => [s, findPhrase(q, s)] as const).find(([, sp]) => sp);
    if (hit && hit[1]) {
      out.when = w.when;
      tag({ kind: 'when', label: w.label, phrase: take(hit[1]) });
      break;
    }
  }

  const hood = [...opts.hoods]
    .sort((a, b) => b.name.length - a.name.length)
    .map((h) => [h, findPhrase(q, h.name)] as const)
    .find(([h, sp]) => sp && fold(h.name).length >= 4);
  if (hood) {
    out.hood = hood[0];
    tag({ kind: 'hood', label: hood[0].name, phrase: take(hood[1]!) });
  } else {
    const borough = (opts.boroughs ?? []).map((b) => [b, findPhrase(q, b)] as const).find(([, sp]) => sp);
    if (borough) {
      out.borough = borough[0];
      tag({ kind: 'borough', label: borough[0], phrase: take(borough[1]!) });
    }
  }

  const person = opts.people.map((p) => [p, findPhrase(q, p.name)] as const).find(([, sp]) => sp);
  if (person) {
    out.person = person[0];
    tag({ kind: 'person', label: person[0].name, phrase: take(person[1]!) });
  }

  const says = TYPES.flatMap((t) => t.says.map((s) => ({ s, t }))).sort((a, b) => b.s.length - a.s.length);
  const typeHit = says.map(({ s, t }) => [t, findPhrase(q, s)] as const).find(([, sp]) => sp);
  if (typeHit) {
    const t = typeHit[0];
    out.type = { label: t.label, details: t.details ?? [], words: t.words ?? t.says.filter((w) => !w.includes(' ')), category: t.category };
    tag({ kind: 'type', label: t.label, phrase: take(typeHit[1]!) });
  } else {
    const cuisine = [...CUISINES].sort((a, b) => b.length - a.length).map((c) => [c, findPhrase(q, c)] as const).find(([, sp]) => sp);
    if (cuisine) {
      out.type = { label: cuisine[0], details: [cuisine[0]], words: [cuisine[0].toLowerCase()] };
      tag({ kind: 'type', label: cuisine[0], phrase: take(cuisine[1]!) });
    }
  }

  out.text = q
    .split(' ')
    .filter((w) => w && !FILLER.has(w))
    .join(' ');
  return out;
}

/** True when the query asked for more than a name (so results are filtered, not just matched). */
export function isStructured(q: Query<unknown, unknown>): boolean {
  return q.tags.length > 0;
}

/** Does a place's type (and name) fit the asked-for kind? */
export function fitsType(type: QueryType, place: { name: string; category: Category }, detail?: string): boolean {
  if (type.category && place.category === type.category) return true;
  if (detail && type.details.includes(detail)) return true;
  const name = fold(place.name);
  return type.words.some((w) => findPhrase(name, w) !== null);
}

/** The query with one understood piece taken back out (tapping a tag off). */
export function withoutTag(raw: string, tag: QueryTag): string {
  const q = fold(raw);
  const span = (tag.said && findPhrase(q, tag.said)) || findPhrase(q, tag.phrase);
  return span ? `${q.slice(0, span[0])} ${q.slice(span[1])}`.replace(/\s+/g, ' ').trim() : q;
}
