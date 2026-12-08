// Home's one context card (Robert, Dec 8, 2026): where you are, places in your photos, something
// a friend sent, a visit to score. Each card says whether it has something to show; only the
// first in ORDER that does shows, so Home opens on one thing to do, never a stack of them.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export const ORDER = ['youreAt', 'photos', 'sent', 'score'] as const;
export type SlotId = (typeof ORDER)[number];

type Slot = { winner: SlotId | null; set: (id: SlotId, wants: boolean) => void };
const Ctx = createContext<Slot | null>(null);

export function ContextSlot({ children }: { children: ReactNode }) {
  const [wants, setWants] = useState<Partial<Record<SlotId, boolean>>>({});
  const set = useCallback((id: SlotId, on: boolean) => setWants((w) => (!!w[id] === on ? w : { ...w, [id]: on })), []);
  const value = useMemo(() => ({ winner: ORDER.find((id) => wants[id]) ?? null, set }), [wants, set]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Say whether this card has something to show; true when it's the one that should. */
export function useSlot(id: SlotId, wants: boolean): boolean {
  const slot = useContext(Ctx);
  const set = slot?.set;
  useEffect(() => {
    set?.(id, wants);
  }, [set, id, wants]);
  useEffect(() => () => set?.(id, false), [set, id]);
  return slot ? wants && slot.winner === id : wants;
}
