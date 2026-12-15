// Run on the CI copy only, before the screenshot build. Three changes to the demo, none of which
// ship: place cards show their no-photo look (venues' own pictures aren't ours to advertise
// with), the demo's dates move up to this week (Home's feed only shows recent visits), and the
// map opens on a neighborhood instead of one block, so there are pins to see.
const fs = require('fs');

function patch(file, edit) {
  const was = fs.readFileSync(file, 'utf8');
  const now = edit(was);
  if (now === was) throw new Error(`${file} changed: update store/shots/demo-build.js`);
  fs.writeFileSync(file, now);
}

patch('src/data/summaries.ts', (src) => {
  const was = 'summaryFromCard(rows[0]?.card) ?? null';
  if (!src.includes(was)) return src;
  return (
    src.replace(was, 'withoutPhotos(summaryFromCard(rows[0]?.card))') +
    '\nfunction withoutPhotos(s: PlaceSummary | undefined): PlaceSummary | null {\n  return s ? { ...s, cover: undefined, photos: undefined } : null;\n}\n'
  );
});

const DAY = 86_400_000;
const yesterday = Date.now() - DAY;
// Whole weeks, so weekdays stay what the notes say. The newest place sent is the week of Oct 12.
const shift = Math.max(0, Math.floor((Date.now() - Date.UTC(2026, 9, 12)) / (7 * DAY))) * 7 * DAY;
const moved = (ms) => new Date(Math.min(ms + shift, yesterday)).toISOString().slice(0, 10);
patch('src/data/seed.ts', (src) => {
  const friendStart = 'Date.UTC(2026, 5, 1)';
  if (!src.includes(friendStart)) return src;
  return src
    .replace(/2026-\d\d-\d\d/g, (d) => moved(Date.parse(d)))
    .replace(friendStart, `Date.UTC(2026, 5, 1) + ${shift}`);
});

patch('src/app/(tabs)/index.tsx', (src) => src.replace('const HOME_ZOOM = 17;', 'const HOME_ZOOM = 14.4;'));
console.log(`Demo build: no venue photos, dates moved ${shift / DAY} days, map opens at 14.4.`);
