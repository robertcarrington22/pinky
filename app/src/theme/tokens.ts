// Every color, radius and type style lives here. Components never hard-code colors.
import { Platform } from 'react-native';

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
 * Person colors: Okabe-Ito derived, colorblind-safe, and kept clear of
 * pink. Ownership is also encoded
 * by fill and size, never hue alone.
 */
export const personColors = ['#0072B2', '#E69F00', '#009E73', '#56B4E9', '#D55E00', '#6C5CE7'];

// Type: big titles in Instrument Sans Regular (large and light, modern rather than loud),
// small numbers and labels in its semibold, your own words in a serif italic, and
// everything else in the native system font. Loaded in app/_layout.tsx. Spread into a style:
// `{ ...fonts.display, fontSize: 28 }`. Custom faces carry their own weight, so don't
// add fontWeight next to them.
export const fonts = {
  /** Titles and big numbers: large, regular weight, tight tracking. */
  display: { fontFamily: 'InstrumentSans_400Regular' },
  displayBold: { fontFamily: 'InstrumentSans_600SemiBold' },
  /** Longer text people wrote (comments, the assistant's reply). */
  displayMedium: { fontFamily: 'InstrumentSans_500Medium' },
  /** Your own words, quoted: the one expressive type moment in the app. */
  quote: {
    fontFamily: Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia, "Times New Roman", serif' }),
    fontStyle: 'italic',
  },
} as const;

export const radius = { sm: 10, md: 16, lg: 24, pill: 999 };
