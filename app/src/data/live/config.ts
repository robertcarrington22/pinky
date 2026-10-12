// Which backend this build talks to. Live (Supabase) unless the build asks for the demo
// (EXPO_PUBLIC_MOCK=1) or has no server configured. Publishable values only; never the
// service key.
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
export const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY ?? '';

export const LIVE = process.env.EXPO_PUBLIC_MOCK !== '1' && SUPABASE_URL.length > 0 && SUPABASE_KEY.length > 0;
