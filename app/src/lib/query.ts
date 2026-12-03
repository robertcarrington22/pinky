// A search that understands how you ask (Robert, Oct 19, 2026: "better search engine"). One box
// reads a whole thought, "ramen east village sam open late", into what it understood: the kind
// of place, the neighborhood, a friend, and when; what's left is a name or your own words. Each
// understood piece becomes a tag you can tap off. Pure, so it's tested; panels.tsx filters with it
// and the directory RPC (search_directory) gets the type and the spot.
//
// There's no price yet (no free source has it), so "cheap" isn't read as a filter; price words are
// set aside so they don't count as part of a name. One typo per word is forgiven in words of 4+
// letters ("open plate" is "open late", "raman" is ramen).
import type { Category } from './types.ts';

export type QueryType = { label: string; details: string[]; words: string[]; category?: Category };
export type QueryTag = { kind: 'type' | 'hood' | 'person' | 'when'; label: string; phrase: string };

export type Query<H, P> = {
  /** What's left: a name, or your own words. */
  text: string;
  type?: QueryType;
  hood?: H;
  person?: P;
  when?: 'now' | 'late';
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

const FILLER = new Set(
  'a an the in at on near around by for of to with and or some any good great best spot spots place places food liked loved likes loves took recommended rec recs from that this my me i want find where is are was'.split(
    ' ',
  ),
);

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

/** One typo apart: a letter added, dropped, changed, or two swapped. Only for words of 4+
 *  letters, so short words ("bar", "mo") never drift into each other. */
export function oneTypo(typed: string, word: string): boolean {
  if (typed === word) return true;
  if (typed.length < 4 || word.length < 4 || Math.abs(typed.length - word.length) > 1) return false;
  if (typed.length === word.length) {
    const diff = [...typed].map((ch, i) => (ch === word[i] ? -1 : i)).filter((i) => i >= 0);
    if (diff.length === 1) return true;
    return diff.length === 2 && diff[1] === diff[0] + 1 && typed[diff[0]] === word[diff[1]] && typed[diff[1]] === word[diff[0]];
  }
  const [long, short] = typed.length > word.length ? [typed, word] : [word, typed];
  for (let i = 0; i < long.length; i++) if (long.slice(0, i) + long.slice(i + 1) === short) return true;
  return false;
}

/** Like findPhrase, forgiving one typo in each word ("open plate" finds "open late"). */
function findLoose(q: string, phrase: string): [number, number] | null {
  const want = fold(phrase).split(' ').filter(Boolean);
  if (!want.length || !q) return null;
  const words: { w: string; start: number; end: number }[] = [];
  for (const m of q.matchAll(/[^ ]+/g)) words.push({ w: m[0].replace(/'s$/, ''), start: m.index!, end: m.index! + m[0].length });
  for (let i = 0; i + want.length <= words.length; i++) {
    if (want.every((w, j) => oneTypo(words[i + j].w, w))) return [words[i].start, words[i + want.length - 1].end];
  }
  return null;
}

/** The best of several phrases in the query: whole-word matches first, then one typo away;
 *  among those, the one covering the most words ("open late" over "open"). */
function findBest<T>(q: string, options: { phrase: string; item: T }[], loose: boolean): { item: T; span: [number, number] } | null {
  const pick = (find: (q: string, p: string) => [number, number] | null) => {
    let best: { item: T; span: [number, number]; words: number; len: number } | null = null;
    for (const o of options) {
      const span = find(q, o.phrase);
      const words = fold(o.phrase).split(' ').length;
      const longer = best && (words > best.words || (words === best.words && o.phrase.length > best.len));
      if (span && (!best || longer)) best = { item: o.item, span, words, len: o.phrase.length };
    }
    return best;
  };
  const exact = pick(findPhrase);
  const typo = loose ? pick(findLoose) : null;
  // A longer phrase one typo away beats a shorter exact one: "open plate" is "open late", not "open".
  return typo && (!exact || typo.words > exact.words) ? typo : exact;
}

// Price words: Pinky doesn't know prices yet (no free source has them), so "cheap" is understood
// and set aside, never matched against names, which would leave nothing.
const PRICE = /(^| )(cheap|cheaper|cheapest|affordable|inexpensive|budget|expensive|pricey|fancy|splurge|upscale|(under|below|less than) \d+( dollars| bucks)?)(?= |$)/g;

/**
 * Read a search. `hoods` and `people` are what to look for by name (neighborhoods; your friends);
 * they come back as given. Longest phrases win ("east village" before "village").
 */
export function parseQuery<H extends { name: string }, P extends { name: string }>(raw: string, opts: { hoods: H[]; people: P[] }): Query<H, P> {
  // Typos are forgiven only once something was understood exactly: "cheap ramen east village open
  // plate" is a thought, but "kings county imperial" is a name, not a typo of Wings.
  const strict = read(raw, opts, false);
  return strict.tags.length ? read(raw, opts, true) : strict;
}

function read<H extends { name: string }, P extends { name: string }>(raw: string, opts: { hoods: H[]; people: P[] }, loose: boolean): Query<H, P> {
  let q = fold(raw);
  const out: Query<H, P> = { text: '', tags: [] };
  const take = (span: [number, number]) => {
    const phrase = q.slice(span[0], span[1]).trim();
    q = `${q.slice(0, span[0])} ${q.slice(span[1])}`.replace(/\s+/g, ' ').trim();
    return phrase;
  };

  q = q.replace(PRICE, ' ').replace(/\s+/g, ' ').trim();

  const when = findBest(q, WHEN.flatMap((w) => w.says.map((phrase) => ({ phrase, item: w }))), loose);
  if (when) {
    out.when = when.item.when;
    out.tags.push({ kind: 'when', label: when.item.label, phrase: take(when.span) });
  }

  const hood = findBest(
    q,
    opts.hoods.filter((h) => fold(h.name).length >= 4).map((h) => ({ phrase: h.name, item: h })),
    loose,
  );
  if (hood) {
    out.hood = hood.item;
    out.tags.push({ kind: 'hood', label: hood.item.name, phrase: take(hood.span) });
  }

  const person = opts.people.map((p) => [p, findPhrase(q, p.name)] as const).find(([, sp]) => sp);
  if (person) {
    out.person = person[0];
    out.tags.push({ kind: 'person', label: person[0].name, phrase: take(person[1]!) });
  }

  // Kinds, then cuisines, exact before one typo away: "wings" is Wings, not a typo of "wine".
  const kinds = TYPES.flatMap((t) => t.says.map((phrase) => ({ phrase, item: { kind: t } })));
  const cuisines = CUISINES.map((c) => ({ phrase: c, item: { cuisine: c } }));
  const type =
    findBest(q, kinds, false) ?? findBest(q, cuisines, false) ?? findBest(q, kinds, loose) ?? findBest(q, cuisines, loose);
  if (type && 'kind' in type.item) {
    const t = type.item.kind;
    out.type = { label: t.label, details: t.details ?? [], words: t.words ?? t.says.filter((w) => !w.includes(' ')), category: t.category };
    out.tags.push({ kind: 'type', label: t.label, phrase: take(type.span) });
  } else if (type && 'cuisine' in type.item) {
    const c = type.item.cuisine;
    out.type = { label: c, details: [c], words: [c.toLowerCase()] };
    out.tags.push({ kind: 'type', label: c, phrase: take(type.span) });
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
  const span = findPhrase(q, tag.phrase);
  return span ? `${q.slice(0, span[0])} ${q.slice(span[1])}`.replace(/\s+/g, ' ').trim() : q;
}
