// Seed-shaped fixtures for mock mode. Real NYC places, approximate coordinates.
// Jess moved to a Bushwick sublet in June 2026; it is now October.
// Keep supabase/seed.sql telling the same story so both modes look alike.

import { neighborhoodAt } from '@/lib/neighborhoods';
import type { Category, Person, Place, PlaceList, Plan, Send, Thought, Visit } from '@/lib/types';

type PlaceRow = [id: string, name: string, category: Category, lat: number, lng: number, address?: string];

const PLACE_ROWS: PlaceRow[] = [
  // Williamsburg
  ['devocion', 'Devoción', 'coffee', 40.7163, -73.9645, '69 Grand St'],
  ['lilia', 'Lilia', 'food', 40.7175, -73.9524, '567 Union Ave'],
  ['maison', 'Maison Premiere', 'bar', 40.7143, -73.9616, '298 Bedford Ave'],
  ['domino', 'Domino Park', 'park', 40.7146, -73.968],
  ['westlight', 'Westlight', 'view', 40.7219, -73.9583, '111 N 12th St'],
  ['industrie', "L'Industrie Pizzeria", 'food', 40.7116, -73.9573, '254 S 2nd St'],
  ['mhow', 'Music Hall of Williamsburg', 'music', 40.7192, -73.9616, '66 N 6th St'],
  ['sundaybk', 'Sunday in Brooklyn', 'food', 40.7207, -73.9569, '348 Wythe Ave'],
  ['luger', 'Peter Luger', 'food', 40.7099, -73.9625, '178 Broadway'],
  // Greenpoint
  ['pauliegees', "Paulie Gee's", 'food', 40.7297, -73.9585, '60 Greenpoint Ave'],
  ['transmitter', 'Transmitter Park', 'view', 40.7322, -73.96],
  ['achilles', 'Achilles Heel', 'bar', 40.734, -73.958, '180 West St'],
  ['grumpygp', 'Café Grumpy', 'coffee', 40.7299, -73.9542, '193 Meserole Ave'],
  ['ruleofthirds', 'Rule of Thirds', 'food', 40.7266, -73.9551, '171 Banker St'],
  ['ovenly', 'Ovenly', 'food', 40.7302, -73.9581, '31 Greenpoint Ave'],
  // Bushwick / East Williamsburg
  ['robertas', "Roberta's", 'food', 40.705, -73.9336, '261 Moore St'],
  ['houseofyes', 'House of Yes', 'music', 40.7069, -73.9235, '2 Wyckoff Ave'],
  ['elsewhere', 'Elsewhere', 'music', 40.7095, -73.923, '599 Johnson Ave'],
  ['sey', 'Sey Coffee', 'coffee', 40.7057, -73.9316, '18 Grattan St'],
  ['mariahernandez', 'Maria Hernandez Park', 'park', 40.7032, -73.9226],
  ['bossanova', 'Bossa Nova Civic Club', 'music', 40.6977, -73.9271, '1271 Myrtle Ave'],
  ['moodring', 'Mood Ring', 'bar', 40.6995, -73.9285, '1260 Myrtle Ave'],
  // Lower East Side / Chinatown
  ['katz', "Katz's Delicatessen", 'food', 40.7223, -73.9874, '205 E Houston St'],
  ['russ', 'Russ & Daughters', 'food', 40.7225, -73.9883, '179 E Houston St'],
  ['attaboy', 'Attaboy', 'bar', 40.7192, -73.9915, '134 Eldridge St'],
  ['mrpurple', 'Mr. Purple', 'view', 40.7212, -73.9877, '180 Orchard St'],
  ['dhamaka', 'Dhamaka', 'food', 40.7184, -73.9883, '119 Delancey St'],
  ['bowery', 'Bowery Ballroom', 'music', 40.7204, -73.9937, '6 Delancey St'],
  ['nomwah', 'Nom Wah Tea Parlor', 'food', 40.7142, -73.9981, '13 Doyers St'],
  // East Village
  ['veselka', 'Veselka', 'food', 40.729, -73.9873, '144 2nd Ave'],
  ['deathco', 'Death & Co', 'bar', 40.7259, -73.9842, '433 E 6th St'],
  ['tompkins', 'Tompkins Square Park', 'park', 40.7265, -73.9815],
  ['superiority', 'Superiority Burger', 'food', 40.7262, -73.9838, '119 Avenue A'],
  ['abraco', 'Abraço', 'coffee', 40.7268, -73.9867, '81 E 7th St'],
  ['pdt', "Please Don't Tell", 'bar', 40.727, -73.9838, '113 St Marks Pl'],
  // West Village / Greenwich Village / SoHo / Nolita
  ['viacarota', 'Via Carota', 'food', 40.7334, -74.0035, '51 Grove St'],
  ['joes', "Joe's Pizza", 'food', 40.7305, -74.0021, '7 Carmine St'],
  ['employees', 'Employees Only', 'bar', 40.7334, -74.0062, '510 Hudson St'],
  ['dante', 'Dante', 'bar', 40.7307, -74.0023, '79 Macdougal St'],
  ['smalls', 'Smalls Jazz Club', 'music', 40.7346, -74.0027, '183 W 10th St'],
  ['wsp', 'Washington Square Park', 'park', 40.7308, -73.9973],
  ['princest', 'Prince Street Pizza', 'food', 40.7231, -73.9945, '27 Prince St'],
  ['thaidiner', 'Thai Diner', 'food', 40.7215, -73.9958, '186 Mott St'],
  ['mcnally', 'McNally Jackson', 'shop', 40.7245, -73.999, '134 Prince St'],
  ['fanelli', 'Fanelli Cafe', 'bar', 40.7248, -73.9984, '94 Prince St'],
  // Chelsea / Midtown / Uptown
  ['highline', 'The High Line', 'park', 40.748, -74.0048],
  ['chelseamkt', 'Chelsea Market', 'shop', 40.7424, -74.0061, '75 9th Ave'],
  ['whitney', 'Whitney Museum', 'museum', 40.7396, -74.0089, '99 Gansevoort St'],
  ['moma', 'MoMA', 'museum', 40.7614, -73.9776, '11 W 53rd St'],
  ['topofrock', 'Top of the Rock', 'view', 40.7593, -73.9794],
  ['bryant', 'Bryant Park', 'park', 40.7536, -73.9832],
  ['oysterbar', 'Grand Central Oyster Bar', 'food', 40.7524, -73.9772],
  ['met', 'The Met', 'museum', 40.7794, -73.9632, '1000 5th Ave'],
  ['sheepmeadow', 'Sheep Meadow', 'park', 40.7716, -73.975],
  ['levain', 'Levain Bakery', 'food', 40.7799, -73.9805, '167 W 74th St'],
  ['bemelmans', 'Bemelmans Bar', 'bar', 40.7741, -73.9634, '35 E 76th St'],
  ['tatiana', 'Tatiana', 'food', 40.7731, -73.9832, '10 Lincoln Center Plaza'],
  ['sylvias', "Sylvia's", 'food', 40.8087, -73.9447, '328 Malcolm X Blvd'],
  // Rest of Brooklyn
  ['lucali', 'Lucali', 'food', 40.6818, -74.0001, '575 Henry St'],
  ['pier1', 'Brooklyn Bridge Park', 'view', 40.702, -73.9967],
  ['julianas', "Juliana's", 'food', 40.7026, -73.9934, '19 Old Fulton St'],
  ['longmeadow', 'Long Meadow', 'park', 40.667, -73.971],
  ['bkmuseum', 'Brooklyn Museum', 'museum', 40.6712, -73.9636, '200 Eastern Pkwy'],
  ['olmsted', 'Olmsted', 'food', 40.6773, -73.9686, '659 Vanderbilt Ave'],
  ['sunsetpark', 'Sunset Park hill', 'view', 40.648, -74.004],
  ['difara', 'Di Fara Pizza', 'food', 40.625, -73.9615, '1424 Avenue J'],
  // Queens / Bronx / Staten Island
  ['kyclades', 'Taverna Kyclades', 'food', 40.7742, -73.9083, '33-07 Ditmars Blvd'],
  ['gantry', 'Gantry Plaza', 'view', 40.7454, -73.9584],
  ['ps1', 'MoMA PS1', 'museum', 40.7454, -73.9472, '22-25 Jackson Ave'],
  ['nanxiang', 'Nan Xiang Xiao Long Bao', 'food', 40.7588, -73.8301, '39-16 Prince St'],
  ['mikesdeli', "Mike's Deli", 'food', 40.855, -73.8879, '2344 Arthur Ave'],
  ['nybg', 'NY Botanical Garden', 'park', 40.8623, -73.877],
  ['enoteca', 'Enoteca Maria', 'food', 40.6436, -74.0773, '27 Hyatt St'],
];

