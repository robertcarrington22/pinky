// Decides what the map draws: neighborhood bubbles when zoomed out, places when
// zoomed in, and the spring between them (places fly out of their bubble's
// centre when you zoom past the threshold, and back in when you zoom out).
import { useEffect, useMemo, useRef, useState } from 'react';

import type { LayerEntry } from '@/components/map/types';
import { bubblesByNeighborhood, mergeOverlapping, type MergedBubble } from '@/lib/bubbles';
import { BUBBLE_ZOOM, lerp } from '@/lib/geo';
import type { MapItem } from '@/lib/lens';
import type { Person } from '@/lib/types';
import { personColors } from '@/theme';

const SPLIT_MS = 520;

// Overshooting ease so places land with a little spring.
const easeOutBack = (t: number) => {
  const c1 = 1.5;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};

export function showLabelFor(item: MapItem, zoom: number, selected: boolean): boolean {
  if (selected || item.role === 'both') return true;
  if (item.role === 'context') return zoom >= 17;
  if (zoom >= 15.6) return true;
  return item.priority >= 70 && zoom >= 14.2;
}

export function useMapLayer(opts: {
  items: MapItem[];
  zoom: number;
  selectedId: string | null;
  people: Person[];
  /** Bump to replay the pop-in when the lens changes. */
  lensKey: string;
}): { layer: LayerEntry[]; bubbles: MergedBubble[]; mode: 'bubbles' | 'places' } {
  const { items, zoom, selectedId, people, lensKey } = opts;
  const target: 'bubbles' | 'places' = zoom < BUBBLE_ZOOM ? 'bubbles' : 'places';

  // Bubbles count places that matter under this lens (context markers excluded).
  // Neighborhoods that would overlap at this zoom fold together; the bucket
  // keeps us from re-merging on every frame of a pinch.
  const zoomBucket = Math.min(Math.round(zoom * 4) / 4, BUBBLE_ZOOM);
  const perHood = useMemo(
    () =>
      bubblesByNeighborhood(
        items
          .filter((i) => i.role !== 'context')
          .map((i) => ({
            id: i.place.id,
            coord: i.place.coord,
            neighborhoodId: i.place.neighborhoodId,
            category: i.place.category,
            highlight: i.role === 'both',
          })),
      ),
    [items],
  );
  const bubbles = useMemo(() => mergeOverlapping(perHood, zoomBucket), [perHood, zoomBucket]);

  // t = 0 → everything collapsed into bubbles, 1 → places at their real spots.
  const [t, setT] = useState(target === 'places' ? 1 : 0);
  const tRef = useRef(t);
  const raf = useRef<number | null>(null);

  useEffect(() => {
    const goal = target === 'places' ? 1 : 0;
    if (tRef.current === goal) return;
    const from = tRef.current;
    const start = Date.now();
    const step = () => {
      const p = Math.min(1, (Date.now() - start) / SPLIT_MS);
      const next = from + (goal - from) * p;
      tRef.current = next;
      setT(next);
      if (p < 1) raf.current = requestAnimationFrame(step);
    };
    if (raf.current) cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(step);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
    };
  }, [target]);

  // Lens switch pop-in: markers fade/scale in over ~260ms, staggered by priority.
  const [pop, setPop] = useState(1);
  const firstLens = useRef(true);
  useEffect(() => {
    if (firstLens.current) {
      firstLens.current = false;
      return;
    }
    const start = Date.now();
    let id = 0;
    const step = () => {
      const p = Math.min(1, (Date.now() - start) / 420);
      setPop(p);
      if (p < 1) id = requestAnimationFrame(step);
    };
    setPop(0);
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [lensKey]);

  const layer = useMemo<LayerEntry[]>(() => {
    const colorOf = new Map(people.map((p) => [p.id, personColors[p.color % personColors.length]]));
    if (t <= 0.001) {
      return bubbles.map((b) => ({ kind: 'bubble', key: `b:${b.neighborhoodId}`, coord: b.center, bubble: b }));
    }
    const centerOf = new Map<string, MergedBubble>();
    for (const b of bubbles) for (const id of b.memberIds) centerOf.set(id, b);
    const k = easeOutBack(t);
    const ordered = [...items].sort((a, b) => b.priority - a.priority);
    return ordered.map((item, i) => {
      const from = centerOf.get(item.place.id)?.center ?? item.place.coord;
      const selected = item.place.id === selectedId;
      // Stagger: higher priority markers arrive first, shared ones especially.
      const delay = Math.min(0.6, i * 0.02);
      const popT = Math.max(0, Math.min(1, (pop - delay) / (1 - delay)));
      return {
        kind: 'place',
        key: `p:${item.place.id}`,
        coord: t >= 0.999 ? item.place.coord : lerp(from, item.place.coord, k),
        item,
        selected,
        showLabel: t > 0.9 && showLabelFor(item, zoom, selected),
        ownerColor: item.friendIds[0] ? colorOf.get(item.friendIds[0]) : undefined,
        opacity: Math.min(t * 1.6, 1) * popT,
      };
    });
  }, [t, bubbles, items, selectedId, zoom, people, pop]);

  return { layer, bubbles, mode: target };
}
