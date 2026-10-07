import type { LatLng } from './types.ts';

const EARTH_M = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

export function distanceM(a: LatLng, b: LatLng): number {
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.sqrt(h));
}

/** Web-mercator zoom level for a visible longitude span on a screen `widthPx` wide. */
export function zoomFromLongitudeDelta(longitudeDelta: number, widthPx = 390): number {
  return Math.log2((360 * (widthPx / 256)) / Math.max(longitudeDelta, 1e-9));
}

export function longitudeDeltaForZoom(zoom: number, widthPx = 390): number {
  return (360 * (widthPx / 256)) / 2 ** zoom;
}

/** Below this zoom, places collapse into one bubble per neighborhood. */
export const BUBBLE_ZOOM = 13.6;

export function centroid(coords: LatLng[]): LatLng {
  const n = coords.length || 1;
  return {
    latitude: coords.reduce((s, c) => s + c.latitude, 0) / n,
    longitude: coords.reduce((s, c) => s + c.longitude, 0) / n,
  };
}

export function lerp(a: LatLng, b: LatLng, t: number): LatLng {
  return {
    latitude: a.latitude + (b.latitude - a.latitude) * t,
    longitude: a.longitude + (b.longitude - a.longitude) * t,
  };
}
