// The app's chrome: feathered blur at every edge where content scrolls under something, and
// Liquid Glass on the floating controls (Robert approved it Dec 3, 2026; docs/DESIGN.md §20).
//
// The old chrome (hard edges, frosted slab tab bar, paint fade over the map) stays only as a
// dev-time fallback for comparison: `?chrome=classic` on the web preview, or
// EXPO_PUBLIC_CHROME=classic in a dev build. Release builds always use the glass chrome.
import { Platform } from 'react-native';

function pick(): boolean {
  if (!__DEV__) return true;
  if (Platform.OS === 'web') {
    return typeof window === 'undefined' || new URLSearchParams(window.location.search).get('chrome') !== 'classic';
  }
  return process.env.EXPO_PUBLIC_CHROME !== 'classic';
}

/** True unless a dev build asked for the old chrome. */
export const GLASS_CHROME = pick();
