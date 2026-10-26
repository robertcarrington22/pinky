// Native map: Apple Maps on iOS (muted, Apple's own POIs hidden so only your places
// show; Apple names the neighborhoods), Google Maps on Android with a matching muted
// style. Bubbles carry counts and icons only and float over each neighborhood.
import { forwardRef, memo, useImperativeHandle, useRef } from 'react';
import { Dimensions, Platform, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import MapView, { Marker, type Region } from 'react-native-maps';

import { applePriority } from '@/lib/score';
import { longitudeDeltaForZoom, zoomFromLongitudeDelta } from '@/lib/geo';
import type { Palette } from '@/theme';

import { GhostMarker } from './GhostMarker';
import { BUBBLE_BOX, NeighborhoodBubble, bubbleBox } from './NeighborhoodBubble';
import { PlaceMarker } from './PlaceMarker';
import { androidMutedStyle } from './androidStyle';
import type { LayerEntry, PlacesMapHandle, PlacesMapProps } from './types';

const SCREEN_W = Dimensions.get('window').width;
const RAD = Math.PI / 180;
// Ghost dots: the dot over an 18 pt label; Apple Maps centers the view, so shift down half the label.
/** Every marker view is built with its point at the exact center (`centered`), so one anchor fits all. */
const CENTER = { x: 0.5, y: 0.5 };
/** Room above the point for the biggest bubble (count ~400); bigger ones just overflow upward. */
const BUBBLE_CANVAS = bubbleBox(400).height;
/** How long a press-and-hold takes, and how far the finger may drift (pt) before it's a pan. */
const HOLD_MS = 450;
const HOLD_SLOP = 10;

function regionFor(center: { latitude: number; longitude: number }, zoom: number): Region {
  const lngDelta = longitudeDeltaForZoom(zoom, SCREEN_W);
  return { ...center, longitudeDelta: lngDelta, latitudeDelta: lngDelta * 1.6 };
}

export const PlacesMap = forwardRef<PlacesMapHandle, PlacesMapProps>(function PlacesMap(props, ref) {
  const { palette, layer, draftPin, initialCamera } = props;
  const map = useRef<MapView>(null);
  const lastZoom = useRef(initialCamera.zoom);
  // Apple Maps reports altitude, not zoom, and a tilted camera's region spans the horizon, so
  // zoom from the region is only right when the map is flat. `k` ties the two together:
  // zoom = k - log2(distance from camera to center), learned from flat frames.
  const k = useRef<number | null>(null);
  const pitch = useRef(0);
  // Apple Maps drops camera moves sent before it's ready (the first "open on you" among them),
  // so the latest one waits here and runs on onMapReady.
  const ready = useRef(false);
  const pending = useRef<(() => void) | null>(null);

  const flyTo: PlacesMapHandle['flyTo'] = (coord, opts) => {
    if (!ready.current) {
      pending.current = () => flyTo(coord, opts);
      return;
    }
    const zoom = opts?.zoom ?? 16.5;
    const tilt = opts?.pitch ?? 0;
    // Nudge the target up so it sits above the sheet (degrees of latitude per point).
    const latShift = (opts?.offsetY ?? 0) * (longitudeDeltaForZoom(zoom, SCREEN_W) / SCREEN_W) * Math.cos(coord.latitude * RAD);
    // Apple Maps flies by altitude: the camera distance for this zoom, raised for the tilt.
    const distance = k.current !== null ? 2 ** (k.current - zoom) : (156543 * Math.cos(coord.latitude * RAD) * Dimensions.get('window').height) / 2 ** zoom;
    pitch.current = tilt;
    lastZoom.current = zoom;
    map.current?.animateCamera(
      {
        center: { latitude: coord.latitude - latShift, longitude: coord.longitude },
        pitch: tilt,
        heading: 0,
        zoom,
        altitude: distance * Math.cos(tilt * RAD),
      },
      { duration: 750 },
    );
  };

  const fitTo: PlacesMapHandle['fitTo'] = (coords, opts) => {
    // One place: fly to it rather than letting the map zoom all the way in.
    if (coords.length === 1) return flyTo(coords[0], { zoom: 16 });
    if (coords.length === 0) return;
    if (!ready.current) {
      pending.current = () => fitTo(coords, opts);
      return;
    }
    map.current?.fitToCoordinates(coords, {
      edgePadding: { top: 140, left: 60, right: 60, bottom: (opts?.bottomInset ?? 260) + 40 },
      animated: true,
    });
  };

  useImperativeHandle(ref, () => ({
    flyTo,
    fitTo,
    setPitch(p) {
      pitch.current = p;
      map.current?.animateCamera({ pitch: p }, { duration: 500 });
    },
  }));

  const report = (r: Region, zoom: number) => {
    if (Math.abs(zoom - lastZoom.current) > 0.05) lastZoom.current = zoom;
    props.onCamera({ center: { latitude: r.latitude, longitude: r.longitude }, zoom: lastZoom.current });
  };
  // While moving: the region is enough when flat; tilted, hold the zoom until the camera settles.
  const onRegion = (r: Region) => report(r, pitch.current > 1 ? lastZoom.current : zoomFromLongitudeDelta(r.longitudeDelta, SCREEN_W));
  // Settled: ask the camera. Google gives zoom; Apple gives altitude, read through `k`.
  const onRegionDone = (r: Region) => {
    const fromRegion = zoomFromLongitudeDelta(r.longitudeDelta, SCREEN_W);
    map.current
      ?.getCamera()
      .then((cam) => {
        pitch.current = cam.pitch ?? 0;
        if (typeof cam.zoom === 'number' && Platform.OS === 'android') return report(r, cam.zoom);
        if (!cam.altitude) return report(r, fromRegion);
        const distance = cam.altitude / Math.max(0.2, Math.cos(pitch.current * RAD));
        if (pitch.current <= 1) {
          k.current = fromRegion + Math.log2(distance);
          return report(r, fromRegion);
        }
        report(r, k.current !== null ? k.current - Math.log2(distance) : lastZoom.current);
      })
      .catch(() => report(r, fromRegion));
  };

  // Press and hold anywhere, at any zoom (Robert, Oct 26, 2026: it didn't work zoomed out). Zoomed
  // out, bubbles and pins cover the map, and a press on a marker's box never reached the map's own
  // long press. This one sits over the whole map, markers included. While a pin is down, its own
  // drag (also a hold) wins, and the map's long press moves it as before.
  const hasDraft = !!draftPin;
  const onHold = (x: number, y: number) => {
    map.current
      ?.coordinateForPoint({ x, y })
      .then((c) => c && props.onLongPress(c))
      .catch(() => undefined);
  };
  const hold = Gesture.LongPress()
    .enabled(!hasDraft)
    .minDuration(HOLD_MS)
    .maxDistance(HOLD_SLOP)
    .runOnJS(true)
    // A gesture handler, run on the touch, not during render (the linter can't tell).
    // eslint-disable-next-line react-hooks/refs
    .onStart((e) => onHold(e.x, e.y));

  return (
    <GestureDetector gesture={hold}>
      <View style={StyleSheet.absoluteFill} collapsable={false}>
        <MapView
          ref={map}
          style={StyleSheet.absoluteFill}
          initialRegion={regionFor(initialCamera.center, initialCamera.zoom)}
          onMapReady={() => {
            ready.current = true;
            const run = pending.current;
            pending.current = null;
            run?.();
          }}
          mapType={Platform.OS === 'ios' ? 'mutedStandard' : 'standard'}
          customMapStyle={Platform.OS === 'android' ? androidMutedStyle(palette.scheme) : undefined}
          userInterfaceStyle={palette.scheme}
          showsPointsOfInterests={false}
          showsUserLocation={props.myLocation != null}
          showsMyLocationButton={false}
          showsCompass={false}
          showsScale={false}
          showsBuildings
          pitchEnabled
          rotateEnabled
          toolbarEnabled={false}
          onRegionChange={onRegion}
          onRegionChangeComplete={onRegionDone}
          onLongPress={hasDraft ? (e) => props.onLongPress(e.nativeEvent.coordinate) : undefined}
          onPress={(e) => {
            if (e.nativeEvent.action !== 'marker-press') props.onPressMap();
          }}
        >
          {layer.map((entry) => (
            <LayerMarker key={entry.key} entry={entry} palette={palette} onPressPlace={props.onPressPlace} onPressBubble={props.onPressBubble} />
          ))}
          {props.ghosts.map((g, i) => (
            <Marker
              key={`g:${g.id}`}
              coordinate={g.coord}
              anchor={CENTER}
              onPress={() => props.onPressGhost(g)}
              displayPriority={i < 2 || g.id === props.pickedGhostId ? 'required' : 'high'}
              zIndex={g.id === props.pickedGhostId ? 1500 : 900 - i}
            >
              <GhostMarker poi={g} palette={palette} picked={g.id === props.pickedGhostId} centered />
            </Marker>
          ))}
          {draftPin && (
            <Marker
              coordinate={draftPin}
              draggable
              onDragEnd={(e) => props.onDraftMoved(e.nativeEvent.coordinate)}
              anchor={CENTER}
              displayPriority="required"
              zIndex={2000}
            >
              <DraftPin palette={palette} />
            </Marker>
          )}
        </MapView>
      </View>
    </GestureDetector>
  );
});

const LayerMarker = memo(function LayerMarker({
  entry,
  palette,
  onPressPlace,
  onPressBubble,
}: {
  entry: LayerEntry;
  palette: Palette;
  onPressPlace: (id: string) => void;
  onPressBubble: PlacesMapProps['onPressBubble'];
}) {
  if (entry.kind === 'bubble') {
    return (
      <Marker
        coordinate={entry.coord}
        anchor={CENTER}
        onPress={() => onPressBubble(entry.bubble)}
        displayPriority="required"
        style={{ width: BUBBLE_BOX }}
      >
        {/* The bubble floats over its point (the neighborhood name Apple draws). One constant-size,
            never-flattened canvas for every bubble, with the point at its center, so Apple Maps
            keeps it on its spot at every zoom (react-native-maps #5965). */}
        <View style={{ width: BUBBLE_BOX, height: BUBBLE_CANVAS * 2, paddingTop: BUBBLE_CANVAS - bubbleBox(entry.bubble.count).height }} collapsable={false}>
          <NeighborhoodBubble bubble={entry.bubble} palette={palette} />
        </View>
      </Marker>
    );
  }
  return (
    <Marker
      coordinate={entry.coord}
      anchor={CENTER}
      onPress={() => onPressPlace(entry.item.place.id)}
      displayPriority={entry.item.role === 'context' ? 'low' : applePriority(Math.max(entry.item.priority, 75))}
      opacity={entry.opacity}
      zIndex={entry.selected ? 1000 : Math.round(entry.item.priority)}
    >
      <PlaceMarker
        item={entry.item}
        palette={palette}
        showLabel={entry.showLabel}
        selected={entry.selected}
        ownerColor={entry.ownerColor}
        scale={entry.scale}
        centered
      />
    </Marker>
  );
});

function DraftPin({ palette }: { palette: Palette }) {
  return (
    <View style={[styles.draftHalo, { backgroundColor: palette.accent + '33' }]} collapsable={false}>
      <View style={[styles.draftDot, { backgroundColor: palette.accent, borderColor: palette.halo }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  draftHalo: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  draftDot: { width: 20, height: 20, borderRadius: 10, borderWidth: 3 },
});
