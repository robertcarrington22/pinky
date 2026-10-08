// The map on web: MapLibre GL JS with Places' own style (style.ts), the same style the
// native app draws with MapLibre Native. Markers are the same React Native views as on
// device, rendered into map elements.
import 'maplibre-gl/dist/maplibre-gl.css';

import * as maplibregl from 'maplibre-gl';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { StyleSheet, View } from 'react-native';

import { CITY_BOUNDS, MIN_ZOOM } from '@/lib/geo';
import { visibleLabels } from '@/lib/labels';
import type { LatLng } from '@/lib/types';

import { GHOST_DOT, GHOST_WIDTH, GhostMarker } from './GhostMarker';
import { NeighborhoodBubble, bubbleBox } from './NeighborhoodBubble';
import { BUBBLE_SPACES, baseStyle, hoodLabelLayers } from './style';
import { MARKER_WIDTH, PlaceMarker, markerAnchor, markerSize } from './PlaceMarker';
import type { LayerEntry, PlacesMapHandle, PlacesMapProps } from './types';

const LONG_PRESS_MS = 450;
// MapLibre uses 512px tiles; the rest of the app speaks Apple/Google (256px) zoom.
const toML = (z: number) => z - 1;
const fromML = (z: number) => z + 1;

// Copied into public/ by scripts/copy-map-worker.js (postinstall).
maplibregl.setWorkerUrl('/maplibre-gl-worker.mjs');

type Mounted = { marker: maplibregl.Marker; root: Root; el: HTMLDivElement; renderKey: string };

const toLngLat = (c: LatLng): [number, number] => [c.longitude, c.latitude];

// Neighborhood names are map labels from our own data (style.ts), added on every style
// load (the style is rebuilt when the system switches light and dark).
function addHoodLabels(map: maplibregl.Map, scheme: 'light' | 'dark', names: PlacesMapProps['hoodNames'], hidden: string | null) {
  if (!map.getSource('hoods')) map.addSource('hoods', { type: 'geojson', data: names as GeoJSON.FeatureCollection });
  for (const [id, [w, h]] of Object.entries(BUBBLE_SPACES)) if (!map.hasImage(id)) map.addImage(id, { width: w, height: h, data: new Uint8Array(w * h * 4) });
  for (const layer of hoodLabelLayers(scheme, hidden)) if (!map.getLayer(layer.id)) map.addLayer(layer);
}

