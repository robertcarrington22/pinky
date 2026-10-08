import type { MergedBubble as Bubble } from '@/lib/bubbles';
import type { MapItem } from '@/lib/lens';
import type { hoodLabels } from '@/lib/neighborhoods';
import type { Poi } from '@/lib/poi';
import type { LatLng } from '@/lib/types';
import type { Palette } from '@/theme';

export type LayerPlace = {
  kind: 'place';
  key: string;
  coord: LatLng;
  item: MapItem;
  showLabel: boolean;
  selected: boolean;
  ownerColor?: string;
  opacity: number;
};

export type LayerBubble = { kind: 'bubble'; key: string; coord: LatLng; bubble: Bubble };

export type LayerEntry = LayerPlace | LayerBubble;

export type CameraState = { center: LatLng; zoom: number };

export type PlacesMapProps = {
  palette: Palette;
  layer: LayerEntry[];
  draftPin: LatLng | null;
  /** Real places around a press-and-hold, named on the map to pick from. */
  ghosts: Poi[];
  pickedGhostId: string | null;
  onPressGhost: (poi: Poi) => void;
  initialCamera: CameraState;
  /** Neighborhood names for the map's own labels (lib/neighborhoods hoodLabels). */
  hoodNames: ReturnType<typeof hoodLabels>;
  /** The name the title shows: the map doesn't print it again. */
  titleName: string | null;
  /** Where you are, once you've allowed location (never before: the map mustn't prompt on its own). */
  myLocation: LatLng | null;
  onLongPress: (coord: LatLng) => void;
  onPressPlace: (placeId: string) => void;
  onPressBubble: (bubble: Bubble) => void;
  onPressMap: () => void;
  onCamera: (camera: CameraState) => void;
  onDraftMoved: (coord: LatLng) => void;
};

export type PlacesMapHandle = {
  flyTo: (coord: LatLng, opts?: { zoom?: number; pitch?: number; offsetY?: number }) => void;
  fitTo: (coords: LatLng[], opts?: { bottomInset?: number }) => void;
  setPitch: (pitch: number) => void;
};
