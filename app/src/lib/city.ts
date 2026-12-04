// The launch city's facts in one place (CLAUDE.md "Where this is going": New York is the first
// city, not the only one). Other New York facts still live where docs/DESIGN.md "Beyond New
// York" lists them; new ones go here.
import type { Category, LatLng } from './types.ts';

/** A place most people here have been: a starting point for someone's first map. */
export type Starter = { id: string; name: string; category: Category; kind: string; detail: string; coord: LatLng; address: string };

export const CITY = {
  name: 'New York',
  /** The middle of the city, when we don't know where you are. */
  center: { latitude: 40.7306, longitude: -73.9866 } as LatLng,
  /** Places' hours are local time here. */
  timeZone: 'America/New_York',
  /**
   * First run's starting points (Oct 20, 2026): places most New Yorkers have been, across
   * boroughs and kinds, so a new person can score a few before they think of a name. From the
   * directory (`pois`), so saving one links the same place everyone else has.
   */
  startersLabel: 'Places most New Yorkers have been',
  starters: [
    { id: 'fsq:4acbe67af964a52044c820e3', name: "Katz's Delicatessen", category: 'food', kind: 'deli', detail: 'Sandwiches', coord: { latitude: 40.72226, longitude: -73.98735 }, address: '205 E Houston St' },
    { id: 'fsq:45ebc982f964a52091431fe3', name: "Joe's Pizza", category: 'food', kind: 'pizza', detail: 'Pizza', coord: { latitude: 40.73055, longitude: -74.00207 }, address: '7 Carmine St' },
    { id: 'fsq:49b6e8d2f964a52016531fe3', name: 'Russ & Daughters', category: 'shop', kind: 'grocery', detail: 'Specialty food', coord: { latitude: 40.72275, longitude: -73.98822 }, address: '179 E Houston St' },
    { id: 'fsq:485f7eecf964a520da501fe3', name: 'Levain Bakery', category: 'food', kind: 'bakery', detail: 'Bakery', coord: { latitude: 40.77991, longitude: -73.9803 }, address: '167 W 74th St' },
    { id: 'fsq:427c0500f964a52097211fe3', name: 'The Metropolitan Museum of Art', category: 'museum', kind: 'museum', detail: 'Art museum', coord: { latitude: 40.77973, longitude: -73.96342 }, address: '1000 5th Ave' },
    { id: 'fsq:412d2800f964a520df0c1fe3', name: 'Central Park', category: 'park', kind: 'park', detail: 'Park', coord: { latitude: 40.78308, longitude: -73.9655 }, address: '59th to 110th St' },
    { id: 'fsq:40f1d480f964a5206a0a1fe3', name: 'High Line', category: 'park', kind: 'park', detail: 'Park', coord: { latitude: 40.74683, longitude: -74.00551 }, address: 'Gansevoort to W 34th St' },
    { id: 'fsq:430d0a00f964a5203e271fe3', name: 'Brooklyn Bridge Park', category: 'park', kind: 'park', detail: 'Park', coord: { latitude: 40.70346, longitude: -73.99436 }, address: 'Furman St' },
    { id: 'fsq:5afe34cc6adbf5002c00d4f7', name: 'Domino Park', category: 'park', kind: 'park', detail: 'Park', coord: { latitude: 40.71485, longitude: -73.96749 }, address: 'Kent Ave' },
    { id: 'fsq:40abf500f964a52035f31ee3', name: 'Washington Square Park', category: 'park', kind: 'park', detail: 'Park', coord: { latitude: 40.73082, longitude: -73.99746 }, address: 'W 4th St' },
    { id: 'fsq:42893400f964a52052231fe3', name: 'Prospect Park', category: 'park', kind: 'park', detail: 'Park', coord: { latitude: 40.66194, longitude: -73.96962 }, address: 'Prospect Park W' },
    { id: 'fsq:41390580f964a520dc1a1fe3', name: 'Chelsea Market', category: 'shop', kind: 'market', detail: 'Market', coord: { latitude: 40.74243, longitude: -74.00583 }, address: '75 9th Ave' },
    { id: 'fsq:4a8cc1d4f964a520130f20e3', name: 'Strand Bookstore', category: 'shop', kind: 'books', detail: 'Bookstore', coord: { latitude: 40.73325, longitude: -73.99086 }, address: '828 Broadway' },
    { id: 'fsq:3fd66200f964a520b8ea1ee3', name: 'Veselka', category: 'food', kind: 'restaurant', detail: 'Ukrainian', coord: { latitude: 40.72896, longitude: -73.987 }, address: '144 2nd Ave' },
    { id: 'fsq:5894c9a15e56b417cf79e553', name: "Xi'an Famous Foods", category: 'food', kind: 'chinese', detail: 'Chinese', coord: { latitude: 40.71523, longitude: -73.99726 }, address: '45 Bayard St' },
    { id: 'fsq:3fd66200f964a52074e71ee3', name: 'Grand Central Oyster Bar', category: 'food', kind: 'seafood', detail: 'Seafood', coord: { latitude: 40.75298, longitude: -73.97697 }, address: '89 E 42nd St' },
    { id: 'fsq:3fd66200f964a5209beb1ee3', name: 'Peter Luger Steak House', category: 'food', kind: 'steak', detail: 'Steakhouse', coord: { latitude: 40.70996, longitude: -73.96229 }, address: '178 Broadway' },
    { id: 'fsq:4a43bcb7f964a520bba61fe3', name: 'Brooklyn Bridge', category: 'view', kind: 'bridge', detail: 'Bridge', coord: { latitude: 40.70597, longitude: -73.99671 }, address: 'Brooklyn Bridge' },
    { id: 'fsq:40be6a00f964a520c4001fe3', name: 'Di Fara Pizza', category: 'food', kind: 'pizza', detail: 'Pizza', coord: { latitude: 40.62514, longitude: -73.96148 }, address: '1424 Avenue J' },
    { id: 'fsq:3fd66200f964a520cdea1ee3', name: 'Bemelmans Bar', category: 'bar', kind: 'bar', detail: 'Hotel bar', coord: { latitude: 40.77461, longitude: -73.96331 }, address: '35 E 76th St' },
    { id: 'fsq:41b3a100f964a520751e1fe3', name: "Sunny's", category: 'bar', kind: 'bar', detail: 'Bar', coord: { latitude: 40.67568, longitude: -74.01688 }, address: '253 Conover St' },
    { id: 'fsq:41044980f964a520750b1fe3', name: 'Cafe Mogador', category: 'food', kind: 'restaurant', detail: 'Moroccan', coord: { latitude: 40.72737, longitude: -73.9844 }, address: '101 Saint Marks Pl' },
    { id: 'fsq:6a5fdf9934fc20079f272c69', name: 'Ess-A-Bagel', category: 'food', kind: 'bagel', detail: 'Bagels', coord: { latitude: 40.75448, longitude: -73.97197 }, address: '770 3rd Ave' },
  ] as Starter[],
} as const;
