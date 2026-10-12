// The one Supabase client. The session is kept in the same SQLite-backed localStorage
// as the rest of the app (the browser's own on web), and refreshes only while the app is
// on screen.
import 'react-native-url-polyfill/auto';

import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import '../storage';
import { SUPABASE_KEY, SUPABASE_URL } from './config';

export const supabase = createClient(SUPABASE_URL || 'http://localhost', SUPABASE_KEY || 'missing', {
  auth: {
    storage: globalThis.localStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Development only, web preview: lets a developer sign in as a test account from the console.
if (__DEV__ && Platform.OS === 'web') (globalThis as { __pinky?: unknown }).__pinky = { supabase };

if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (s) => {
    if (s === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
