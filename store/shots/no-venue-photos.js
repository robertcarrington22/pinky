// Run on the CI copy only, before the screenshot build: place cards show their no-photo look
// (icon, hours, notes), because venues' own pictures aren't ours to use in an App Store listing.
const fs = require('fs');
const file = 'src/data/summaries.ts';
const src = fs.readFileSync(file, 'utf8');
const was = 'summaryFromCard(rows[0]?.card) ?? null';
if (!src.includes(was)) throw new Error(`${file} changed: update store/shots/no-venue-photos.js`);
fs.writeFileSync(
  file,
  src.replace(was, 'withoutPhotos(summaryFromCard(rows[0]?.card))') +
    '\nfunction withoutPhotos(s: PlaceSummary | undefined): PlaceSummary | null {\n  return s ? { ...s, cover: undefined, photos: undefined } : null;\n}\n',
);
console.log('Venue photos are off in this build.');
