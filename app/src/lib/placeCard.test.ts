/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { cardModel, formatPhone, hoursPattern, providerName, summaryFromCard, weekFromDays, type PlaceSummary } from './placeCard.ts';

const TUE_8PM = { day: 1, minute: 20 * 60 };
const daily = (o: string, c: string, weekend?: [string, string]) => ({
  mon: [[o, c]] as [string, string][],
  tue: [[o, c]] as [string, string][],
  wed: [[o, c]] as [string, string][],
  thu: [[o, c]] as [string, string][],
  fri: [[o, c]] as [string, string][],
  sat: [weekend ?? [o, c]] as [string, string][],
  sun: [weekend ?? [o, c]] as [string, string][],
});

const VIA_CAROTA: PlaceSummary = {
  website: 'https://www.viacarota.com/',
  phone: '2122551962',
  instagram: 'viacarota',
  cover: { url: 'https://x/cover.jpg', kind: 'photo', credit: 'viacarota.com' },
  hours: daily('11:00', '23:00', ['10:00', '23:00']),
  booking: { url: 'https://resy.com/v', provider: 'resy' },
  order: { url: 'https://order.online/v', provider: 'doordash' },
  photos: [1, 2, 3, 4, 5, 6, 7].map((i) => ({ url: `https://x/${i}.jpg`, credit: 'viacarota.com' })),
  quote: { text: 'Your neighborhood place for breakfast in the morning sun.', credit: 'viacarota.com', url: 'https://www.viacarota.com/' },
  good_to_know: [
    { text: 'Beer, wine and spirits', source: 'sla' },
    { text: 'Tables outside on the sidewalk', source: 'dining_out' },
  ],
  small_print: [
    { label: 'Health inspection: A, Oct 2025', source: 'NYC Health' },
    { label: 'drinks', source: 'State Liquor Authority' },
  ],
};

describe('place card sections', () => {
  it('shows everything a rich place has, in the spec order', () => {
    const m = cardModel(VIA_CAROTA, TUE_8PM);
    assert.deepEqual(m.cover, { url: 'https://x/cover.jpg', fill: true, tint: null, credit: 'Photo: viacarota.com' });
    assert.equal(m.instagram, 'viacarota');
    assert.deepEqual(m.actions, ['list', 'send', 'website', 'call']);
    assert.deepEqual(m.hours, { line: 'Open · until 11 PM', open: true, pattern: 'Weekdays from 11 AM, weekends from 10 AM' });
    assert.deepEqual(
      m.rows.map((r) => [r.label, r.sub]),
      [
        ['Book on Resy', null],
        ['Order pickup', 'DoorDash'],
      ],
    );
    assert.equal(m.photos.length, 5);
    assert.equal(m.photosLine, '5 photos from viacarota.com');
    assert.deepEqual(m.goodToKnow, ['Beer, wine and spirits', 'Tables outside on the sidewalk']);
    assert.deepEqual(m.phone, { shown: '(212) 255-1962', tel: '+12122551962' });
    assert.equal(m.smallPrint, 'Health inspection: A, Oct 2025 (NYC Health) · drinks: State Liquor Authority');
  });

  it("takes the scraper's kind line, static hours pattern and first menu", () => {
    const m = cardModel(
      { kind_line: 'Italian · West Village', hours: daily('11:00', '23:00'), hours_pattern: 'Lunch and dinner', menu_urls: ['https://www.x.com/menu/dinner', 'https://www.x.com/menu/lunch'] },
      TUE_8PM,
    );
    assert.equal(m.kindLine, 'Italian · West Village');
    assert.equal(m.hours?.pattern, 'Lunch and dinner');
    assert.deepEqual(m.rows, [{ key: 'menu', label: 'See the menu', sub: 'x.com', url: 'https://www.x.com/menu/dinner' }]);
  });

  it('closes up when the data is thin: no cover, no Instagram, three actions, no strip, no quote', () => {
    const m = cardModel({ good_to_know: [{ text: 'Beer, wine and spirits', source: 'sla' }] }, TUE_8PM);
    assert.equal(m.cover, null);
    assert.equal(m.instagram, null);
    assert.equal(m.michelin, null);
    assert.deepEqual(m.actions, ['list', 'send', 'directions']);
    assert.equal(m.hours, null);
    assert.deepEqual(m.rows, []);
    assert.deepEqual(m.photos, []);
    assert.equal(m.photosLine, null);
    assert.equal(m.about, null);
    assert.equal(m.phone, null);
    assert.equal(m.smallPrint, null);
    assert.deepEqual(cardModel(undefined, TUE_8PM).actions, ['list', 'send', 'directions']);
  });

  it('shows the food strip only with three or more photos', () => {
    assert.equal(cardModel({ photos: [{ url: 'a' }, { url: 'b' }] }, TUE_8PM).photos.length, 0);
    assert.equal(cardModel({ photos: [{ url: 'a' }, { url: 'b' }, { url: 'c' }] }, TUE_8PM).photos.length, 3);
  });

  it('puts a logo badge on its own color, never cropped', () => {
    const m = cardModel({ cover: { url: 'logo.png', kind: 'logo_badge', credit: 'viacarota.com', theme_color: '#E2DCD7' } }, TUE_8PM);
    assert.deepEqual(m.cover, { url: 'logo.png', fill: false, tint: '#E2DCD7', credit: 'Logo: viacarota.com' });
    const c = cardModel({ cover: { url: 'c.jpg', kind: 'photo', credit: 'Arnold Gatilao / Wikimedia Commons, CC BY 2.0' } }, TUE_8PM);
    assert.equal(c.cover?.credit, 'Photo: Arnold Gatilao, CC BY 2.0');
    const u = cardModel({ cover: { url: 'c.jpg', kind: 'photo', credit: 'http://picasaweb.google.com/lh/photo/abc / Wikimedia Commons, CC BY-SA 2.0' } }, TUE_8PM);
    assert.equal(u.cover?.credit, 'Photo: picasaweb.google.com, CC BY-SA 2.0');
  });

  it('gives one Michelin sticker: stars, or the Bib Gourmand', () => {
    assert.deepEqual(cardModel({ michelin: { award: 3, url: 'u' } }, TUE_8PM).michelin, { stars: '★★★', label: 'Michelin', spoken: 'Three Michelin stars', url: 'u' });
    assert.deepEqual(cardModel({ michelin: { award: 'bib', url: 'u' } }, TUE_8PM).michelin, { stars: null, label: 'Michelin Bib Gourmand', spoken: 'Michelin Bib Gourmand', url: 'u' });
  });

  it('drops an Instagram handle that is not a handle', () => {
    assert.equal(cardModel({ instagram: '@tavernonjane' }, TUE_8PM).instagram, 'tavernonjane');
    assert.equal(cardModel({ instagram: 'instagram.com/x?y' }, TUE_8PM).instagram, null);
  });
});