export const PLACES: Place[] = PLACE_ROWS.map(([id, name, category, latitude, longitude, address]) => {
  const coord = { latitude, longitude };
  return { id, name, category, coord, address, neighborhoodId: neighborhoodAt(coord)?.id ?? 'unknown' };
});

export const ME = 'me';

export const PEOPLE: Person[] = [
  { id: ME, handle: 'jess', name: 'Jess', color: 3 },
  { id: 'mo', handle: 'mo.k', name: 'Mo', color: 0 },
  { id: 'priya', handle: 'priyaeats', name: 'Priya', color: 2 },
  { id: 'dani', handle: 'dani', name: 'Dani', color: 1 },
  { id: 'sam', handle: 'samq', name: 'Sam', color: 5 },
];

// [placeId, score (null = want to go), visits, first visited]
type VisitRow = [string, number | null, number?, string?];

const VISITS: Record<string, VisitRow[]> = {
  me: [
    ['sey', 9, 11, '2026-06-08'], ['robertas', 8, 2, '2026-06-09'], ['mariahernandez', 8, 6, '2026-06-10'],
    ['houseofyes', 9, 3, '2026-06-14'], ['elsewhere', 8, 2, '2026-06-21'], ['moodring', 7, 3, '2026-06-27'],
    ['bossanova', 6, 1, '2026-07-11'], ['devocion', 8, 3, '2026-06-15'], ['lilia', 10, 2, '2026-09-12'],
    ['maison', 9, 1, '2026-07-19'], ['domino', 9, 4, '2026-06-22'], ['westlight', 7, 1, '2026-08-01'],
    ['industrie', 10, 3, '2026-06-29'], ['mhow', 8, 2, '2026-07-25'], ['luger', 6, 1, '2026-08-30'],
    ['pauliegees', 8, 1, '2026-07-06'], ['transmitter', 9, 2, '2026-07-06'], ['achilles', 8, 2, '2026-08-08'],
    ['katz', 7, 1, '2026-06-18'], ['attaboy', 9, 2, '2026-07-02'], ['mrpurple', 4, 1, '2026-07-31'],
    ['dhamaka', 9, 1, '2026-09-20'], ['bowery', 8, 1, '2026-08-14'], ['veselka', 7, 2, '2026-06-24'],
    ['tompkins', 7, 3, '2026-07-04'], ['superiority', 8, 1, '2026-08-23'], ['abraco', 9, 2, '2026-07-04'],
    ['joes', 8, 3, '2026-06-19'], ['wsp', 8, 4, '2026-06-19'], ['dante', 7, 1, '2026-09-05'],
    ['thaidiner', 9, 1, '2026-08-16'], ['mcnally', 9, 3, '2026-06-26'], ['highline', 6, 1, '2026-06-13'],
    ['whitney', 8, 1, '2026-08-02'], ['moma', 8, 1, '2026-07-12'], ['topofrock', 5, 1, '2026-06-12'],
    ['met', 10, 2, '2026-07-26'], ['sheepmeadow', 9, 2, '2026-08-09'], ['pier1', 9, 2, '2026-06-20'],
    ['julianas', 7, 1, '2026-06-20'], ['longmeadow', 9, 3, '2026-08-15'], ['gantry', 8, 1, '2026-09-13'],
    ['ps1', 7, 1, '2026-09-13'], ['kyclades', 8, 1, '2026-09-27'],
    ['lucali', null], ['viacarota', null], ['deathco', null], ['tatiana', null], ['difara', null],
    ['nanxiang', null], ['bemelmans', null], ['smalls', null],
  ],
  mo: [
    ['pauliegees', 9], ['transmitter', 10], ['achilles', 9], ['grumpygp', 8], ['ruleofthirds', 8], ['ovenly', 9],
    ['devocion', 7], ['maison', 8], ['domino', 9], ['industrie', 9], ['lilia', 9], ['westlight', 6], ['sundaybk', 8],
    ['lucali', 10], ['pier1', 9], ['julianas', 8], ['katz', 8], ['attaboy', 10], ['joes', 7], ['met', 9],
    ['robertas', 7], ['sey', 8], ['longmeadow', 8], ['olmsted', 9], ['difara', 9], ['luger', 5],
    ['viacarota', null], // on Mo's list too: "Go with Mo"
  ],
  priya: [
    ['moma', 9], ['met', 10], ['whitney', 9], ['bemelmans', 10], ['tatiana', 9], ['viacarota', 10], ['employees', 9],
    ['dante', 9], ['smalls', 9], ['mcnally', 10], ['fanelli', 8], ['princest', 6], ['thaidiner', 9], ['highline', 5],
    ['chelseamkt', 4], ['oysterbar', 8], ['levain', 7], ['sheepmeadow', 8], ['bryant', 7], ['topofrock', 4],
    ['katz', 6], ['russ', 9], ['nomwah', 8], ['abraco', 9], ['lilia', 8], ['deathco', 9], ['pdt', 8], ['sylvias', 7],
  ],
  dani: [
    ['houseofyes', 10], ['elsewhere', 9], ['bossanova', 10], ['moodring', 9], ['robertas', 9], ['sey', 9],
    ['mariahernandez', 7], ['mhow', 8], ['bowery', 9], ['attaboy', 8], ['mrpurple', 3], ['deathco', 8],
    ['superiority', 9], ['veselka', 8], ['tompkins', 7], ['ps1', 9], ['gantry', 7], ['industrie', 8], ['westlight', 5],
  ],
  sam: [
    ['kyclades', 10], ['gantry', 9], ['ps1', 8], ['nanxiang', 10], ['mikesdeli', 9], ['nybg', 9], ['enoteca', 9],
    ['difara', 10], ['sunsetpark', 9], ['lucali', 9], ['katz', 8], ['joes', 8], ['dhamaka', 10], ['nomwah', 9],
    ['met', 8], ['julianas', 6],
    ['deathco', null],
  ],
};

