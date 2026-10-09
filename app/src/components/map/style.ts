// The web preview's map style: a stand-in for Apple Maps, which the app uses on iPhone,
// with Apple's palette (warm gray land, clear blue water, green parks, white streets,
// yellow highways) and neighborhood names in gray tracked caps, as Apple sets them.
//
// Base map: OpenFreeMap vector tiles (OpenMapTiles schema, © OpenStreetMap contributors).
//
// Zooms here are MapLibre's (512 px tiles): Apple/Google zoom minus one.
import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';

export const GLYPHS = `${process.env.EXPO_PUBLIC_SUPABASE_URL}/storage/v1/object/public/map/glyphs/{fontstack}/{range}.pbf`;
const TILES = 'https://tiles.openfreemap.org/planet';

type Scheme = 'light' | 'dark';

// Apple Maps' palette (light and dark), so the web preview looks like the phone.
const COLORS = {
  light: {
    land: '#F6F4F0',
    landAlt: '#F0EEEA', // commercial, industrial
    park: '#C6E6B3',
    parkDeep: '#B8DEA2', // woods
    cemetery: '#D4E6C8',
    sand: '#F4EBCB',
    water: '#A6D3F6',
    waterLabel: '#3F87C4',
    parkLabel: '#4D8A3E',
    building: '#ECE9E4',
    buildingEdge: '#E0DCD6',
    building3d: '#EEEBE6',
    road: '#FFFFFF',
    roadCase: '#E4E1DB',
    major: '#FFFFFF',
    majorCase: '#DAD6CE',
    highway: '#FCD879',
    highwayCase: '#EDB84F',
    rail: '#D9D6D0',
    path: '#E4E1DB',
    roadLabel: '#6E6E73',
    town: '#5E5E63',
    borough: '#4A4A4F',
    hood: '#8E8E93',
    hoodBeen: '#3A3A3C',
    halo: '#F6F4F0',
  },
  dark: {
    land: '#242426',
    landAlt: '#28282A',
    park: '#22382A',
    parkDeep: '#203426',
    cemetery: '#253328',
    sand: '#353228',
    water: '#1F3A56',
    waterLabel: '#6EA6D6',
    parkLabel: '#7BB06C',
    building: '#2E2E31',
    buildingEdge: '#38383B',
    building3d: '#323235',
    road: '#3E3E42',
    roadCase: '#2C2C2F',
    major: '#4A4A4E',
    majorCase: '#2F2F32',
    highway: '#8A6D35',
    highwayCase: '#5E4A25',
    rail: '#3A3A3D',
    path: '#38383B',
    roadLabel: '#A1A1A6',
    town: '#B0B0B5',
    borough: '#C7C7CC',
    hood: '#8E8E93',
    hoodBeen: '#E5E5EA',
    halo: '#242426',
  },
} as const;

const NAME: ExpressionSpecification = ['coalesce', ['get', 'name:en'], ['get', 'name']];
const FONT = {
  medium: ['InstrumentSans-Medium'],
  semibold: ['InstrumentSans-SemiBold'],
  bold: ['InstrumentSans-Bold'],
  italic: ['InstrumentSans-Italic'],
};

/** Width that doubles roughly every zoom, from `a` px at z10 to `b` px at z18. */
const width = (a: number, b: number): ExpressionSpecification => ['interpolate', ['exponential', 1.6], ['zoom'], 10, a, 18, b];

