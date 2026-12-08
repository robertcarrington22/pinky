// Places friends sent you, on Home (proposal 6, Oct 20, 2026): who sent it, the place, their note,
// "Add to your list" or "Not for me". Below, the places you sent that a friend went to, with the
// score they gave it. Home shows one at a time (Dec 8, 2026): the next waits until you answer.
// Sending lives on the place card (features/place/SendPlace).
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOut } from 'react-native-reanimated';

import { Avatar } from '@/components/Avatar';
import { Quote, ScoreChip } from '@/components/Signature';
import { Text } from '@/components/Text';
import { api, useStore } from '@/data/store';
import { useSlot } from '@/features/home/slot';
import { openOnMap } from '@/features/map/openOnMap';
import { kindLabel } from '@/lib/kinds';
import { neighborhoodById } from '@/lib/neighborhoods';
import { sentToYou, theyWent } from '@/lib/sends';
import type { Send } from '@/lib/types';
import { categoryLabel, fonts, radius, usePalette } from '@/theme';

const NONE: Send[] = [];

export function SentToYou() {
  const p = usePalette();
  const sends = useStore((s) => s.sends) ?? NONE;
  const places = useStore((s) => s.places);
  const waiting = sentToYou(sends).filter((x) => places.has(x.placeId));
  const went = theyWent(sends).filter((x) => places.has(x.placeId));
  // Home shows one card at a time (features/home/slot): this one comes third.
  const shows = useSlot('sent', waiting.length > 0 || went.length > 0);
  if (!shows) return null;

  return (
    <View>
      <Text style={[styles.label, { color: p.ink3 }]}>{waiting.length > 0 ? 'Sent to you' : 'Places you sent'}</Text>
      {waiting.slice(0, 1).map((x) => {
        const place = places.get(x.placeId)!;
        const hood = neighborhoodById(place.neighborhoodId)?.name;
        return (
          <Animated.View key={x.id} entering={FadeInDown.duration(260)} exiting={FadeOut.duration(200)} style={[styles.card, { backgroundColor: p.fill }]}>
            <View style={styles.who}>
              <Avatar person={x.other} size={26} glow={false} />
              <Text style={[styles.whoText, { color: p.ink2 }]} numberOfLines={1}>
                From <Text style={{ color: p.ink }}>{x.other.name}</Text>
              </Text>
            </View>
            <Pressable onPress={() => openOnMap({ place: place.id })} accessibilityRole="button" accessibilityLabel={`${place.name}, sent by ${x.other.name}`}>
              <Text style={[styles.name, { color: p.ink }]} numberOfLines={2}>
                {place.name}
              </Text>
              <Text style={[styles.meta, { color: p.ink2 }]} numberOfLines={1}>
                {[kindLabel(place.kind, place.category, categoryLabel), hood].filter(Boolean).join(' · ')}
              </Text>
            </Pressable>
            {x.message ? (
              <Quote style={styles.note} lines={4}>
                {x.message}
              </Quote>
            ) : null}
            <View style={styles.buttons}>
              <Pressable
                onPress={() => api.respondSend(x.id, true)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.primary, { backgroundColor: p.ink, opacity: pressed ? 0.8 : 1 }]}
              >
                <Text style={[styles.primaryText, { color: p.bg }]}>Add to your list</Text>
              </Pressable>
              <Pressable onPress={() => api.respondSend(x.id, false)} hitSlop={10} accessibilityRole="button">
                <Text style={[styles.link, { color: p.ink2 }]}>Not for me</Text>
              </Pressable>
            </View>
          </Animated.View>
        );
      })}
      {(waiting.length ? [] : went.slice(0, 1)).map((x) => {
        const place = places.get(x.placeId)!;
        return (
          <Pressable
            key={x.id}
            onPress={() => openOnMap({ place: place.id })}
            accessibilityRole="button"
            style={({ pressed }) => [styles.went, { borderColor: p.hairline, opacity: pressed ? 0.7 : 1 }]}
          >
            <Avatar person={x.other} size={30} glow={false} />
            <Text style={[styles.wentText, { color: p.ink2 }]} numberOfLines={2}>
              <Text style={{ color: p.ink }}>{x.other.name}</Text> went to <Text style={[styles.wentPlace, { color: p.ink }]}>{place.name}</Text>, the place you sent.
            </Text>
            <ScoreChip score={x.score} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { paddingHorizontal: 20, marginTop: 30, marginBottom: 8, fontSize: 13.5 },
  card: { marginHorizontal: 16, marginBottom: 10, padding: 16, borderRadius: radius.lg, gap: 4 },
  who: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  whoText: { fontSize: 14, flexShrink: 1 },
  name: { ...fonts.display, fontSize: 24, lineHeight: 28, letterSpacing: -0.5 },
  meta: { fontSize: 14, marginTop: 2 },
  note: { fontSize: 17, lineHeight: 23, marginTop: 8 },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: 18, marginTop: 12 },
  primary: { height: 38, paddingHorizontal: 18, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 15 },
  link: { fontSize: 14, textDecorationLine: 'underline' },
  went: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 16, marginTop: 6, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth },
  wentText: { flex: 1, fontSize: 14.5, lineHeight: 20 },
  wentPlace: { ...fonts.display },
});