// Jess's list history: when things went on it, and the ones she's checked off since.
const LISTED_ON: Record<string, string> = {
  lucali: '2026-06-11', viacarota: '2026-06-30', deathco: '2026-07-14', tatiana: '2026-08-03',
  difara: '2026-08-21', nanxiang: '2026-09-02', bemelmans: '2026-09-18', smalls: '2026-10-01',
  lilia: '2026-06-16', dhamaka: '2026-07-09', thaidiner: '2026-07-20', gantry: '2026-08-28', kyclades: '2026-09-05',
};

/** A fixed, plausible day for a friend's visit (June to early October), so the demo's feed has a past. */
function friendDay(userId: string, placeId: string): string {
  let h = 0;
  for (const ch of userId + placeId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const d = new Date(Date.UTC(2026, 5, 1) + (h % 126) * 86_400_000);
  return d.toISOString().slice(0, 10);
}

// Demo only: price ($ to $$$$) and good-for tags everyone who went gave a few places.
const DEMO_FACTS: Record<string, [number, string[]]> = {
  lilia: [3, ['dates', 'celebrating']],
  sey: [1, ['working', 'solo']],
  deathco: [3, ['dates', 'late']],
  katz: [2, ['groups']],
  nomwah: [1, ['groups']],
  devocion: [1, ['working']],
};

export const SEED_VISITS: Visit[] = Object.entries(VISITS).flatMap(([userId, rows]) =>
  rows.map(([placeId, row2, count, rowFirst]): Visit => {
    const score = row2;
    const mine = userId === ME;
    const first = rowFirst ?? (!mine && score !== null ? friendDay(userId, placeId) : undefined);
    const listedOn = mine ? (LISTED_ON[placeId] ?? null) : null;
    return {
      userId,
      placeId,
      status: score === null ? 'want' : 'been',
      score,
      visitCount: score === null ? 0 : (count ?? 1),
      firstVisitedOn: first ?? null,
      updatedAt: first ?? '2026-09-01',
      listedOn,
      // Been, and it was on the list first: checked off on the first visit.
      checkedOffOn: listedOn && score !== null ? (first ?? null) : null,
      // What they said it costs and is good for (lib/insights), where they said it.
      ...(DEMO_FACTS[placeId] && score !== null ? { priceLevel: DEMO_FACTS[placeId][0], goodFor: DEMO_FACTS[placeId][1] } : {}),
    };
  }),
);

// Jess's journal. Dated, private by default.
type ThoughtRow = [placeId: string, visitedOn: string, body: string, shared?: boolean];

const THOUGHTS: ThoughtRow[] = [
  ['sey', '2026-06-08', 'First morning in the apartment. Light roast that tastes like fruit. This is my place now.', true],
  ['sey', '2026-09-28', 'Barista knows my order. Officially a regular.'],
  ['lilia', '2026-09-12', 'Cacio e pepe fritelle + the mafaldini. Sit at the bar, no reservation needed at 5:30.', true],
  ['lilia', '2026-10-03', 'Came back with mom. Still perfect. She cried a little at the agnolotti.'],
  ['attaboy', '2026-07-02', 'No menu, tell them a vibe. Red booth in the back. Ask for something with mezcal.', true],
  ['industrie', '2026-06-29', 'Burrata slice. Line is fast, eat it on the curb.', true],
  ['houseofyes', '2026-06-14', 'First real NYC night out. Acrobats on the ceiling?? Went with Dani + her roommates.'],
  ['domino', '2026-06-22', 'Sunset from the south lawn, Manhattan goes gold. Bring a blanket.'],
  ['met', '2026-07-26', 'Temple of Dendur room at 5pm on a Friday. Rooftop bar after.', true],
  ['mrpurple', '2026-07-31', '$22 for a spritz and a 40 min wait. View is good, not that good.'],
  ['transmitter', '2026-07-06', 'Tiny pier, huge skyline. Mo says come at dusk in winter.'],
  ['thaidiner', '2026-08-16', 'Thai disco fries. Coconut cake for the walk home.', true],
  ['mcnally', '2026-06-26', 'Spent 2 hours here on a rainy Saturday. Bought too many books. No regrets.'],
  ['dhamaka', '2026-09-20', 'Goat neck biryani. Spicy enough to make me sweat. Book 2 weeks out.', true],
  ['abraco', '2026-07-04', 'Olive oil cake + cortado, standing room only. 10/10 if it had seats.'],
  ['topofrock', '2026-06-12', 'Did it my first week. Touristy but I needed to see it.'],
  ['achilles', '2026-08-08', 'Candlelit, wood everywhere, feels like a ship. Date spot.'],
  ['longmeadow', '2026-08-15', 'Picnic with the work people. Prospect Park > Central Park, fight me.'],
  ['kyclades', '2026-09-27', 'Sam took me. Grilled octopus. Galaktoboureko on the house.'],
  ['moodring', '2026-06-27', 'Astrology bar. Mezcal drink named after my sign was actually good.'],
  ['luger', '2026-08-30', 'Steak was great, service was rude in the famous way. Cash only. Once is enough.'],
  ['joes', '2026-06-19', 'The classic slice. Ate it walking to Washington Sq. Peak first-week energy.'],
  ['gantry', '2026-09-13', 'Pepsi sign + whole skyline. Took the ferry back, best $4.'],
];

// What friends chose to share about their visits (shared notes are all friends ever see),
// dated on the day of that visit.
const FRIEND_NOTES: [userId: string, placeId: string, body: string][] = [
  ['priya', 'bemelmans', 'Go at 5:30, before the piano and the line. A martini, the murals, done.'],
  ['priya', 'viacarota', 'No reservations. Put your name down, walk the block, come back for the cacio e pepe.'],
  ['priya', 'princest', 'The pepperoni square is the one. Everything else is fine.'],
  ['mo', 'lucali', 'BYOB and cash only. Get there at 5 to put your name in, and they call you.'],
  ['mo', 'grumpygp', 'Quiet in the back room before 10. Best pour-over in Greenpoint.'],
  ['sam', 'nanxiang', 'Soup dumplings, obviously. Worth the 7 train.'],
  ['sam', 'difara', 'Get the square slice and be patient. Cash.'],
];

export const SEED_THOUGHTS: Thought[] = [
  ...THOUGHTS.map(([placeId, visitedOn, body, shared], i) => ({
    id: `t${i + 1}`,
    userId: ME,
    placeId,
    visitedOn,
    body,
    shared: shared ?? false,
  })),
  ...FRIEND_NOTES.map(([userId, placeId, body], i) => ({ id: `f${i + 1}`, userId, placeId, visitedOn: friendDay(userId, placeId), body, shared: true })),
];

export const MOVED_IN = '2026-06-07';

// Places sent between Jess and her friends (lib/sends): two waiting on her Home, one Mo went to.
const who = (id: string) => PEOPLE.find((p) => p.id === id)!;
export const SEED_SENDS: Send[] = [
  { id: 's_priya_russ', fromMe: false, other: who('priya'), placeId: 'russ', message: 'Bagel with lox at the counter. Worth the line.', status: 'open', score: null, week: '2026-10-12' },
  { id: 's_sam_mikes', fromMe: false, other: who('sam'), placeId: 'mikesdeli', message: 'The Italian combo, then walk Arthur Ave.', status: 'open', score: null, week: '2026-10-05' },
  { id: 's_jess_dhamaka', fromMe: true, other: who('dani'), placeId: 'dhamaka', message: 'Order the goat. Trust me.', status: 'open', score: null, week: '2026-10-05' },
  { id: 's_jess_lilia', fromMe: true, other: who('mo'), placeId: 'lilia', message: 'Sit at the bar, get the mafaldini.', status: 'completed', score: 9, week: '2026-09-14' },
];

// Jess's own lists (lib/lists): what she'd text a friend who asked.
export const SEED_LISTS: PlaceList[] = [
  { id: 'l_coffee', title: 'Coffee to work from', slug: 'a1b2c3d4e5f6', placeIds: ['sey', 'abraco', 'devocion', 'grumpygp'], createdAt: '2026-08-02T15:00:00.000Z' },
  { id: 'l_parents', title: 'When my parents visit', slug: 'b2c3d4e5f6a1', placeIds: ['lilia', 'russ', 'highline', 'met', 'julianas'], createdAt: '2026-09-20T15:00:00.000Z' },
];

// A plan Jess sent the group chat (lib/plan), with a few votes in.
export const SEED_PLANS: Plan[] = [
  {
    id: 'pl_friday',
    title: 'Friday with Mo and Priya',
    slug: 'c3d4e5f6a1b2',
    friendIds: ['mo', 'priya'],
    placeIds: ['dhamaka', 'viacarota', 'deathco'],
    chosenId: null,
    createdAt: '2026-10-20T18:00:00.000Z',
    votes: [
      { placeId: 'dhamaka', name: 'Mo' },
      { placeId: 'dhamaka', name: 'Priya' },
      { placeId: 'viacarota', name: 'Mo' },
    ],
  },
];
