// Website · Call · Instagram as small pills (Robert, Oct 22, 2026: link the website on the card;
// "don't make it huge, but it's nice to have"; "the new place card should contain Instagram,
// website"). On the place card and on New place. Pinky's own data first (data/details: the
// directory, then OpenStreetMap); Apple Maps fills the website and phone when that has none.
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/Glyph';
import { Text } from '@/components/Text';
import type { PlaceDetails } from '@/data/details';
import { useAppleLinks } from '@/features/place/applePlaceCard';
import type { LatLng } from '@/lib/types';
import { radius, usePalette } from '@/theme';

export function Links({ place, details }: { place: { id: string; name: string; coord: LatLng }; details?: PlaceDetails }) {
  const p = usePalette();
  const apple = useAppleLinks(place, !!details && !details.website);
  const site = details?.website ?? apple.url;
  const tel = details?.tel ?? apple.phone;
  const links: { label: string; icon: IconName; url: string }[] = [];
  if (site) links.push({ label: 'Website', icon: 'web', url: /^https?:\/\//i.test(site) ? site : `https://${site}` });
  if (tel) links.push({ label: 'Call', icon: 'phone-outline', url: `tel:${tel.replace(/[^\d+]/g, '')}` });
  if (details?.instagram) links.push({ label: 'Instagram', icon: 'instagram', url: `https://instagram.com/${details.instagram}` });
  if (!links.length) return null;
  return (
    <View style={styles.pills}>
      {links.map((l) => (
        <Pressable
          key={l.label}
          onPress={() => Linking.openURL(l.url).catch(() => undefined)}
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
});
