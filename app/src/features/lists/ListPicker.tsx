// "Add to a list" on the place card (proposal 1, Oct 21, 2026): your lists as chips you tick on
// and off, and a new list started right here with this place in it. Lists are yours alone in
// the app; you share one by its link from its page (app/list/[id]).
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { Icon } from '@/components/Glyph';
import { Text, TextInput } from '@/components/Text';
import { api, type State } from '@/data/store';
import { LIST_TITLE_MAX, cleanTitle } from '@/lib/lists';
import { fonts, radius, usePalette } from '@/theme';

export function ListPicker({ s, placeId }: { s: State; placeId: string }) {
  const p = usePalette();
  const lists = s.lists ?? [];
  const [naming, setNaming] = useState(lists.length === 0);
  const [title, setTitle] = useState('');
  const place = s.places.get(placeId);
  if (!place) return null;
  const tick = () => {
    if (Platform.OS !== 'web') Haptics.selectionAsync();
  };
  const create = () => {
    if (!cleanTitle(title)) return;
    api.createList(title, placeId);
    tick();
    setTitle('');
    setNaming(false);
  };

  return (
    <Animated.View entering={FadeInDown.duration(240)} style={[styles.panel, { backgroundColor: p.fill }]}>
      <Text style={[styles.title, { color: p.ink }]}>Add {place.name} to a list</Text>
      {lists.length > 0 && (
        <View style={styles.chips}>
          {lists.map((l) => {
            const on = l.placeIds.includes(placeId);
            return (
              <Pressable
                key={l.id}
                onPress={() => {
                  api.toggleInList(l.id, placeId);
                  tick();
                }}
                onLongPress={() => router.push({ pathname: '/list/[id]', params: { id: l.id } })}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityHint="Long press to open the list"
                style={({ pressed }) => [styles.chip, { backgroundColor: on ? p.ink : p.bg, borderColor: on ? p.ink : p.hairline, opacity: pressed ? 0.75 : 1 }]}
              >
                {on && <Icon name="check" size={15} color={p.bg} />}
                <Text style={[styles.chipText, { color: on ? p.bg : p.ink }]} numberOfLines={1}>
                  {l.title}
                </Text>
              </Pressable>
            );
          })}
          {!naming && (
            <Pressable
              onPress={() => setNaming(true)}
              accessibilityRole="button"
              style={({ pressed }) => [styles.chip, { backgroundColor: p.bg, borderColor: p.hairline, borderStyle: 'dashed', opacity: pressed ? 0.75 : 1 }]}
            >
              <Icon name="plus" size={15} color={p.ink2} />
              <Text style={[styles.chipText, { color: p.ink2 }]}>New list</Text>
            </Pressable>
          )}
        </View>
      )}
      {naming && (
        <View style={styles.newRow}>
          <View style={[styles.input, { backgroundColor: p.bg }]}>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder={lists.length ? 'Name a new list' : 'Name your first list, like “Date spots”'}
              placeholderTextColor={p.ink3}
              maxLength={LIST_TITLE_MAX}
              autoFocus={lists.length > 0}
              returnKeyType="done"
              onSubmitEditing={create}
              style={[styles.inputText, { color: p.ink }]}
              accessibilityLabel="New list name"
            />
          </View>
          <Pressable
            onPress={create}
            disabled={!cleanTitle(title)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.button, { backgroundColor: p.ink, opacity: !cleanTitle(title) ? 0.35 : pressed ? 0.8 : 1 }]}
          >
            <Text style={[styles.buttonText, { color: p.bg }]}>Make it</Text>
          </Pressable>
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  panel: { marginHorizontal: 16, marginTop: 12, padding: 14, borderRadius: radius.md, gap: 12 },
  title: { ...fonts.display, fontSize: 19, lineHeight: 24 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 36, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, maxWidth: '100%' },
  chipText: { fontSize: 14.5, flexShrink: 1 },
  newRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { flex: 1, borderRadius: radius.md, paddingHorizontal: 12, minHeight: 42, justifyContent: 'center' },
  inputText: { fontSize: 16, paddingVertical: 8 },
  button: { height: 40, paddingHorizontal: 16, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 15 },
});
