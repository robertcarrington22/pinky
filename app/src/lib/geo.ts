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

/**
 * Below this zoom, places collapse into bubbles (boroughs, neighborhoods, then
 * micro-neighborhoods; see bubbles.ts). High enough that Alphabet City and the East
 * Village get their own bubbles before the pins take over.
 */
export const BUBBLE_ZOOM = 14.3;

/** Meters per screen point at this zoom (256-point tiles) and latitude. */
export function metersPerPoint(zoom: number, latitude: number): number {
  return (156543.03392 * Math.cos((latitude * Math.PI) / 180)) / 2 ** zoom;
}

/** Zoomed all the way out, the whole city still fills a phone: no further. */
export const MIN_ZOOM = 9.6;
/** How far the map pans: the five boroughs plus the water and the towns around them. */
export const CITY_BOUNDS = { south: 40.35, west: -74.65, north: 41.1, east: -73.35 };

/** The zoom that fits these points in a `widthPx` x `heightPx` view with `padPx` to spare. */
export function zoomToFit(coords: LatLng[], widthPx: number, heightPx: number, padPx = 60): number {
  if (coords.length < 2) return 16;
  const lats = coords.map((c) => c.latitude);
  const lngs = coords.map((c) => c.longitude);
  const y = (lat: number) => Math.log(Math.tan(Math.PI / 4 + rad(lat) / 2)); // web mercator
  const dLng = Math.max(Math.max(...lngs) - Math.min(...lngs), 1e-6);
  const dY = Math.max(y(Math.max(...lats)) - y(Math.min(...lats)), 1e-9);
  const zx = Math.log2(((widthPx - 2 * padPx) / 256) * (360 / dLng));
  const zy = Math.log2(((heightPx - 2 * padPx) / 256) * ((2 * Math.PI) / dY));
  return Math.min(zx, zy);
}

/** Middle of the box around these points. */
export function boundsCenter(coords: LatLng[]): LatLng {
  const lats = coords.map((c) => c.latitude);
  const lngs = coords.map((c) => c.longitude);
  return { latitude: (Math.min(...lats) + Math.max(...lats)) / 2, longitude: (Math.min(...lngs) + Math.max(...lngs)) / 2 };
}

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

/**
 * Where a coordinate lands on screen, in px from the top-left, for a camera looking
 * straight down (Apple/Google zoom, 256 px tiles; `bearing` in degrees, clockwise).
 * Used to lay out labels where the map can't tell us synchronously.
 */
export function toScreen(
  c: LatLng,
  camera: { center: LatLng; zoom: number; bearing?: number },
  size: { width: number; height: number },
): { x: number; y: number } {
  const scale = 256 * 2 ** camera.zoom;
  const mx = (lng: number) => ((lng + 180) / 360) * scale;
  const my = (lat: number) => ((1 - Math.log(Math.tan(Math.PI / 4 + rad(lat) / 2)) / Math.PI) / 2) * scale;
  let dx = mx(c.longitude) - mx(camera.center.longitude);
  let dy = my(c.latitude) - my(camera.center.latitude);
  const b = rad(camera.bearing ?? 0);
  if (b) [dx, dy] = [dx * Math.cos(b) + dy * Math.sin(b), -dx * Math.sin(b) + dy * Math.cos(b)];
  return { x: size.width / 2 + dx, y: size.height / 2 + dy };
}
