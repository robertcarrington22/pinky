// The map on iPhone and Android: MapLibre Native with Places' own style (style.ts), the
// same style and neighborhood names as the web map. Markers are React Native views
// hung at exact pixel offsets (their sizes are known), so they never drift as you zoom.
import { Camera, GeoJSONSource, Images, Layer, Map, Marker, NativeUserLocation, type CameraRef, type ViewStateChangeEvent } from '@maplibre/maplibre-react-native';
import { forwardRef, memo, useImperativeHandle, useMemo, useRef, useState } from 'react';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { StyleSheet, View, useWindowDimensions, type NativeSyntheticEvent } from 'react-native';

import { CITY_BOUNDS, MIN_ZOOM, toScreen } from '@/lib/geo';
import { visibleLabels } from '@/lib/labels';
import type { LatLng } from '@/lib/types';
import type { Palette } from '@/theme';

import { ExpoGoMap } from './ExpoGoMap';
import { GHOST_DOT, GHOST_WIDTH, GhostMarker } from './GhostMarker';
import { NeighborhoodBubble, bubbleBox } from './NeighborhoodBubble';
import { MARKER_WIDTH, PlaceMarker, markerSize } from './PlaceMarker';
import { BUBBLE_SPACES, baseStyle, hoodLabelLayers } from './style';
import type { LayerEntry, PlacesMapHandle, PlacesMapProps } from './types';

// MapLibre uses 512 px tiles; the rest of the app speaks Apple/Google (256 px) zoom.
const toML = (z: number) => z - 1;
const fromML = (z: number) => z + 1;
const lngLat = (c: LatLng): [number, number] => [c.longitude, c.latitude];

const SPACE_IMAGES = {
  'bubble-space-s': require('../../../assets/bubble-space-s.png'),
  'bubble-space-m': require('../../../assets/bubble-space-m.png'),
  'bubble-space-l': require('../../../assets/bubble-space-l.png'),
} satisfies Record<keyof typeof BUBBLE_SPACES, number>;

type View3 = { center: LatLng; zoom: number; bearing: number };

// Expo Go can't load MapLibre's native code; there, fall back to the platform map.
const IN_EXPO_GO = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

export const PlacesMap = forwardRef<PlacesMapHandle, PlacesMapProps>(function PlacesMap(props, ref) {
  return IN_EXPO_GO ? <ExpoGoMap {...props} ref={ref} /> : <MapLibreMap {...props} ref={ref} />;
});

