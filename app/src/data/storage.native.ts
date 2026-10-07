// SQLite-backed localStorage so your own places render offline and instantly.
import 'expo-sqlite/localStorage/install';

export const storage = {
  get: (key: string): string | null => globalThis.localStorage.getItem(key),
  set: (key: string, value: string) => globalThis.localStorage.setItem(key, value),
};
