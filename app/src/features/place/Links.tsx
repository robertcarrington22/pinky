// Website · Instagram · Call (Robert, Oct 22, 2026: link the website on the card; "don't make it
// huge, but it's nice to have"; "the new place card should contain Instagram, website"; on a
// place from Home, "link to website and Instagram instead of the Apple Maps link"). The place
// card shows them as rows where the Apple Maps row was; New place as small pills. Pinky's own
// data first (data/details: the directory, then OpenStreetMap); Apple Maps fills the website
// and phone when that has none.
import type { ReactNode } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/Glyph';
import { Text } from '@/components/Text';
import type { PlaceDetails } from '@/data/details';
import { useAppleLinks } from '@/features/place/applePlaceCard';
import type { LatLng } from '@/lib/types';
import { radius, usePalette } from '@/theme';

type Link = { label: string; value: string; icon: IconName; url: string };

/** "https://www.setagayany.com/" -> "setagayany.com" */
const shortSite = (url: string) => url.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '');

export function Links({
  place,
  details,
  variant = 'pills',
  empty = null,
}: {
  place: { id: string; name: string; coord: LatLng };
  details?: PlaceDetails;
  variant?: 'pills' | 'rows';
  /** Shown instead when the place has no links at all. */
  empty?: ReactNode;
}) {
  const p = usePalette();
  const apple = useAppleLinks(place, !!details && !details.website);
  const site = details?.website ?? apple.url;
  const tel = details?.tel ?? apple.phone;
  const links: Link[] = [];
  if (site) links.push({ label: 'Website', value: shortSite(site), icon: 'web', url: /^https?:\/\//i.test(site) ? site : `https://${site}` });
  if (details?.instagram) links.push({ label: 'Instagram', value: `@${details.instagram}`, icon: 'instagram', url: `https://instagram.com/${details.instagram}` });
  if (tel) links.push({ label: 'Call', value: tel, icon: 'phone-outline', url: `tel:${tel.replace(/[^\d+]/g, '')}` });
  if (!links.length) return <>{empty}</>;
  const open = (url: string) => Linking.openURL(url).catch(() => undefined);

  if (variant === 'rows') {
    return (
      <View style={styles.rows}>
        {links.map((l) => (
          <Pressable
            key={l.label}
            onPress={() => open(l.url)}
            hitSlop={4}
            accessibilityRole="link"
            accessibilityLabel={`${l.label}, ${l.value}`}
            style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Icon name={l.icon} size={17} color={p.ink} />
            <Text style={[styles.rowLabel, { color: p.ink }]}>{l.label}</Text>
            <Text style={[styles.rowValue, { color: p.ink3 }]} numberOfLines={1}>
              {l.value}
            </Text>
            <Icon name="chevron-right" size={16} color={p.ink3} />
          </Pressable>
        ))}
      </View>
    );
  }

  return (
    <View style={styles.pills}>
      {links.map((l) => (
        <Pressable
          key={l.label}
          onPress={() => open(l.url)}
          hitSlop={6}
          accessibilityRole="link"
          style={({ pressed }) => [styles.pill, { borderColor: p.hairline, opacity: pressed ? 0.6 : 1 }]}
        >
          <Icon name={l.icon} size={14} color={p.ink2} />
          <Text style={[styles.text, { color: p.ink }]}>{l.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 26, paddingHorizontal: 10, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth },
  text: { fontSize: 13 },
  rows: { marginTop: 10, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 34 },
  rowLabel: { fontSize: 15 },
  rowValue: { flex: 1, fontSize: 14 },
});