describe('place card hours', () => {
  it('reads past-midnight closes and says the weekly pattern', () => {
    const week = weekFromDays(daily('12:00', '04:00', ['11:00', '04:00']))!;
    assert.deepEqual(week[0], [[720, 1680]]);
    assert.equal(hoursPattern(week), 'Weekdays from noon, weekends from 11 AM');
    assert.equal(hoursPattern(weekFromDays(daily('11:00', '23:00'))!), 'Every day from 11 AM');
  });

  it('says no pattern when the week is irregular, and no hours when a time is bad', () => {
    const lunchDinner = { ...daily('12:00', '14:30'), sat: [['17:15', '23:00']] as [string, string][], sun: [] };
    assert.equal(hoursPattern(weekFromDays(lunchDinner)!), null);
    assert.equal(weekFromDays({ mon: [['noon', '23:00']] }), null);
    assert.equal(weekFromDays({}), null);
  });
});

describe('place card words', () => {
  it('names providers and formats phones', () => {
    assert.equal(providerName('opentable'), 'OpenTable');
    assert.equal(providerName('newthing'), 'Newthing');
    assert.deepEqual(formatPhone('+1 (718) 576-3095'), { shown: '(718) 576-3095', tel: '+17185763095' });
    assert.equal(formatPhone('12'), null);
  });
});

describe('place card from the database', () => {
  it('reads a stored card whole', () => {
    // The Dec 4 card for The York (poi_details.card), as the database returns it.
    const york = {
      cover: { url: 'https://theyork.nyc/assets/interior.jpg', kind: 'photo', credit: 'theyork.nyc' },
      phone: '6469984138',
      website: 'https://theyork.nyc/',
      instagram: 'theyorknyc',
      kind_line: 'American · Alphabet City',
      small_print: [{ label: 'Health inspection: A, Nov 2026', source: 'NYC Health' }],
      good_to_know: [{ text: 'Beer, wine and spirits', source: 'sla' }],
    };
    assert.deepEqual(summaryFromCard(york), york);
    assert.deepEqual(summaryFromCard(VIA_CAROTA), VIA_CAROTA);
  });

  it('drops malformed parts instead of showing them half-filled', () => {
    const s = summaryFromCard({
      website: 'javascript:alert(1)',
      cover: { url: 'https://x/c.jpg', kind: 'poster', credit: 'x.com' },
      hours: { mon: [['11:00']], tue: [['11:00', '23:00']] },
      booking: { url: 'https://resy.com/v' },
      photos: [{ url: 'https://x/1.jpg' }, { alt: 'no url' }, 'nope'],
      quote: { text: 'Hello there.', credit: 'x.com' },
      good_to_know: [{ text: '' }, { text: 'Here since 1995', source: 'web' }],
      small_print: [{ label: 'drinks' }],
      michelin: { award: 4, url: 'https://guide.michelin.com/x' },
      kind_line: '  Wine bar  ',
    });
    assert.deepEqual(s, { kind_line: 'Wine bar', photos: [{ url: 'https://x/1.jpg' }], good_to_know: [{ text: 'Here since 1995', source: 'web' }] });
  });

  it('has nothing to say about nothing', () => {
    assert.equal(summaryFromCard(null), undefined);
    assert.equal(summaryFromCard([]), undefined);
    assert.equal(summaryFromCard({ small_print: [] }), undefined);
  });
});
