// Photos of a place, near the top of its card: yours, and the ones friends shared, newest
// first. A tile at the front adds one of yours (a photo-only visit note, private like the
// rest until you share it). Tap a photo to see it full screen with whose it is and when:
// the day for yours, only the week for a friend's (never finer than a week to others).
import { useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Glyph';
import { Text } from '@/components/Text';
import { api, type State } from '@/data/store';
import { pickPhoto } from '@/features/photo/pickPhoto';
import { photoUri } from '@/features/photo/photoUri';
import { shortDate, weekLabel } from '@/lib/dates';
import type { Thought } from '@/lib/types';
import { fonts, usePalette, viewer } from '@/theme';

const W = 96;
const H = 120;

export function PhotoStrip({ s, placeId, canAdd }: { s: State; placeId: string; canAdd: boolean }) {
  const p = usePalette();
  const [open, setOpen] = useState<number | null>(null);
  const photos = s.thoughts
    .filter((t): t is Thought & { photo: string } => t.placeId === placeId && !!t.photo && (t.userId === s.meId || t.shared))
    .sort((a, b) => b.visitedOn.localeCompare(a.visitedOn));
  if (!photos.length && !canAdd) return null;

  const add = async () => {
    const uri = await pickPhoto().catch(() => null);
    if (uri) api.addThought(placeId, '', uri);
  };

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
            <Text style={[styles.addText, { color: p.ink2 }]}>{photos.length ? 'Add' : 'Add a photo'}</Text>
          </Pressable>
        )}
        {photos.map((t, i) => {
          const person = t.userId === s.meId ? null : s.people.find((x) => x.id === t.userId);
          return (
            <Pressable key={t.id} onPress={() => setOpen(i)} accessibilityRole="imagebutton" accessibilityLabel={person ? `Photo from ${person.name}, ${weekLabel(t.visitedOn)}` : `Your photo, ${shortDate(t.visitedOn)}`}>
              <Image source={{ uri: photoUri(t.photo) }} style={[styles.tile, { backgroundColor: p.fill, borderColor: p.hairline }]} resizeMode="cover" accessibilityIgnoresInvertColors />
              {person && (
                <View style={styles.badge}>
                  <Avatar person={person} size={20} />
                </View>
              )}
            </Pressable>
          );
        })}
      </ScrollView>
      <Viewer s={s} photos={photos} index={open} onClose={() => setOpen(null)} />
    </>
  );
}

/** Full screen, swipe between photos. Black behind them in either theme, like Photos. */
function Viewer({ s, photos, index, onClose }: { s: State; photos: (Thought & { photo: string })[]; index: number | null; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={index !== null} animationType="fade" transparent onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root}>
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          contentOffset={{ x: (index ?? 0) * width, y: 0 }}
        >
          {photos.map((t) => {
            const person = t.userId === s.meId ? null : s.people.find((x) => x.id === t.userId);
            return (
              <View key={t.id} style={{ width, height, justifyContent: 'center' }}>
                <Image source={{ uri: photoUri(t.photo) }} style={{ width, height: height * 0.72 }} resizeMode="contain" accessibilityIgnoresInvertColors />
                <View style={[styles.caption, { paddingBottom: insets.bottom + 24 }]}>
                  <Text style={styles.captionWho}>
                    {person ? `${person.name} · ${weekLabel(t.visitedOn)}` : `You · ${shortDate(t.visitedOn)}`}
                  </Text>
                  {t.body ? <Text style={styles.captionBody}>“{t.body}”</Text> : null}
                </View>
              </View>
            );
          })}
        </ScrollView>
        <Pressable onPress={onClose} hitSlop={12} style={[styles.close, { top: insets.top + 12 }]} accessibilityRole="button" accessibilityLabel="Close">
          <Icon name="close" size={20} color={viewer.ink} />
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: viewer.bg },
  strip: { paddingHorizontal: 16, gap: 8, paddingTop: 14 },
  tile: { width: W, height: H, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth },
  add: { borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', gap: 6 },
  addText: { fontSize: 13 },
  badge: { position: 'absolute', left: 4, bottom: 4 },
  caption: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 22, gap: 6 },
  captionWho: { color: viewer.ink2, fontSize: 14 },
  captionBody: { ...fonts.display, color: viewer.ink, fontSize: 19, lineHeight: 25 },
  close: { position: 'absolute', right: 16, width: 36, height: 36, borderRadius: 18, backgroundColor: viewer.button, alignItems: 'center', justifyContent: 'center' },
});
