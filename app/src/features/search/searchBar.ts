// Search lives in the tab bar (Robert, Dec 5, 2026): a round button beside Friends. Tapping it
// turns the tab capsule into the search field and the button into an X; the results show in the
// Map's sheet, so a place you pick opens right there on the map. The tab bar owns the field and
// the Map tab reads what's typed from here.
import { useSyncExternalStore } from 'react';

/** `focus`: put the cursor in the field when it opens (false when search comes back after a card). */
export type SearchBarState = { open: boolean; query: string; focus: boolean };

let state: SearchBarState = { open: false, query: '', focus: true };
const listeners = new Set<() => void>();

function set(next: SearchBarState) {
  if (next.open === state.open && next.query === state.query && next.focus === state.focus) return;
  state = next;
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const searchBar = {
  /** Open the field (keeps anything already typed). */
  open: () => set({ open: true, query: state.query, focus: true }),
  /** Back to a search you left for a place (its card closed): the field and results return
   *  with what you'd typed, keyboard down, the way Apple Maps goes back to its results. */
  restore: (query: string) => set({ open: true, query, focus: false }),
  /** Close it and forget what was typed: the tabs come back. */
  close: () => set({ open: false, query: '', focus: true }),
  /** Type into it (opens it if it wasn't). */
  setQuery: (query: string) => set({ open: true, query, focus: state.open ? state.focus : true }),
  get: (): SearchBarState => state,
};

export function useSearchBar(): SearchBarState {
  return useSyncExternalStore(subscribe, () => state);
}
