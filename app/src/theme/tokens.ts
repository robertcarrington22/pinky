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

const light: Palette = {
  scheme: 'light',
  bg: '#F4F2EE',
  ink: '#121216',
  ink2: '#5C5C66',
  ink3: '#9A9AA3',
  hairline: 'rgba(18,18,22,0.08)',
  glass: 'rgba(255,255,255,0.62)',
  glassStrong: 'rgba(255,255,255,0.86)',
  fill: 'rgba(18,18,22,0.05)',
  halo: 'rgba(255,255,255,0.95)',
  accent: '#FF2D6F',
  accentInk: '#FFFFFF',
  gold: '#E2A72E',
  you: '#2F7CF6',
  blurTint: 'light',
};

const dark: Palette = {
  scheme: 'dark',
  bg: '#0B0B0F',
  ink: '#F6F3EC',
  ink2: '#A7A6AE',
  ink3: '#6B6A73',
  hairline: 'rgba(255,255,255,0.09)',
  glass: 'rgba(20,20,26,0.55)',
  glassStrong: 'rgba(24,24,30,0.86)',
  fill: 'rgba(255,255,255,0.07)',
  halo: 'rgba(11,11,15,0.92)',
  accent: '#FF3D7F',
  accentInk: '#FFFFFF',
  gold: '#F2C14E',
  you: '#4C93FF',
  blurTint: 'dark',
};

export const palettes = { light, dark };

/** Category hues, tuned to read on both the muted light and dark base maps. */
export const categoryColor: Record<Category, string> = {
  food: '#FF7A2E',
  coffee: '#B9824F',
  bar: '#7C5CFF',
  music: '#C03BE0',
  museum: '#4A86F7',
  park: '#25A35F',
  view: '#12A8B8',
  shop: '#E0A100',
  other: '#8A8A94',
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
 * Person colors: Okabe-Ito derived, colorblind-safe, and kept clear of the
 * accent pink so "shared" never reads as "theirs". Ownership is also encoded
 * by fill and size, never hue alone.
 */
export const personColors = ['#0072B2', '#E69F00', '#009E73', '#56B4E9', '#D55E00', '#6C5CE7'];

// Type: Instrument Sans for names, titles and numbers (confident, not shouting); Fragment
// Mono caps for neighborhood names on the map, our signature; everything else is the
// native system font. Loaded in app/_layout.tsx. Spread into a style:
// `{ ...fonts.display, fontSize: 28 }`. Custom faces carry their own weight, so don't
// add fontWeight next to them.
export const fonts = {
  /** Place names, titles, big numbers. */
  display: { fontFamily: 'InstrumentSans_700Bold' },
  displayBold: { fontFamily: 'InstrumentSans_600SemiBold' },
  /** Longer text people wrote (comments, the assistant's reply). */
  displayMedium: { fontFamily: 'InstrumentSans_500Medium' },
  /** Neighborhood names and small labels, uppercase. */
  mono: { fontFamily: 'FragmentMono_400Regular' },
} as const;

export const radius = { sm: 10, md: 16, lg: 24, pill: 999 };
