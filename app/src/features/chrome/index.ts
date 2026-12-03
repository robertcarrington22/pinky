// Dev only (Dec 3, 2026): the proposed chrome, feathered blur at every edge where content
// scrolls under something, and Liquid Glass on the floating controls. Waiting on Robert
// (CLAUDE.md, "Design changes go by Robert"), so a release build always shows today's chrome.
//
// See it on the web preview with `?chrome=glass` (e.g. http://localhost:8141/home?chrome=glass),
// or in a dev build with EXPO_PUBLIC_CHROME=glass. Reload to switch.
import { Platform } from 'react-native';

function pick(): boolean {
  if (!__DEV__) return false;
  if (Platform.OS === 'web') {
    return typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('chrome') === 'glass';
  }
  return process.env.EXPO_PUBLIC_CHROME === 'glass';
}

/** True when the proposed glass chrome is on (dev only). */
export const GLASS_CHROME = pick();
