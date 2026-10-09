// Native map: Apple Maps on iOS (muted, Apple's own POIs hidden so only your places
// show; Apple names the neighborhoods), Google Maps on Android with a matching muted
// style. Bubbles carry counts and icons only and float over each neighborhood.
import { forwardRef, memo, useImperativeHandle, useRef } from 'react';
import { Dimensions, Platform, StyleSheet, View } from 'react-native';
import MapView, { Marker, type Region } from 'react-native-maps';

import { applePriority } from '@/lib/score';
import { longitudeDeltaForZoom, zoomFromLongitudeDelta } from '@/lib/geo';
import type { Palette } from '@/theme';

import { GHOST_DOT, GhostMarker } from './GhostMarker';
import { BUBBLE_BOX, NeighborhoodBubble, bubbleAnchor } from './NeighborhoodBubble';
import { PlaceMarker, markerAnchor } from './PlaceMarker';
import { androidMutedStyle } from './androidStyle';
import type { LayerEntry, PlacesMapHandle, PlacesMapProps } from './types';

const SCREEN_W = Dimensions.get('window').width;

function regionFor(center: { latitude: number; longitude: number }, zoom: number): Region {
  const lngDelta = longitudeDeltaForZoom(zoom, SCREEN_W);
  return { ...center, longitudeDelta: lngDelta, latitudeDelta: lngDelta * 1.6 };
}

export const PlacesMap = forwardRef<PlacesMapHandle, PlacesMapProps>(function PlacesMap(props, ref) {
  const { palette, layer, draftPin, initialCamera } = props;
  const map = useRef<MapView>(null);
  const lastZoom = useRef(initialCamera.zoom);

  useImperativeHandle(ref, () => ({
    flyTo(coord, opts) {
      const zoom = opts?.zoom ?? 16.5;
      // Nudge the target up so it sits above the sheet.
      const latShift = (opts?.offsetY ?? 0) * (longitudeDeltaForZoom(zoom, SCREEN_W) / SCREEN_W);
      map.current?.animateCamera(
        {
          center: { latitude: coord.latitude - latShift, longitude: coord.longitude },
          pitch: opts?.pitch ?? 0,
          heading: 0,
          zoom,
          altitude: 156543 * Math.cos((coord.latitude * Math.PI) / 180) / 2 ** zoom * 1000,
        },
        { duration: 750 },
      );
    },
    fitTo(coords, opts) {
      map.current?.fitToCoordinates(coords, {
        edgePadding: { top: 140, left: 60, right: 60, bottom: (opts?.bottomInset ?? 260) + 40 },
        animated: true,
      });
    },
    setPitch(pitch) {
      map.current?.animateCamera({ pitch }, { duration: 500 });
    },
  }));

  const onRegion = (r: Region) => {
    const zoom = zoomFromLongitudeDelta(r.longitudeDelta, SCREEN_W);
    if (Math.abs(zoom - lastZoom.current) > 0.05) lastZoom.current = zoom;
    props.onCamera({ center: { latitude: r.latitude, longitude: r.longitude }, zoom: lastZoom.current });
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <MapView
        ref={map}
        style={StyleSheet.absoluteFill}
        initialRegion={regionFor(initialCamera.center, initialCamera.zoom)}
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
        onRegionChangeComplete={onRegion}
        onLongPress={(e) => props.onLongPress(e.nativeEvent.coordinate)}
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
            anchor={{ x: 0.5, y: GHOST_DOT / 2 / (GHOST_DOT + 18) }}
            onPress={() => props.onPressGhost(g)}
            displayPriority={i < 2 || g.id === props.pickedGhostId ? 'required' : 'high'}
            zIndex={g.id === props.pickedGhostId ? 1500 : 900 - i}
          >
            <GhostMarker poi={g} palette={palette} picked={g.id === props.pickedGhostId} />
          </Marker>
        ))}
        {draftPin && (
          <Marker
            coordinate={draftPin}
            draggable
            onDragEnd={(e) => props.onDraftMoved(e.nativeEvent.coordinate)}
            anchor={{ x: 0.5, y: 0.5 }}
            displayPriority="required"
          >
            <DraftPin palette={palette} />
          </Marker>
        )}
      </MapView>
    </View>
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
        anchor={bubbleAnchor(entry.bubble)}
        onPress={() => onPressBubble(entry.bubble)}
        displayPriority="required"
        style={{ width: BUBBLE_BOX }}
      >
        <NeighborhoodBubble bubble={entry.bubble} palette={palette} />
      </Marker>
    );
  }
  return (
    <Marker
      coordinate={entry.coord}
      anchor={markerAnchor(entry.item, entry.selected, entry.scale)}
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
      />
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