export function baseStyle(scheme: Scheme): StyleSpecification {
  const c = COLORS[scheme];
  const roads = (filter: ExpressionSpecification) => ['all', ['!=', ['get', 'brunnel'], 'tunnel'], filter] as ExpressionSpecification;
  const cls = (...names: string[]): ExpressionSpecification => ['match', ['get', 'class'], names, true, false];
  const layers: LayerSpecification[] = [
    { id: 'land', type: 'background', paint: { 'background-color': c.land } },
    { id: 'landuse-busy', type: 'fill', source: 'omt', 'source-layer': 'landuse', filter: cls('commercial', 'industrial', 'retail', 'railway'), paint: { 'fill-color': c.landAlt } },
    { id: 'landuse-cemetery', type: 'fill', source: 'omt', 'source-layer': 'landuse', filter: cls('cemetery'), paint: { 'fill-color': c.cemetery } },
    { id: 'landcover-sand', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: cls('sand'), paint: { 'fill-color': c.sand } },
    { id: 'landcover-green', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: cls('grass', 'wood', 'wetland', 'farmland'), paint: { 'fill-color': ['match', ['get', 'class'], 'wood', c.parkDeep, c.park] } },
    { id: 'landuse-green', type: 'fill', source: 'omt', 'source-layer': 'landuse', filter: cls('park', 'pitch', 'playground', 'garden', 'golf_course', 'zoo'), paint: { 'fill-color': c.park } },
    { id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park', paint: { 'fill-color': c.park } },
    { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': c.water } },
    { id: 'waterway', type: 'line', source: 'omt', 'source-layer': 'waterway', paint: { 'line-color': c.water, 'line-width': width(0.6, 3) } },
    {
      id: 'building',
      type: 'fill',
      source: 'omt',
      'source-layer': 'building',
      minzoom: 13.5,
      paint: { 'fill-color': c.building, 'fill-outline-color': c.buildingEdge, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, 0, 14.5, 1] },
    },
    // Tunnels: a whisper.
    { id: 'tunnel', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: ['all', ['==', ['get', 'brunnel'], 'tunnel'], cls('motorway', 'trunk', 'primary', 'secondary')], paint: { 'line-color': c.roadCase, 'line-width': width(0.5, 6), 'line-dasharray': [2, 2] } },
    { id: 'path', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 15, filter: cls('path', 'track'), paint: { 'line-color': c.path, 'line-width': width(0.5, 2), 'line-dasharray': [2, 1.5] } },
    { id: 'rail', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 12, filter: roads(cls('rail', 'transit')), paint: { 'line-color': c.rail, 'line-width': width(0.4, 2) } },
    // Casings under fills, minor to major, so bigger roads sit on top.
    { id: 'minor-case', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 12.5, filter: roads(cls('minor', 'service')), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.roadCase, 'line-width': width(0.8, 16) } },
    { id: 'minor', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 12.5, filter: roads(cls('minor', 'service')), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.road, 'line-width': width(0.4, 13) } },
    { id: 'major-case', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: roads(cls('primary', 'secondary', 'tertiary')), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.majorCase, 'line-width': width(1, 22) } },
    { id: 'major', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: roads(cls('primary', 'secondary', 'tertiary')), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.major, 'line-width': width(0.6, 18) } },
    { id: 'highway-case', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: roads(cls('motorway', 'trunk')), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.highwayCase, 'line-width': width(1.4, 24) } },
    { id: 'highway', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: roads(cls('motorway', 'trunk')), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.highway, 'line-width': width(0.9, 20) } },
    // Tilt the map close in and the city stands up, softly.
    {
      id: 'building-3d',
      type: 'fill-extrusion',
      source: 'omt',
      'source-layer': 'building',
      minzoom: 15.5,
      paint: {
        'fill-extrusion-color': c.building3d,
        // Rise in gently as you zoom in, so the city doesn't jump up at one zoom.
        'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 15.5, 0, 16.5, ['get', 'render_height']],
        'fill-extrusion-base': ['get', 'render_min_height'],
        'fill-extrusion-opacity': 0.35,
        'fill-extrusion-vertical-gradient': true,
      },
    },
    // Labels.
    // Water names in blue, following the river where they can.
    ...(['point', 'line'] as const).map(
      (placement): LayerSpecification => ({
        id: `water-label-${placement}`,
        type: 'symbol',
        source: 'omt',
        'source-layer': 'water_name',
        filter: ['match', ['geometry-type'], ['LineString', 'MultiLineString'], placement === 'line', placement === 'point'],
        layout: {
          'text-field': NAME,
          'text-font': FONT.medium,
          'text-size': ['interpolate', ['linear'], ['zoom'], 10, 11, 15, 14],
          'text-letter-spacing': 0.04,
          'symbol-placement': placement,
        },
        paint: { 'text-color': c.waterLabel, 'text-halo-color': c.water, 'text-halo-width': 1 },
      }),
    ),
    {
      id: 'park-label',
      type: 'symbol',
      source: 'omt',
      'source-layer': 'poi',
      minzoom: 13,
      filter: ['all', ['==', ['get', 'class'], 'park'], ['<=', ['get', 'rank'], 20]],
      layout: { 'text-field': NAME, 'text-font': FONT.medium, 'text-size': 11.5, 'text-max-width': 7, 'text-padding': 6 },
      paint: { 'text-color': c.parkLabel, 'text-halo-color': c.park, 'text-halo-width': 1 },
    },
    {
      id: 'road-label',
      type: 'symbol',
      source: 'omt',
      'source-layer': 'transportation_name',
      minzoom: 13,
      filter: cls('motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor'),
      layout: {
        'text-field': NAME,
        'text-font': FONT.medium,
        'text-size': ['interpolate', ['linear'], ['zoom'], 13, 10, 17, 12.5],
        'symbol-placement': 'line',
        'text-letter-spacing': 0.02,
        'text-padding': 8,
      },
      paint: { 'text-color': c.roadLabel, 'text-halo-color': c.halo, 'text-halo-width': 1.4 },
    },
    // Neighborhood names, the base map's own, quiet tracked caps (on iPhone Apple names them).
    {
      id: 'neighborhood-label',
      type: 'symbol',
      source: 'omt',
      'source-layer': 'place',
      minzoom: 10.5,
      filter: cls('suburb', 'quarter', 'neighbourhood'),
      layout: {
        'text-field': NAME,
        'text-font': FONT.semibold,
        'text-transform': 'uppercase',
        'text-size': ['interpolate', ['linear'], ['zoom'], 11, 10.5, 15, 12.5],
        'text-letter-spacing': 0.18,
        'text-max-width': 7,
        'text-padding': 3,
      },
      paint: { 'text-color': c.hood, 'text-halo-color': c.halo, 'text-halo-width': 1.4 },
    },
    // Towns across the river (Hoboken, Jersey City). "New York" itself is the title.
    {
      id: 'town-label',
      type: 'symbol',
      source: 'omt',
      'source-layer': 'place',
      maxzoom: 14,
      filter: ['all', cls('city', 'town'), ['!=', ['get', 'name'], 'New York']],
      layout: { 'text-field': NAME, 'text-font': FONT.semibold, 'text-size': ['interpolate', ['linear'], ['zoom'], 8, 12, 13, 15] },
      paint: { 'text-color': c.town, 'text-halo-color': c.halo, 'text-halo-width': 1.5 },
    },
  ];
  return {
    version: 8,
    name: `Places ${scheme}`,
    glyphs: GLYPHS,
    sources: { omt: { type: 'vector', url: TILES, attribution: '<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' } },
    layers,
  };
}
