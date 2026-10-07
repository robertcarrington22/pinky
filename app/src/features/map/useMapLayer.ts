// Decides what the map draws: bubbles when zoomed out (boroughs, then neighborhoods,
// then micro-neighborhoods), places when zoomed in, and the springs between them:
// places fly out of their bubble's centre when you zoom past the threshold, and each
// tier's bubbles spring out of the bubble that held them a tier up.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';

import type { LayerEntry } from '@/components/map/types';
import { bubblesBy, bubbleTier, declutterLabels, mergeOverlapping, quietLabels, type BubbleTier, type MergedBubble } from '@/lib/bubbles';
import { BUBBLE_ZOOM, lerp, longitudeDeltaForZoom } from '@/lib/geo';
import type { MapItem } from '@/lib/lens';
import { bubbleGroup, tierLandmarks } from '@/lib/neighborhoods';
import type { LatLng, Person } from '@/lib/types';
import { personColors } from '@/theme';

const SPLIT_MS = 520;
const BUBBLE_SPRING_MS = 460;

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
  /** Map center, coarse: which unvisited neighborhoods are on screen to name. */
  center: LatLng;
  /** The map title: no bubble or label repeats it. */
  titleName: string;
  selectedId: string | null;
  people: Person[];
  /** Bump to replay the pop-in when the lens changes. */
  lensKey: string;
}): { layer: LayerEntry[]; bubbles: MergedBubble[]; mode: 'bubbles' | 'places'; tier: BubbleTier } {
  const { items, zoom, center, titleName, selectedId, people, lensKey } = opts;
  const target: 'bubbles' | 'places' = zoom < BUBBLE_ZOOM ? 'bubbles' : 'places';

  // Bubbles count places that matter under this lens (context markers excluded), grouped
  // by borough, neighborhood or micro-neighborhood depending on zoom. Bubbles that would
  // overlap at this zoom fold together; the bucket keeps us from re-merging on every
  // frame of a pinch.
  const tier = bubbleTier(zoom);
  const zoomBucket = Math.min(Math.round(zoom * 4) / 4, BUBBLE_ZOOM);
  const grouped = useMemo(
    () =>
      bubblesBy(
        items
          .filter((i) => i.role !== 'context')
          .map((i) => ({
            id: i.place.id,
            coord: i.place.coord,
            ...bubbleGroup(i.place.neighborhoodId, tier),
            category: i.place.category,
            highlight: i.role === 'both',
          })),
      ),
    [items, tier],
  );
  // Borough bubbles sit in the middle of their borough, not on your places there: your
  // Brooklyn is mostly Williamsburg, which would crowd Manhattan's.
  const placed = useMemo(() => {
    if (tier !== 'borough') return grouped;
    const at = new Map(tierLandmarks('borough').map((l) => [l.group, l.center]));
    return grouped.map((b) => ({ ...b, center: at.get(b.key) ?? b.center }));
  }, [grouped, tier]);
  // Each name shows once: a bubble that would repeat the title (the East Village bubble
  // under an "East Village" title) keeps its count and drops the name.
  const bubbles = useMemo(
    () => declutterLabels(mergeOverlapping(placed, zoomBucket).map((b) => (b.label === titleName ? { ...b, label: '' } : b)), zoomBucket),
    [placed, zoomBucket, titleName],
  );

  // Neighborhoods you haven't been to yet still get their name on the map, quietly. On
  // iPhone, Apple Maps already prints those names in its own style, so we don't double them.
  const quiet = useMemo(() => {
    if (target === 'places' || Platform.OS === 'ios') return [];
    const halfLng = longitudeDeltaForZoom(zoomBucket) / 2;
    const landmarks = tierLandmarks(tier).filter((l) => l.name !== titleName);
    return quietLabels(landmarks, bubbles, zoomBucket, { center, halfLng: halfLng * 1.1, halfLat: halfLng * 1.6 });
  }, [target, tier, bubbles, zoomBucket, center, titleName]);

  // Tier change: each new bubble springs from the old bubble that held most of its places
  // (East Village splitting into Alphabet City, or Alphabet City folding back in).
  const shown = useRef<{ tier: BubbleTier; bubbles: MergedBubble[] }>({ tier, bubbles });
  const [spring, setSpring] = useState<{ from: Map<string, LatLng>; t: number }>({ from: new Map(), t: 1 });
  useEffect(() => {
    const prev = shown.current;
    shown.current = { tier, bubbles };
    if (prev.tier === tier || target === 'places') return;
    const owner = new Map<string, MergedBubble>();
    for (const b of prev.bubbles) for (const id of b.memberIds) owner.set(id, b);
    const from = new Map<string, LatLng>();
    for (const b of bubbles) {
      const votes = new Map<MergedBubble, number>();
      for (const id of b.memberIds) {
        const o = owner.get(id);
        if (o) votes.set(o, (votes.get(o) ?? 0) + 1);
      }
      const best = [...votes.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
      if (best) from.set(b.key, best.center);
    }
    const start = Date.now();
    let id = 0;
    const step = () => {
      const p = Math.min(1, (Date.now() - start) / BUBBLE_SPRING_MS);
      setSpring({ from, t: p });
      if (p < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [tier, bubbles, target]);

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
      const k = easeOutBack(spring.t);
      const entries = bubbles.map((b): LayerEntry => {
        const from = spring.t < 1 ? spring.from.get(b.key) : undefined;
        return { kind: 'bubble', key: `b:${b.key}`, coord: from ? lerp(from, b.center, k) : b.center, bubble: b };
      });
      if (spring.t < 1) return entries;
      return [...entries, ...quiet.map((b): LayerEntry => ({ kind: 'bubble', key: `q:${b.key}`, coord: b.center, bubble: b }))];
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
  }, [t, bubbles, quiet, items, selectedId, zoom, people, pop, spring]);

  return { layer, bubbles, mode: target, tier };
}
