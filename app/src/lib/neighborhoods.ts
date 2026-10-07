// Mock-mode neighborhood lookup: nearest named centroid.
// Production assigns neighborhoods in Postgres from NYC 2020 NTA polygons
// (`places_set_neighborhood` trigger). This list only needs to be good enough
// for fixtures and the live title while panning offline.

import { distanceM } from './geo.ts';
import type { LatLng, Neighborhood } from './types.ts';

type Row = [id: string, name: string, borough: Neighborhood['borough'], lat: number, lng: number];

const ROWS: Row[] = [
  ['les', 'Lower East Side', 'Manhattan', 40.7183, -73.9878],
  ['ev', 'East Village', 'Manhattan', 40.7268, -73.9838],
  ['wv', 'West Village', 'Manhattan', 40.7342, -74.0045],
  ['gv', 'Greenwich Village', 'Manhattan', 40.7308, -73.9985],
  ['soho', 'SoHo', 'Manhattan', 40.7233, -74.0015],
  ['nolita', 'Nolita', 'Manhattan', 40.7222, -73.9953],
  ['chinatown', 'Chinatown', 'Manhattan', 40.7152, -73.9972],
  ['tribeca', 'Tribeca', 'Manhattan', 40.7172, -74.0089],
  ['fidi', 'Financial District', 'Manhattan', 40.7068, -74.0098],
  ['bpc', 'Battery Park City', 'Manhattan', 40.7115, -74.0162],
  ['chelsea', 'Chelsea', 'Manhattan', 40.7465, -74.0014],
  ['meatpacking', 'Meatpacking', 'Manhattan', 40.7404, -74.0072],
  ['flatiron', 'Flatiron', 'Manhattan', 40.7411, -73.9897],
  ['gramercy', 'Gramercy', 'Manhattan', 40.7368, -73.9845],
  ['murrayhill', 'Murray Hill', 'Manhattan', 40.7479, -73.9785],
  ['midtown', 'Midtown', 'Manhattan', 40.7564, -73.9840],
  ['hk', "Hell's Kitchen", 'Manhattan', 40.7638, -73.9918],
  ['lincolnsq', 'Lincoln Square', 'Manhattan', 40.7740, -73.9850],
  ['uws', 'Upper West Side', 'Manhattan', 40.7870, -73.9754],
  ['ues', 'Upper East Side', 'Manhattan', 40.7736, -73.9566],
  ['centralpark', 'Central Park', 'Manhattan', 40.7812, -73.9665],
  ['harlem', 'Harlem', 'Manhattan', 40.8089, -73.9482],
  ['wahi', 'Washington Heights', 'Manhattan', 40.8417, -73.9394],
  ['wburg', 'Williamsburg', 'Brooklyn', 40.7142, -73.9585],
  ['ewburg', 'East Williamsburg', 'Brooklyn', 40.7131, -73.9370],
  ['gpoint', 'Greenpoint', 'Brooklyn', 40.7302, -73.9540],
  ['bushwick', 'Bushwick', 'Brooklyn', 40.7020, -73.9235],
  ['dumbo', 'DUMBO', 'Brooklyn', 40.7033, -73.9889],
  ['bkheights', 'Brooklyn Heights', 'Brooklyn', 40.6959, -73.9951],
  ['carroll', 'Carroll Gardens', 'Brooklyn', 40.6795, -73.9991],
  ['cobble', 'Cobble Hill', 'Brooklyn', 40.6866, -73.9962],
  ['redhook', 'Red Hook', 'Brooklyn', 40.6756, -74.0110],
  ['parkslope', 'Park Slope', 'Brooklyn', 40.6710, -73.9814],
  ['prospectpark', 'Prospect Park', 'Brooklyn', 40.6602, -73.9690],
  ['prospecth', 'Prospect Heights', 'Brooklyn', 40.6775, -73.9668],
  ['crownh', 'Crown Heights', 'Brooklyn', 40.6694, -73.9442],
  ['ftgreene', 'Fort Greene', 'Brooklyn', 40.6892, -73.9742],
  ['clintonhill', 'Clinton Hill', 'Brooklyn', 40.6884, -73.9645],
  ['bedstuy', 'Bed-Stuy', 'Brooklyn', 40.6872, -73.9418],
  ['sunsetpark', 'Sunset Park', 'Brooklyn', 40.6455, -74.0104],
  ['midwood', 'Midwood', 'Brooklyn', 40.6204, -73.9600],
  ['ridgewood', 'Ridgewood', 'Queens', 40.7043, -73.9018],
  ['astoria', 'Astoria', 'Queens', 40.7680, -73.9200],
  ['lic', 'Long Island City', 'Queens', 40.7447, -73.9485],
  ['jh', 'Jackson Heights', 'Queens', 40.7557, -73.8831],
  ['flushing', 'Flushing', 'Queens', 40.7590, -73.8300],
  ['belmont', 'Belmont', 'Bronx', 40.8551, -73.8882],
  ['bronxpark', 'Bronx Park', 'Bronx', 40.8610, -73.8770],
  ['concourse', 'Concourse', 'Bronx', 40.8296, -73.9233],
  ['stgeorge', 'St. George', 'Staten Island', 40.6437, -74.0790],
];

export const NEIGHBORHOODS: Neighborhood[] = ROWS.map(([id, name, borough, latitude, longitude]) => ({
  id,
  name,
  borough,
  center: { latitude, longitude },
}));

const BY_ID = new Map(NEIGHBORHOODS.map((n) => [n.id, n]));

export function neighborhoodById(id: string): Neighborhood | undefined {
  return BY_ID.get(id);
}

/** Nearest neighborhood within `maxM` meters, or undefined over water/outside NYC. */
export function neighborhoodAt(coord: LatLng, maxM = 2600): Neighborhood | undefined {
  let best: Neighborhood | undefined;
  let bestD = Infinity;
  for (const n of NEIGHBORHOODS) {
    const d = distanceM(coord, n.center);
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  }
  return bestD <= maxM ? best : undefined;
}