export const PlacesMap = forwardRef<PlacesMapHandle, PlacesMapProps>(function PlacesMap(props, ref) {
  const container = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const mounted = useRef(new Map<string, Mounted>());
  const draft = useRef<maplibregl.Marker | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const schemeRef = useRef(props.palette.scheme);
  // Bumped when the camera settles, so screen-space label layout can re-run.
  const [settled, setSettled] = useState(0);

  useImperativeHandle(ref, () => ({
    flyTo(coord, opts) {
      mapRef.current?.flyTo({
        center: toLngLat(coord),
        zoom: toML(opts?.zoom ?? 16.5),
        pitch: opts?.pitch ?? 0,
        offset: [0, -(opts?.offsetY ?? 0)],
        duration: 900,
        essential: true,
      });
    },
    fitTo(coords, opts) {
      if (!mapRef.current || coords.length === 0) return;
      const b = new maplibregl.LngLatBounds(toLngLat(coords[0]), toLngLat(coords[0]));
      coords.forEach((c) => b.extend(toLngLat(c)));
      mapRef.current.fitBounds(b, { padding: { top: 140, left: 60, right: 60, bottom: (opts?.bottomInset ?? 260) + 40 }, duration: 800, maxZoom: toML(16) });
    },
    setPitch(pitch) {
      mapRef.current?.easeTo({ pitch, duration: 500 });
    },
  }));

  // Create the map once.
  useEffect(() => {
    if (!container.current) return;
    const { initialCamera, palette } = propsRef.current;
    const map = new maplibregl.Map({
      container: container.current,
      style: baseStyle(palette.scheme),
      center: toLngLat(initialCamera.center),
      zoom: toML(initialCamera.zoom),
      attributionControl: { compact: true },
      minZoom: toML(MIN_ZOOM),
      maxBounds: [
        [CITY_BOUNDS.west, CITY_BOUNDS.south],
        [CITY_BOUNDS.east, CITY_BOUNDS.north],
      ],
      dragRotate: true,
      pitchWithRotate: true,
    });
    mapRef.current = map;
    if (__DEV__) (globalThis as { __placesMap?: maplibregl.Map }).__placesMap = map; // for driving the preview in tests
    map.on('style.load', () => {
      const p = propsRef.current;
      addHoodLabels(map, p.palette.scheme, p.hoodNames, p.titleName);
    });

    const emit = () => {
      const c = map.getCenter();
      propsRef.current.onCamera({ center: { latitude: c.lat, longitude: c.lng }, zoom: fromML(map.getZoom()) });
    };
    map.on('move', emit);
    map.on('moveend', () => {
      emit();
      layoutLabels();
      setSettled((n) => n + 1);
    });
    map.on('load', emit);

    // Press-and-hold anywhere (or right-click on desktop) drops a pin there.
    let timer: ReturnType<typeof setTimeout> | null = null;
    let fired = false;
    const cancel = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    const start = (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
      if ('points' in e && e.points && e.points.length > 1) return cancel();
      cancel();
      fired = false;
      const at = e.lngLat;
      timer = setTimeout(() => {
        fired = true;
        propsRef.current.onLongPress({ latitude: at.lat, longitude: at.lng });
      }, LONG_PRESS_MS);
    };
    map.on('mousedown', start);
    map.on('touchstart', start);
    map.on('mouseup', cancel);
    map.on('touchend', cancel);
    map.on('movestart', cancel);
    map.on('contextmenu', (e: maplibregl.MapMouseEvent) => {
      cancel();
      fired = true;
      propsRef.current.onLongPress({ latitude: e.lngLat.lat, longitude: e.lngLat.lng });
    });
    map.on('click', () => {
      if (fired) {
        fired = false;
        return;
      }
      propsRef.current.onPressMap();
    });

    const markers = mounted.current;
    return () => {
      cancel();
      markers.forEach((m) => {
        m.marker.remove();
        queueMicrotask(() => m.root.unmount());
      });
      markers.clear();
      map.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Follow the system color scheme.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || schemeRef.current === props.palette.scheme) return;
    schemeRef.current = props.palette.scheme;
    map.setStyle(baseStyle(props.palette.scheme));
  }, [props.palette.scheme]);

  // Keep the neighborhood names current: darker where you've been, never the title's.
  useEffect(() => {
    const map = mapRef.current;
    const src = map?.getSource('hoods') as maplibregl.GeoJSONSource | undefined;
    src?.setData(props.hoodNames as GeoJSON.FeatureCollection);
  }, [props.hoodNames]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    for (const layer of hoodLabelLayers(props.palette.scheme, props.titleName)) {
      if (map.getLayer(layer.id) && 'filter' in layer) map.setFilter(layer.id, layer.filter ?? null);
    }
  }, [props.titleName, props.palette.scheme]);

  // Screen-space label collision (MapKit does this natively on iOS).
  const labelsShown = useRef<Set<string>>(new Set());
  function layoutLabels() {
    const map = mapRef.current;
    if (!map) return;
    const boxes = [];
    for (const e of propsRef.current.layer) {
      if (e.kind !== 'place' || !e.showLabel) continue;
      const p = map.project(toLngLat(e.coord));
      const s = markerSize(e.item, e.selected);
      const w = Math.min(MARKER_WIDTH, e.item.place.name.length * 7 + 26);
      boxes.push({ id: e.key, x: p.x - w / 2, y: p.y + s / 2 + 2, width: w, height: 16, priority: e.selected ? 999 : e.item.priority });
    }
    const c = map.getContainer();
    const next = visibleLabels(boxes, { x: c.clientWidth / 2, y: c.clientHeight / 2 });
    const changed = next.size !== labelsShown.current.size || [...next].some((k) => !labelsShown.current.has(k));
    labelsShown.current = next;
    if (changed) sync(propsRef.current.layer);
  }

  function sync(layer: LayerEntry[]) {
    const map = mapRef.current;
    if (!map) return;
    const { palette } = propsRef.current;
    const seen = new Set<string>();
    for (const entry of layer) {
      seen.add(entry.key);
      let m = mounted.current.get(entry.key);
      if (!m) {
        const el = document.createElement('div');
        el.style.cursor = 'pointer';
        el.addEventListener('mousedown', (ev) => ev.stopPropagation());
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const cur = propsRef.current.layer.find((x) => x.key === entry.key);
          if (!cur) return;
          if (cur.kind === 'bubble') propsRef.current.onPressBubble(cur.bubble);
          else propsRef.current.onPressPlace(cur.item.place.id);
        });
        const anchor = 'top-left';
        // A new tier's bubbles fade in where they stand rather than sliding in.
        if (entry.kind === 'bubble') el.style.animation = 'placesFade .28s ease-out';
        const marker = new maplibregl.Marker({ element: el, anchor }).setLngLat(toLngLat(entry.coord)).addTo(map);
        m = { marker, root: createRoot(el), el, renderKey: '' };
        mounted.current.set(entry.key, m);
      }
      m.marker.setLngLat(toLngLat(entry.coord));

      if (entry.kind === 'bubble') {
        const key = `${palette.scheme}|${entry.bubble.count}|${entry.bubble.highlightCount}|${entry.bubble.topCategories.join()}`;
        m.el.style.zIndex = '5';
        if (key !== m.renderKey) {
          m.renderKey = key;
          m.root.render(<NeighborhoodBubble bubble={entry.bubble} palette={palette} />);
          // Hang from the bottom center, exactly on the point, at every zoom: the size is
          // known, so there's nothing to measure and nothing to drift.
          const box = bubbleBox(entry.bubble.count);
          m.marker.setOffset([-box.width / 2, -box.height]);
        }
        continue;
      }
      const showLabel = entry.showLabel && labelsShown.current.has(entry.key);
      const a = markerAnchor(entry.item, entry.selected);
      const key = [
        palette.scheme,
        entry.item.role,
        entry.item.myScore,
        entry.item.theirScore,
        entry.item.rank,
        entry.item.place.name,
        showLabel,
        entry.selected,
        entry.ownerColor,
      ].join('|');
      m.el.style.opacity = String(entry.opacity);
      m.el.style.zIndex = String(entry.selected ? 1000 : Math.round(entry.item.priority));
      if (key !== m.renderKey) {
        m.renderKey = key;
        m.root.render(
          <PlaceMarker item={entry.item} palette={palette} showLabel={showLabel} selected={entry.selected} ownerColor={entry.ownerColor} />,
        );
        const s = markerSize(entry.item, entry.selected);
        m.marker.setOffset([-MARKER_WIDTH * a.x, -(s / 2)]);
      }
    }
    for (const [key, m] of mounted.current) {
      if (seen.has(key)) continue;
      m.marker.remove();
      queueMicrotask(() => m.root.unmount());
      mounted.current.delete(key);
    }
  }

  // Sync markers whenever the layer changes; re-run collision when labels change.
  useEffect(() => {
    sync(props.layer);
    layoutLabels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.layer, props.palette]);

  // Draft pin for the add flow (draggable, like Apple's "Move").
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!props.draftPin) {
      draft.current?.remove();
      draft.current = null;
      return;
    }
    if (!draft.current) {
      const el = document.createElement('div');
      el.innerHTML = `<div style="width:44px;height:44px;border-radius:22px;background:${props.palette.accent}33;display:flex;align-items:center;justify-content:center;animation:placesDrop .42s cubic-bezier(.2,1.6,.4,1)"><div style="width:20px;height:20px;border-radius:10px;background:${props.palette.accent};border:3px solid ${props.palette.halo};box-shadow:0 4px 12px ${props.palette.accent}88"></div></div>`;
      draft.current = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(toLngLat(props.draftPin)).addTo(map);
      draft.current.on('dragend', () => {
        const ll = draft.current!.getLngLat();
        propsRef.current.onDraftMoved({ latitude: ll.lat, longitude: ll.lng });
      });
    } else {
      draft.current.setLngLat(toLngLat(props.draftPin));
    }
  }, [props.draftPin, props.palette]);

  // You are here: a dot with a soft pulse.
  const me = useRef<maplibregl.Marker | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!props.myLocation) {
      me.current?.remove();
      me.current = null;
      return;
    }
    if (!me.current) {
      const el = document.createElement('div');
      el.setAttribute('aria-label', 'You are here');
      const c = props.palette.you;
      el.innerHTML = `<div style="position:relative;width:22px;height:22px"><div style="position:absolute;inset:-10px;border-radius:50%;background:${c}33;animation:placesPulse 2.4s ease-out infinite"></div><div style="position:absolute;inset:0;border-radius:50%;background:${c};border:3px solid #fff;box-shadow:0 1px 6px rgba(0,0,0,.3)"></div></div>`;
      me.current = new maplibregl.Marker({ element: el }).setLngLat(toLngLat(props.myLocation)).addTo(map);
    } else {
      me.current.setLngLat(toLngLat(props.myLocation));
    }
  }, [props.myLocation, props.palette]);

  // "What's here?" labels around the pressed spot.
  const ghosts = useRef(new Map<string, { marker: maplibregl.Marker; root: Root }>());
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const keep = new Set(props.ghosts.map((g) => g.id));
    for (const [id, g] of ghosts.current) {
      if (keep.has(id)) continue;
      g.marker.remove();
      queueMicrotask(() => g.root.unmount());
      ghosts.current.delete(id);
    }
    // Nearest names win collisions (the list is sorted by distance).
    const boxes = props.ghosts.map((poi, i) => {
      const pt = map.project(toLngLat(poi.coord));
      const w = Math.min(GHOST_WIDTH, poi.name.length * 6.5 + 10);
      const picked = poi.id === props.pickedGhostId;
      return { id: poi.id, x: pt.x - w / 2, y: pt.y + GHOST_DOT / 2, width: w, height: 15, priority: picked ? 999 : 100 - i };
    });
    const labelled = visibleLabels(boxes);
    for (const poi of props.ghosts) {
      let g = ghosts.current.get(poi.id);
      if (!g) {
        const el = document.createElement('div');
        el.style.cursor = 'pointer';
        el.style.animation = 'placesFade .3s ease-out both';
        el.addEventListener('mousedown', (ev) => ev.stopPropagation());
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          propsRef.current.onPressGhost(poi);
        });
        const marker = new maplibregl.Marker({ element: el, anchor: 'top-left', offset: [-GHOST_WIDTH / 2, -GHOST_DOT / 2] })
          .setLngLat(toLngLat(poi.coord))
          .addTo(map);
        g = { marker, root: createRoot(el) };
        ghosts.current.set(poi.id, g);
      }
      const picked = poi.id === props.pickedGhostId;
      g.marker.getElement().style.zIndex = picked ? '1500' : '900';
      g.root.render(<GhostMarker poi={poi} palette={props.palette} picked={picked} showLabel={labelled.has(poi.id)} />);
    }
  }, [props.ghosts, props.pickedGhostId, props.palette, settled]);

  return (
    // zIndex 0 gives the map its own stacking context so marker z-indexes never rise above the chrome.
    <View style={[StyleSheet.absoluteFill, { backgroundColor: props.palette.bg, zIndex: 0 }]}>
      <style>{`@keyframes placesDrop{0%{transform:translateY(-60px) scale(.6);opacity:0}100%{transform:none;opacity:1}} @keyframes placesFade{0%{opacity:0}100%{opacity:1}} @keyframes placesPulse{0%{transform:scale(.5);opacity:1}100%{transform:scale(1.6);opacity:0}}.maplibregl-ctrl-attrib{font-size:10px;opacity:.6}`}</style>
      <div ref={container} style={{ position: 'absolute', inset: 0 }} />
    </View>
  );
});
