// Every color, radius and type style lives here. Components never hard-code colors.

import type { Category } from '@/lib/types';

export type Palette = {
  scheme: 'light' | 'dark';
  bg: string;
  ink: string;
  ink2: string;
  ink3: string;
  hairline: string;
  glass: string;
  glassStrong: string;
  /** Liquid Glass (floating controls): a clearer fill, the bright rim light catches, its shadow. */
  glassClear: string;
  glassRim: string;
  glassShadow: string;
  fill: string;
  /** A place on your list you haven't been to yet: a light grey pin with a darker glyph. */
  unvisited: string;
  unvisitedInk: string;
  halo: string;
  accent: string;
  accentInk: string;
  gold: string;
  /** The "you are here" dot (web preview; iPhone draws its own). */
  you: string;
  blurTint: 'light' | 'dark';
};

// Warm paper and ink: calm surfaces so your places and your words carry the color.
// The accent is the ink itself (never a hue): actions read as confident black on paper,
// and the only color in the app is your scores.
const light: Palette = {
  scheme: 'light',
  bg: '#F6F4F0',
  ink: '#1C1A17',
  ink2: '#6B675F',
  ink3: '#9C978E',
  hairline: 'rgba(28,26,23,0.10)',
  glass: 'rgba(250,248,245,0.66)',
  glassStrong: 'rgba(252,251,249,0.92)',
  glassClear: 'rgba(252,251,249,0.42)',
  glassRim: 'rgba(255,255,255,0.75)',
  glassShadow: 'rgba(28,26,23,0.14)',
  fill: 'rgba(28,26,23,0.05)',
  unvisited: '#DEDAD3',
  unvisitedInk: '#8A857C',
  halo: 'rgba(255,255,255,0.95)',
  accent: '#1C1A17',
  accentInk: '#F6F4F0',
  gold: '#E2A72E',
  you: '#2F7CF6',
  blurTint: 'light',
};

const dark: Palette = {
  scheme: 'dark',
  bg: '#121214',
  ink: '#F2EFE9',
  ink2: '#A9A49B',
  ink3: '#6F6B64',
  hairline: 'rgba(255,255,255,0.10)',
  glass: 'rgba(24,24,26,0.62)',
  glassStrong: 'rgba(28,28,30,0.92)',
  glassClear: 'rgba(40,40,44,0.42)',
  glassRim: 'rgba(255,255,255,0.18)',
  glassShadow: 'rgba(0,0,0,0.40)',
  fill: 'rgba(255,255,255,0.07)',
  unvisited: '#55524C',
  unvisitedInk: '#C9C4BA',
  halo: 'rgba(18,18,20,0.92)',
  accent: '#F2EFE9',
  accentInk: '#121214',
  gold: '#F2C14E',
  you: '#4C93FF',
  blurTint: 'dark',
};

export const palettes = { light, dark };

/** Category hues: quiet, earthy, never pink. Used as soft tints behind glyphs. */
export const categoryColor: Record<Category, string> = {
  food: '#C9703F',
  coffee: '#9C7553',
  bar: '#6F62B8',
  music: '#4F66A8',
  museum: '#5B86B8',
  park: '#5A8A5E',
  view: '#3F8E97',
  shop: '#B8932F',
  other: '#8A877F',
};

/** MaterialCommunityIcons glyph names. */
export const categoryIcon: Record<Category, string> = {
  food: 'silverware-fork-knife',
  coffee: 'coffee',
  bar: 'glass-cocktail',
  music: 'music-note',
  museum: 'bank',
  park: 'tree',
  view: 'binoculars',
  shop: 'shopping',
  other: 'star-four-points',
};

export const categoryLabel: Record<Category, string> = {
  food: 'Food',
  coffee: 'Coffee',
  bar: 'Bar',
  music: 'Music',
  museum: 'Museum',
  park: 'Park',
  view: 'View',
  shop: 'Shop',
  other: 'Other',
};

export const CATEGORIES: Category[] = ['food', 'coffee', 'bar', 'music', 'museum', 'park', 'view', 'shop', 'other'];

/**
 * Person colors, your color on friends' maps: one main color, then a shade of it (Robert,
 * Oct 12, 2026: "fully customizable… one main color followed by a palette option"). Each color
 * runs eight shades, light to dark, minimal. Gray is the paper-to-ink ramp and comes first,
 * so colors stored before this keep their meaning; new colors are only ever appended (Red and
 * Pink came later; MAIN_ORDER shows them in hue order). Pink here is a color people can choose for
 * themselves; the brand itself has no pink (Robert, Oct 12, 2026). Ownership is
 * also encoded by fill, size and label, so it reads in grayscale. profiles.color stores
 * color * SHADES + shade (0..71).
 */
