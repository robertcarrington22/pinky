// Google Maps style approximating Apple's mutedStandard: no business POIs,
// desaturated base, quiet labels. Your places are the only color on the map.
export function androidMutedStyle(scheme: 'light' | 'dark') {
  const dark = scheme === 'dark';
  return [
    { featureType: 'poi', stylers: [{ visibility: 'off' }] },
    { featureType: 'poi.park', stylers: [{ visibility: 'simplified' }] },
    { featureType: 'transit.station', elementType: 'labels.icon', stylers: [{ saturation: -100 }] },
    { elementType: 'geometry', stylers: [{ color: dark ? '#17171c' : '#f1efea' }] },
    { elementType: 'labels.text.fill', stylers: [{ color: dark ? '#8a8992' : '#77767e' }] },
    { elementType: 'labels.text.stroke', stylers: [{ color: dark ? '#0b0b0f' : '#ffffff' }] },
    { featureType: 'road', elementType: 'geometry', stylers: [{ color: dark ? '#26262d' : '#ffffff' }] },
    { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: dark ? '#2f2f37' : '#e6e3dc' }] },
    { featureType: 'water', elementType: 'geometry', stylers: [{ color: dark ? '#0e1a24' : '#cfdbe2' }] },
    { featureType: 'landscape.natural', elementType: 'geometry', stylers: [{ color: dark ? '#14181a' : '#e6ece0' }] },
  ];
}
