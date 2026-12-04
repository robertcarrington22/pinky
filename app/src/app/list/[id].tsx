// One of your lists (proposal 1, Oct 21, 2026): its title (tap to rename), its places in
// order with your score or "on your list", and Share, which sends a link to a page anyone can
// open (pinky.expo.app/l/?s=SLUG: your scores and shared notes, never a Just me place).
// /list/new starts a list: name it, then add places from any place card.
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/Glass';
import { Icon } from '@/components/Glyph';
import { PlaceRow } from '@/components/PlaceRow';
import { Text, TextInput } from '@/components/Text';
import { api, useStore } from '@/data/store';
import { openOnMap } from '@/features/map/openOnMap';
import { Empty } from '@/features/sheet/ui';
import { offerUndo } from '@/features/undo/UndoBar';
import { kindLabel } from '@/lib/kinds';
import { LIST_TITLE_MAX, cleanTitle, listShareText } from '@/lib/lists';
import { neighborhoodById } from '@/lib/neighborhoods';
import { count } from '@/lib/words';
import { categoryLabel, fonts, radius, usePalette } from '@/theme';

export default function ListScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const meId = useStore((s) => s.meId);
  const lists = useStore((s) => s.lists);
  const places = useStore((s) => s.places);
  const visits = useStore((s) => s.visits);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const listId = id === 'new' ? createdId : id;
  const list = (lists ?? []).find((l) => l.id === listId);
  const [title, setTitle] = useState(list?.title ?? '');

  const saveTitle = () => {
    const t = cleanTitle(title);
    if (!t) {
      setTitle(list?.title ?? '');
      return;
    }
    if (list) api.renameList(list.id, t);
    else setCreatedId(api.createList(t));
  };
  const share = () => list && Share.share({ message: listShareText(list) }).catch(() => undefined);
  const remove = (placeId: string) => {
    if (!list) return;
    if (Platform.OS !== 'web') Haptics.selectionAsync();
    api.toggleInList(list.id, placeId);
    offerUndo(`Taken off ${list.title}.`, () => api.toggleInList(list.id, placeId));
  };
  const deleteList = () => {
    if (!list) return;
    const go = () => {
      api.deleteList(list.id);
      router.back();
    };
    if (Platform.OS === 'web') return go();
    Alert.alert(`Delete “${list.title}”?`, 'The places stay on your map. Anyone with the link will see nothing.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: go },
    ]);
  };

  // A link to a list that's gone (deleted on another phone).
  if (id !== 'new' && !list) {
    return (
      <View style={[styles.root, { backgroundColor: p.bg, paddingTop: insets.top + 8 }]}>
        <Back />
        <Empty>This list is gone.</Empty>
      </View>
    );
  }

  const rows = (list?.placeIds ?? []).map((pid) => places.get(pid)).filter((pl): pl is NonNullable<typeof pl> => !!pl);
  const mine = new Map(visits.filter((v) => v.userId === meId).map((v) => [v.placeId, v]));

  return (
    <ScrollView style={{ backgroundColor: p.bg }} contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40 }} keyboardShouldPersistTaps="handled">
      <View style={styles.top}>
        <Back />
        {list && (
          <Pressable onPress={share} hitSlop={10} accessibilityRole="button" accessibilityLabel="Share this list">
            <Glass style={styles.shareGlass} intensity={60}>
              <Icon name="export-variant" size={18} color={p.ink} />
              <Text style={[styles.shareText, { color: p.ink }]}>Share</Text>
            </Glass>
          </Pressable>
        )}
      </View>

      <View style={styles.head}>
        <TextInput
          value={title}
          onChangeText={setTitle}
          onBlur={saveTitle}
          onSubmitEditing={saveTitle}
          placeholder="Name this list"
          placeholderTextColor={p.ink3}
          maxLength={LIST_TITLE_MAX}
          autoFocus={id === 'new'}
          returnKeyType="done"
          multiline={false}
          style={[styles.title, { color: p.ink }]}
          accessibilityLabel="List name"
        />
        <Text style={[styles.sub, { color: p.ink2 }]}>
          {list ? `${count(rows.length, 'place')} · only you see it here, and whoever you send the link` : 'Name it, then add places from any place card.'}
        </Text>
      </View>

      {list && rows.length === 0 && <Empty>Open any place and tap the list button to add it here.</Empty>}
      {rows.map((pl) => {
        const v = mine.get(pl.id);
        const hood = neighborhoodById(pl.neighborhoodId)?.name;
        return (
          <PlaceRow
            key={pl.id}
            place={pl}
            hollow={v?.status === 'want'}
            trailing={v?.status === 'been' ? v.score : undefined}
            subtitle={[kindLabel(pl.kind, pl.category, categoryLabel), hood, v?.status === 'want' ? 'on your list' : null].filter(Boolean).join(' · ')}
            onPress={() => openOnMap({ place: pl.id })}
            accessory={
              <Pressable onPress={() => remove(pl.id)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Take ${pl.name} off this list`}>
                <Icon name="close" size={18} color={p.ink3} />
              </Pressable>
            }
          />
        );
      })}

      {list && (
        <Pressable onPress={deleteList} hitSlop={8} style={styles.delete} accessibilityRole="button">
          <Text style={[styles.deleteText, { color: p.ink2 }]}>Delete this list</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

function Back() {
  const p = usePalette();
  return (
    <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back">
      <Glass style={styles.backGlass} intensity={60}>
        <Icon name="chevron-left" size={24} color={p.ink} />
      </Glass>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginHorizontal: 14 },
  backGlass: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  shareGlass: { height: 38, paddingHorizontal: 14, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', gap: 6 },
  shareText: { fontSize: 15 },
  head: { paddingHorizontal: 18, marginTop: 18, marginBottom: 10 },
  title: { ...fonts.display, fontSize: 36, lineHeight: 42, letterSpacing: -1.1, paddingVertical: 0 },
  sub: { fontSize: 14, marginTop: 4, lineHeight: 19 },
  delete: { alignSelf: 'center', marginTop: 28, paddingVertical: 10 },
  deleteText: { fontSize: 14.5, textDecorationLine: 'underline' },
});