export const SHADES = 8;
export const colorThemes = [
  { name: 'Gray', shades: ['#FFFFFF', '#EDE8DF', '#D8CEBE', '#B7AC9B', '#8E8374', '#6A6052', '#45403A', '#1B1A17'] },
  { name: 'Blue', shades: ['#F1F5FA', '#D8E4F0', '#B4CBE0', '#88ACCB', '#5E8BB2', '#426E95', '#2E5172', '#1C344F'] },
  { name: 'Teal', shades: ['#EFF7F6', '#D3E9E7', '#A9D2CE', '#7AB5AF', '#4F958E', '#3A766F', '#2A5853', '#1B3A37'] },
  { name: 'Green', shades: ['#F2F6F0', '#DCE6D7', '#BCD0B4', '#95B48A', '#6F9663', '#52774A', '#3B5936', '#263A23'] },
  { name: 'Yellow', shades: ['#FBF6E8', '#F3E6BF', '#E8D18E', '#D9B95E', '#C29A3E', '#9C7A2B', '#75591D', '#4D3A12'] },
  { name: 'Orange', shades: ['#FAF3EE', '#F0DCCD', '#E2BDA3', '#D09A77', '#B9774F', '#985A36', '#723F24', '#4A2816'] },
  { name: 'Purple', shades: ['#F5F2F8', '#E3DBEC', '#C9BADB', '#A994C4', '#8A70A8', '#6C5488', '#503D66', '#352843'] },
  { name: 'Red', shades: ['#FBF0EE', '#F4D6D1', '#E8ADA4', '#D77F72', '#C1564A', '#9E3D33', '#772C25', '#4D1C18'] },
  { name: 'Pink', shades: ['#FDF1F6', '#FAD7E6', '#F5B1CE', '#FF85B5', '#FF5C9D', '#D9407F', '#A82E61', '#701E40'] },
] as const;
/** The main colors in the picker, in hue order (indices into colorThemes). */
export const MAIN_ORDER = [0, 1, 2, 3, 4, 5, 7, 8, 6];
/** The shade that stands for each main color in the picker. */
export const MAIN_SHADE = 4;
export const personColors: string[] = colorThemes.flatMap((t) => [...t.shades]);
export const personColorNames: string[] = colorThemes.flatMap((t) => t.shades.map((_, i) => `${t.name}, shade ${i + 1} of ${SHADES}`));
/** Ink on a person color: dark on pale ones (white, saffron, sky), white on the rest. */
export const onColor = { dark: '#1B1A17', light: '#FFFFFF' };

/** The full-screen photo viewer: black behind photos in either theme, like Photos. */
export const viewer = { bg: '#000000', ink: '#FFFFFF', ink2: 'rgba(255,255,255,0.7)', button: 'rgba(255,255,255,0.15)' };

/** On a place card's cover photo, in either theme: the credit pill and the grabber. */
export const onPhoto = { scrim: 'rgba(28,26,23,0.55)', ink: '#FFFFFF' };

/** The Michelin sticker: ink with a white die-cut edge, in either theme (docs/DESIGN.md §21). */
export const sticker = { bg: '#1C1A17', ink: '#F6F4F0', edge: '#FFFFFF', shadow: '#1C1A17' };

// Type: Hedvig Letters, one weight, two voices. The serif for names of places and
// neighborhoods, big scores, and your own words; the sans for everything else (the
// default in components/Text). Hierarchy is size and ink, never bold. Loaded in
// app/_layout.tsx. Spread into a style: `{ ...fonts.display, fontSize: 28 }`.
const SERIF = 'HedvigLettersSerif_400Regular';
const SANS = 'HedvigLettersSans_400Regular';
export const fonts = {
  /** Titles, place names and big scores: the serif, large, tight tracking. */
  display: { fontFamily: SERIF },
  /** Small numbers and labels (score chips, pills). */
  displayBold: { fontFamily: SANS },
  displayMedium: { fontFamily: SANS },
  /** Everything else; components/Text applies it by default. */
  ui: { fontFamily: SANS },
  /** Your own words, quoted, in the serif. */
  quote: { fontFamily: SERIF },
} as const;

/**
 * The logo: "Pinky." in Gloock, all ink, period included (docs/BRAND.md). No pink: Robert,
 * Oct 12, 2026, "sharp and sophisticated, something users take seriously".
 */
export const logo = { family: 'Gloock_400Regular' } as const;

export const radius = { sm: 10, md: 16, lg: 24, pill: 999 };
