// A search that understands how you ask (Robert, Oct 19, 2026: "better search engine"). One box
// reads a whole thought, "ramen east village sam open late", into what it understood: the kind
// of place, the neighborhood, a friend, and when; what's left is a name or your own words. Each
// understood piece becomes a tag you can tap off. Pure, so it's tested; panels.tsx filters with it
// and the directory RPC (search_directory) gets the type and the spot.
//
// There's no price yet (no free source has it), so "cheap" isn't read as a filter.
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

/**
 * Read a search. `hoods` and `people` are what to look for by name (neighborhoods; your friends);
 * they come back as given. Longest phrases win ("east village" before "village").
 */
export function parseQuery<H extends { name: string }, P extends { name: string }>(raw: string, opts: { hoods: H[]; people: P[] }): Query<H, P> {
  let q = fold(raw);
  const out: Query<H, P> = { text: '', tags: [] };
  const take = (span: [number, number]) => {
    const phrase = q.slice(span[0], span[1]).trim();
    q = `${q.slice(0, span[0])} ${q.slice(span[1])}`.replace(/\s+/g, ' ').trim();
    return phrase;
  };

  for (const w of WHEN) {
    const hit = w.says.map((s) => [s, findPhrase(q, s)] as const).find(([, sp]) => sp);
    if (hit && hit[1]) {
      out.when = w.when;
      out.tags.push({ kind: 'when', label: w.label, phrase: take(hit[1]) });
      break;
    }
  }

  const hood = [...opts.hoods]
    .sort((a, b) => b.name.length - a.name.length)
    .map((h) => [h, findPhrase(q, h.name)] as const)
    .find(([h, sp]) => sp && fold(h.name).length >= 4);
  if (hood) {
    out.hood = hood[0];
    out.tags.push({ kind: 'hood', label: hood[0].name, phrase: take(hood[1]!) });
  }

  const person = opts.people.map((p) => [p, findPhrase(q, p.name)] as const).find(([, sp]) => sp);
  if (person) {
    out.person = person[0];
    out.tags.push({ kind: 'person', label: person[0].name, phrase: take(person[1]!) });
  }

  const says = TYPES.flatMap((t) => t.says.map((s) => ({ s, t }))).sort((a, b) => b.s.length - a.s.length);
  const typeHit = says.map(({ s, t }) => [t, findPhrase(q, s)] as const).find(([, sp]) => sp);
  if (typeHit) {
    const t = typeHit[0];
    out.type = { label: t.label, details: t.details ?? [], words: t.words ?? t.says.filter((w) => !w.includes(' ')), category: t.category };
    out.tags.push({ kind: 'type', label: t.label, phrase: take(typeHit[1]!) });
  } else {
    const cuisine = [...CUISINES].sort((a, b) => b.length - a.length).map((c) => [c, findPhrase(q, c)] as const).find(([, sp]) => sp);
    if (cuisine) {
      out.type = { label: cuisine[0], details: [cuisine[0]], words: [cuisine[0].toLowerCase()] };
      out.tags.push({ kind: 'type', label: cuisine[0], phrase: take(cuisine[1]!) });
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
  const span = findPhrase(q, tag.phrase);
  return span ? `${q.slice(0, span[0])} ${q.slice(span[1])}`.replace(/\s+/g, ' ').trim() : q;
}
