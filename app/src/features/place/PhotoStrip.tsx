// Photos of a place, near the top of its card: yours, the ones friends shared, then photos
// people shared with everyone on Pinky (without names, dated to the week; data/community).
// A tile at the front adds one of yours (a photo-only visit note, private like the rest until
// you share it). Tap a photo to see it full screen with whose it is and when: the day for
// yours, only the week for anyone else's (never finer than a week to others). In the viewer,
// your own photo can be shared with everyone on Pinky (Oct 22, 2026: Pinky grows from what
// people add), and anyone else's can be reported; two reports take it down.
import { useEffect, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Switch, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { choose } from '@/components/choose';
import { Icon } from '@/components/Glyph';
import { Text } from '@/components/Text';
import { dropCommunityPhoto, usePlacePhotos, type CommunityPhoto } from '@/data/community';
import { LIVE } from '@/data/live/config';
import { api, type State } from '@/data/store';
import { pickPhoto } from '@/features/photo/pickPhoto';
import { photoUri } from '@/features/photo/photoUri';
import { shortDate, weekLabel } from '@/lib/dates';
import type { Thought } from '@/lib/types';
import { fonts, usePalette, viewer } from '@/theme';

const W = 96;
const H = 120;

type Item = { key: string; uri: string; thought?: Thought & { photo: string }; pinky?: CommunityPhoto };

export function PhotoStrip({ s, placeId, canAdd }: { s: State; placeId: string; canAdd: boolean }) {
  const p = usePalette();
  const [open, setOpen] = useState<number | null>(null);
  const community = usePlacePhotos(placeId);
  const [, bump] = useState(0);
  const ours = s.thoughts
    .filter((t): t is Thought & { photo: string } => t.placeId === placeId && !!t.photo && (t.userId === s.meId || t.shared))
    .sort((a, b) => b.visitedOn.localeCompare(a.visitedOn));
  const items: Item[] = [
    ...ours.map((t) => ({ key: t.id, uri: photoUri(t.photo), thought: t })),
    ...community.map((c) => ({ key: c.path, uri: c.uri, pinky: c })),
  ];
  if (!items.length && !canAdd) return null;
  const onlyMe = s.visits.some((v) => v.userId === s.meId && v.placeId === placeId && v.onlyMe);

  const add = async () => {
    const uri = await pickPhoto().catch(() => null);
    if (uri) api.addThought(placeId, '', uri);
  };
  const report = (c: CommunityPhoto) =>
    choose('Report this photo?', 'Two reports take a photo down.', [
      ...(
        [
          ['Not this place', 'not_the_place'],
          ['Offensive', 'offensive'],
          ['Shows someone', 'person'],
        ] as const
      ).map(([label, reason]) => ({
        label,
        onPress: () => {
          api.reportPhoto(c.path, reason);
          dropCommunityPhoto(placeId, c.path);
          setOpen(null);
          bump((n) => n + 1);
        },
      })),
      { label: 'Cancel', cancel: true },
    ]);

  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
        {canAdd && (
          <Pressable
            onPress={add}
            style={({ pressed }) => [styles.tile, styles.add, { borderColor: p.ink3, opacity: pressed ? 0.6 : 1 }]}
            accessibilityRole="button"
            accessibilityLabel="Add a photo"
          >
            <Icon name="camera-plus-outline" size={22} color={p.ink} />
            <Text style={[styles.addText, { color: p.ink2 }]}>{items.length ? 'Add' : 'Add a photo'}</Text>
          </Pressable>
        )}
        {items.map((it, i) => {
          const t = it.thought;
          const person = t && t.userId !== s.meId ? s.people.find((x) => x.id === t.userId) : null;
          const label = it.pinky
            ? `Photo from someone on Pinky, ${weekLabel(it.pinky.week)}`
            : person
              ? `Photo from ${person.name}, ${weekLabel(t!.visitedOn)}`
              : `Your photo, ${shortDate(t!.visitedOn)}`;
          return (
            <Pressable key={it.key} onPress={() => setOpen(i)} accessibilityRole="imagebutton" accessibilityLabel={label}>
              <Image source={{ uri: it.uri }} style={[styles.tile, { backgroundColor: p.fill, borderColor: p.hairline }]} resizeMode="cover" accessibilityIgnoresInvertColors />
              {person && (
                <View style={styles.badge}>
                  <Avatar person={person} size={20} />
                </View>
              )}
              {t && t.userId === s.meId && t.photoPublic && (
                <View style={[styles.badge, styles.everyone, { backgroundColor: viewer.button }]}>
                  <Icon name="earth" size={12} color={viewer.ink} />
                </View>
              )}
            </Pressable>
          );
        })}
      </ScrollView>
      <Viewer s={s} items={items} index={open} onlyMe={onlyMe} onReport={report} onClose={() => setOpen(null)} />
    </>
  );
}

