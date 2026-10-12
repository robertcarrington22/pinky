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
  fill: string;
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
  fill: 'rgba(28,26,23,0.05)',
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
  fill: 'rgba(255,255,255,0.07)',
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
 * Person colors, your color on friends' maps: one warm neutral ramp from paper to ink, light
 * to dark (Robert, Oct 12, 2026: "one theme of colors across a palette… light to dark,
 * minimalistic"). It echoes the app's own paper and ink, and stays clear of pink and of the
 * score heat. Ownership is also encoded by fill, size and label, so it reads in grayscale.
 * The index is what profiles.color stores (0..7).
 */
export const personColors = ['#FFFFFF', '#EDE8DF', '#D8CEBE', '#B7AC9B', '#8E8374', '#6A6052', '#45403A', '#1B1A17'];
export const personColorNames = ['Paper', 'Bone', 'Sand', 'Stone', 'Taupe', 'Umber', 'Graphite', 'Ink'];
/** Ink on a person color: dark on pale ones (white, saffron, sky), white on the rest. */
export const onColor = { dark: '#1B1A17', light: '#FFFFFF' };

/** The full-screen photo viewer: black behind photos in either theme, like Photos. */
export const viewer = { bg: '#000000', ink: '#FFFFFF', ink2: 'rgba(255,255,255,0.7)', button: 'rgba(255,255,255,0.15)' };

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
 * The logo: "Pinky." in Gloock, ink, with a pink period (docs/BRAND.md). The period is the
 * only pink in the app (besides the ring around a place); never use logo.dot for anything else.
 */
export const logo = { family: 'Gloock_400Regular', dot: '#FF5C9D' } as const;

export const radius = { sm: 10, md: 16, lg: 24, pill: 999 };