const MapLibreMap = forwardRef<PlacesMapHandle, PlacesMapProps>(function MapLibreMap(props, ref) {
  const { palette, layer, draftPin, initialCamera } = props;
  const camera = useRef<CameraRef>(null);
  const size = useWindowDimensions();
  const style = useMemo(() => baseStyle(palette.scheme), [palette.scheme]);
  const hoodLayers = useMemo(() => hoodLabelLayers(palette.scheme, props.titleName), [palette.scheme, props.titleName]);
  // Where the camera settled: place and ghost names are laid out against it.
  const [settled, setSettled] = useState<View3>({ center: initialCamera.center, zoom: initialCamera.zoom, bearing: 0 });

  useImperativeHandle(ref, () => ({
    flyTo(coord, opts) {
      // offsetY lifts the target above the sheet: pad the bottom by twice that.
      camera.current?.flyTo({
        center: lngLat(coord),
        zoom: toML(opts?.zoom ?? 16.5),
        pitch: opts?.pitch ?? 0,
        bearing: 0,
        padding: { bottom: Math.max(0, (opts?.offsetY ?? 0) * 2) },
        duration: 900,
      });
    },
    fitTo(coords, opts) {
      if (!coords.length) return;
      const lats = coords.map((c) => c.latitude);
      const lngs = coords.map((c) => c.longitude);
      camera.current?.fitBounds([Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)], {
        padding: { top: 140, left: 60, right: 60, bottom: (opts?.bottomInset ?? 260) + 40 },
        duration: 800,
      });
    },
    setPitch(pitch) {
      camera.current?.setStop({ pitch, duration: 500 }).catch(() => undefined);
    },
  }));

  const toView = (e: NativeSyntheticEvent<ViewStateChangeEvent>): View3 => ({
    center: { latitude: e.nativeEvent.center[1], longitude: e.nativeEvent.center[0] },
    zoom: fromML(e.nativeEvent.zoom),
    bearing: e.nativeEvent.bearing,
  });

  // Place names that fit (the selected and shared ones first), like map labels do.
  const labelled = useMemo(() => {
    const boxes = [];
    for (const e of layer) {
      if (e.kind !== 'place' || !e.showLabel) continue;
      const p = toScreen(e.coord, settled, size);
      const s = markerSize(e.item, e.selected);
      const w = Math.min(MARKER_WIDTH, e.item.place.name.length * 7 + 26);
      boxes.push({ id: e.key, x: p.x - w / 2, y: p.y + s / 2 + 2, width: w, height: 16, priority: e.selected ? 999 : e.item.priority });
    }
    return visibleLabels(boxes, { x: size.width / 2, y: size.height / 2 });
  }, [layer, settled, size]);

  const ghostLabels = useMemo(() => {
    const boxes = props.ghosts.map((poi, i) => {
      const p = toScreen(poi.coord, settled, size);
      const w = Math.min(GHOST_WIDTH, poi.name.length * 6.5 + 10);
      return { id: poi.id, x: p.x - w / 2, y: p.y + GHOST_DOT / 2, width: w, height: 15, priority: poi.id === props.pickedGhostId ? 999 : 100 - i };
    });
    return visibleLabels(boxes);
  }, [props.ghosts, props.pickedGhostId, settled, size]);

  // Higher priority draws later, on top.
  const ordered = useMemo(() => [...layer].reverse(), [layer]);

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: palette.bg }]}>
      <Map
        style={StyleSheet.absoluteFill}
        mapStyle={style as unknown as React.ComponentProps<typeof Map>['mapStyle']}
        logo={false}
        compass={false}
        scaleBar={false}
        attribution
        attributionPosition={{ bottom: 8, right: 8 }}
        onRegionIsChanging={(e) => props.onCamera(toView(e))}
        onRegionDidChange={(e) => {
          const v = toView(e);
          props.onCamera(v);
          setSettled(v);
        }}
        onLongPress={(e) => props.onLongPress({ latitude: e.nativeEvent.lngLat[1], longitude: e.nativeEvent.lngLat[0] })}
        onPress={() => props.onPressMap()}
      >
        <Camera
          ref={camera}
          initialViewState={{ center: lngLat(initialCamera.center), zoom: toML(initialCamera.zoom) }}
          minZoom={toML(MIN_ZOOM)}
          maxBounds={[CITY_BOUNDS.west, CITY_BOUNDS.south, CITY_BOUNDS.east, CITY_BOUNDS.north]}
        />
        <Images images={SPACE_IMAGES} />
        <GeoJSONSource id="hoods" data={props.hoodNames as GeoJSON.FeatureCollection}>
          {hoodLayers.map((spec) => (
            <Layer key={spec.id} {...(spec as React.ComponentProps<typeof Layer>)} />
          ))}
        </GeoJSONSource>
        {props.myLocation != null && <NativeUserLocation />}

        {ordered.map((entry) => (
          <LayerMarker
            key={entry.key}
            entry={entry}
            palette={palette}
            showLabel={entry.kind === 'place' && entry.showLabel && labelled.has(entry.key)}
            onPressPlace={props.onPressPlace}
            onPressBubble={props.onPressBubble}
          />
        ))}
        {props.ghosts.map((g) => (
          <Marker key={`g:${g.id}`} id={`g:${g.id}`} lngLat={lngLat(g.coord)} anchor="top-left" offset={[-GHOST_WIDTH / 2, -GHOST_DOT / 2]} onPress={() => props.onPressGhost(g)}>
            <View>
              <GhostMarker poi={g} palette={palette} picked={g.id === props.pickedGhostId} showLabel={ghostLabels.has(g.id)} />
            </View>
          </Marker>
        ))}
        {draftPin && (
          <Marker id="draft" lngLat={lngLat(draftPin)} anchor="center">
            <DraftPin palette={palette} />
          </Marker>
        )}
      </Map>
    </View>
  );
});

const LayerMarker = memo(function LayerMarker({
  entry,
  palette,
  showLabel,
  onPressPlace,
  onPressBubble,
}: {
  entry: LayerEntry;
  palette: Palette;
  showLabel: boolean;
  onPressPlace: (id: string) => void;
  onPressBubble: PlacesMapProps['onPressBubble'];
}) {
  if (entry.kind === 'bubble') {
    const box = bubbleBox(entry.bubble.count);
    return (
      <Marker id={entry.key} lngLat={lngLat(entry.coord)} anchor="top-left" offset={[-box.width / 2, -box.height]} onPress={() => onPressBubble(entry.bubble)}>
        <View>
          <NeighborhoodBubble bubble={entry.bubble} palette={palette} />
        </View>
      </Marker>
    );
  }
  const s = markerSize(entry.item, entry.selected);
  return (
    <Marker
      id={entry.key}
      lngLat={lngLat(entry.coord)}
      anchor="top-left"
      offset={[-MARKER_WIDTH / 2, -s / 2]}
      selected={entry.selected}
      onPress={() => onPressPlace(entry.item.place.id)}
    >
      <View style={{ opacity: entry.opacity }}>
        <PlaceMarker item={entry.item} palette={palette} showLabel={showLabel} selected={entry.selected} ownerColor={entry.ownerColor} />
      </View>
    </Marker>
  );
});

function DraftPin({ palette }: { palette: Palette }) {
  return (
    <View style={[styles.draftHalo, { backgroundColor: palette.accent + '33' }]}>
      <View style={[styles.draftDot, { backgroundColor: palette.accent, borderColor: palette.halo }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  draftHalo: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  draftDot: { width: 20, height: 20, borderRadius: 10, borderWidth: 3 },
});