/** Full screen, swipe between photos, swipe down to put it away. Black behind them in either
 *  theme, like Photos. */
function Viewer({
  s,
  items,
  index,
  onlyMe,
  onReport,
  onClose,
}: {
  s: State;
  items: Item[];
  index: number | null;
  onlyMe: boolean;
  onReport: (c: CommunityPhoto) => void;
  onClose: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Pull the photo down and it follows your finger while the black thins; let go past a short
  // way (or flick) and the viewer closes, short of it the photo springs back. Sideways stays
  // with the photos (the pan fails on a sideways move).
  const drop = useSharedValue(0);
  useEffect(() => {
    if (index !== null) drop.set(0);
  }, [index, drop]);
  const pan = Gesture.Pan()
    .activeOffsetY(14)
    .failOffsetX([-14, 14])
    .onUpdate((e) => {
      drop.set(Math.max(0, e.translationY));
    })
    .onEnd((e) => {
      if (e.translationY > 110 || e.velocityY > 900) {
        drop.set(withTiming(height, { duration: 180 }));
        scheduleOnRN(onClose);
      } else drop.set(withSpring(0, { damping: 20, stiffness: 260 }));
    });
  const photoStyle = useAnimatedStyle(() => ({ transform: [{ translateY: drop.value }] }));
  const backStyle = useAnimatedStyle(() => ({ opacity: 1 - Math.min(drop.value / 500, 0.6) }));
  return (
    <Modal visible={index !== null} animationType="fade" transparent onRequestClose={onClose} statusBarTranslucent>
      <GestureHandlerRootView style={styles.root}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: viewer.bg }, backStyle]} />
        <GestureDetector gesture={pan}>
          <Animated.View style={[styles.root, photoStyle]}>
            <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} contentOffset={{ x: (index ?? 0) * width, y: 0 }}>
              {items.map((it) => {
                const t = it.thought;
                const mine = !!t && t.userId === s.meId;
                const person = t && !mine ? s.people.find((x) => x.id === t.userId) : null;
                return (
                  <View key={it.key} style={{ width, height, justifyContent: 'center' }}>
                    <Image source={{ uri: it.uri }} style={{ width, height: height * 0.72 }} resizeMode="contain" accessibilityIgnoresInvertColors />
                    <View style={[styles.caption, { paddingBottom: insets.bottom + 24 }]}>
                      <Text style={styles.captionWho}>
                        {it.pinky ? `From someone on Pinky · ${weekLabel(it.pinky.week)}` : person ? `${person.name} · ${weekLabel(t!.visitedOn)}` : `You · ${shortDate(t!.visitedOn)}`}
                      </Text>
                      {t?.body ? <Text style={styles.captionBody}>“{t.body}”</Text> : null}
                      {mine && LIVE !== undefined && (
                        <View style={styles.shareRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.shareTitle}>Share with everyone on Pinky</Text>
                            <Text style={styles.shareSub}>{onlyMe ? 'Not for Just me places.' : 'It shows on this place, without your name.'}</Text>
                          </View>
                          <Switch
                            value={!!t!.photoPublic}
                            disabled={onlyMe}
                            onValueChange={(on) => api.setPhotoPublic(t!.id, on)}
                            trackColor={{ true: viewer.ink, false: viewer.button }}
                            thumbColor="#FFFFFF"
                            ios_backgroundColor={viewer.button}
                            accessibilityLabel="Share with everyone on Pinky"
                          />
                        </View>
                      )}
                      {it.pinky && (
                        <Pressable onPress={() => onReport(it.pinky!)} hitSlop={8} accessibilityRole="button" style={{ alignSelf: 'flex-start' }}>
                          <Text style={styles.report}>Report</Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          </Animated.View>
        </GestureDetector>
        <Pressable onPress={onClose} hitSlop={12} style={[styles.close, { top: insets.top + 12 }]} accessibilityRole="button" accessibilityLabel="Close">
          <Icon name="close" size={20} color={viewer.ink} />
        </Pressable>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  strip: { paddingHorizontal: 16, gap: 8, paddingTop: 14 },
  tile: { width: W, height: H, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth },
  add: { borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', gap: 6 },
  addText: { fontSize: 13 },
  badge: { position: 'absolute', left: 4, bottom: 4 },
  everyone: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  caption: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 22, gap: 6 },
  captionWho: { color: viewer.ink2, fontSize: 14 },
  captionBody: { ...fonts.display, color: viewer.ink, fontSize: 19, lineHeight: 25 },
  shareRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10 },
  shareTitle: { color: viewer.ink, fontSize: 15 },
  shareSub: { color: viewer.ink2, fontSize: 13, marginTop: 1 },
  report: { color: viewer.ink2, fontSize: 14, textDecorationLine: 'underline', marginTop: 6 },
  close: { position: 'absolute', right: 16, width: 36, height: 36, borderRadius: 18, backgroundColor: viewer.button, alignItems: 'center', justifyContent: 'center' },
});
