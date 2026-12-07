// The street part of an address, the way Apple Maps shows it under a name: "36 W 47th St",
// never "36 West 47th Street Suite 607 New York, NY 10036, United States". The directory's
// addresses come from Foursquare, OSM and venue sites in every shape (Robert, Dec 6 2026).

const CITY = /\s+(?:new york(?: city)?|nyc|manhattan|brooklyn|queens|the bronx|bronx|staten island|long island city|flushing|astoria|jamaica|jersey city|hoboken)$/i;
// "Suite 607 ...", "#162", "12th Floor": the keyword must stand alone, so Flatbush keeps its "Fl".
// The unit itself must be a number or one letter, so "1 Box St" stays.
const UNIT = /\s+(?:(?:(?:ste|suite|unit|apt|fl|floor|box|rm|room)\b\.?\s*#?\s*|#\s*)(?:\d[\w-]*|[a-z]\b)|\d+(?:st|nd|rd|th)\s+fl(?:oor)?\b).*$/i;
const NUMBERED = /^\d[\d-]*[a-z]?\s+\S/i;

const WORDS: [RegExp, string][] = [
  [/\bstreet\b\.?/gi, 'St'],
  [/\bavenue\b\.?/gi, 'Ave'],
  [/\bboulevard\b\.?/gi, 'Blvd'],
  [/\bplace\b\.?(?=$|\s*[,&])/gi, 'Pl'],
  [/\broad\b\.?/gi, 'Rd'],
  [/\bdrive\b\.?/gi, 'Dr'],
  [/\bparkway\b\.?/gi, 'Pkwy'],
  [/\bhighway\b\.?/gi, 'Hwy'],
  [/\bexpressway\b\.?/gi, 'Expy'],
  [/\bterrace\b\.?(?=$|\s*[,&])/gi, 'Ter'],
  // "West 47th", "E. 51st": the side of a numbered street.
  [/\b(west|east|north|south)\s+(?=\d)/gi, ''],
  [/\b([NESW])\.\s*(?=\d)/g, '$1 '],
];
const SIDE: Record<string, string> = { west: 'W ', east: 'E ', north: 'N ', south: 'S ' };

function tidy(s: string): string {
  let out = s;
  for (const [re, to] of WORDS) {
    out = to === '' ? out.replace(re, (_m, side: string) => SIDE[side.toLowerCase()]) : out.replace(re, to);
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** "65th Pl, New York, 11378" -> "65th Pl". Undefined when nothing street-like is left. */
export function streetAddress(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  let s = raw
    .replace(/\([^)]*\)/g, ' ') // "(in the parking lot)"
    .replace(/\s+/g, ' ')
    .replace(/,?\s*(?:united states(?: of america)?|usa|us)\s*$/i, '')
    .replace(/,?\s*(?:ny|nj|new york|new jersey)?\s*\d{5}(?:-\d{4})?\b.*$/i, '') // state and ZIP, and anything after
    .trim();
  // "Union Ave &, N 12th St": a corner split by a stray comma.
  s = s.replace(/&\s*,\s*/g, '& ');
  const parts = s.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return undefined;
  // "Avenue, 139 Flatbush Ave": prefer the part with the house number.
  let street = NUMBERED.test(parts[0]) ? parts[0] : (parts.find((p) => NUMBERED.test(p)) ?? parts[0]);
  street = street.replace(UNIT, '').trim();
  // "514 Central Ave Jersey City" (no comma before the city).
  const noCity = street.replace(CITY, '').trim();
  if (noCity.split(' ').length >= 2) street = noCity;
  street = tidy(street).replace(/[\s,&]+$/, '');
  return street || undefined;
}
