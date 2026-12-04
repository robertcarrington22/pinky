// "Send" on the place card (proposal 6, Oct 20, 2026): pick a friend, say why, and the place lands
// on their Home with your note. When they go and score it, you see it on yours. No friends yet:
// invite one first. Only people you're connected to (the server checks it too).
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { Avatar } from '@/components/Avatar';
import { SheetInput } from '@/components/SheetInput';
import { Text } from '@/components/Text';
import { shareInvite } from '@/data/invite';
import { api, type State } from '@/data/store';
import { NOTE_MAX, sentTo } from '@/lib/sends';
import { fonts, radius, usePalette } from '@/theme';

export function SendPlace({ s, placeId }: { s: State; placeId: string }) {
  const p = usePalette();
  const friends = s.people.filter((x) => x.id !== s.meId);
  const [to, setTo] = useState<string | null>(friends.length === 1 ? friends[0].id : null);
  const [note, setNote] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const already = new Set(sentTo(s.sends ?? [], placeId).map((x) => x.other.id));
  const place = s.places.get(placeId);
  if (!place) return null;

  if (friends.length === 0) {
    return (
      <Animated.View entering={FadeInDown.duration(240)} style={[styles.panel, { backgroundColor: p.fill }]}>
        <Text style={[styles.title, { color: p.ink }]}>Send it to a friend</Text>
        <Text style={[styles.body, { color: p.ink2 }]}>Invite a friend to Pinky first. Once they’re on your map, you can send them places.</Text>
        <Pressable
          onPress={() => shareInvite(s.people.find((x) => x.id === s.meId)?.handle)}
          accessibilityRole="button"
          style={({ pressed }) => [styles.button, { backgroundColor: p.ink, opacity: pressed ? 0.8 : 1 }]}
        >
          <Text style={[styles.buttonText, { color: p.bg }]}>Invite a friend</Text>
        </Pressable>
      </Animated.View>
    );
  }

  if (sent) {
    return (
      <Animated.View entering={FadeIn.duration(240)} style={[styles.panel, { backgroundColor: p.fill }]}>
        <Text style={[styles.title, { color: p.ink }]}>Sent to {sent}.</Text>
        <Text style={[styles.body, { color: p.ink2 }]}>It’s on their Home with your note. When they go, you’ll see what they gave it.</Text>
      </Animated.View>
    );
  }

  const friend = friends.find((x) => x.id === to);
  const send = () => {
    if (!friend) return;
    api.sendPlace(placeId, friend.id, note);
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setSent(friend.name);
  };

  return (
    <Animated.View entering={FadeInDown.duration(240)} style={[styles.panel, { backgroundColor: p.fill }]}>
      <Text style={[styles.title, { color: p.ink }]}>Send {place.name} to</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.faces} keyboardShouldPersistTaps="handled">
        {friends.map((f) => {
          const on = f.id === to;
          return (
            <Pressable
              key={f.id}
              onPress={() => setTo(on ? null : f.id)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${f.name}${already.has(f.id) ? ', already sent' : ''}`}
              style={({ pressed }) => [styles.face, { opacity: pressed ? 0.7 : to && !on ? 0.45 : 1 }]}
            >
              <Avatar person={f} size={44} ring={on} glow={false} />
              <Text style={[styles.faceName, { color: on ? p.ink : p.ink2 }]} numberOfLines={1}>
                {f.name}
              </Text>
              {already.has(f.id) && <Text style={[styles.faceSent, { color: p.ink3 }]}>sent</Text>}
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={[styles.note, { backgroundColor: p.bg }]}>
        <SheetInput
          value={note}
          onChangeText={setNote}
          placeholder="Why they’d love it, what to order…"
          placeholderTextColor={p.ink3}
          style={[styles.input, { color: p.ink }]}
          multiline
          maxLength={NOTE_MAX}
        />
      </View>
      <Pressable
        onPress={send}
        disabled={!friend}
        accessibilityRole="button"
        accessibilityState={{ disabled: !friend }}
        style={({ pressed }) => [styles.button, { backgroundColor: friend ? p.ink : p.hairline, opacity: pressed ? 0.8 : 1 }]}
      >
        <Text style={[styles.buttonText, { color: friend ? p.bg : p.ink3 }]}>{friend ? `Send to ${friend.name}` : 'Pick a friend'}</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  panel: { marginHorizontal: 16, marginTop: 12, padding: 14, borderRadius: radius.md, gap: 10 },
  title: { ...fonts.display, fontSize: 19, lineHeight: 24 },
  body: { fontSize: 14.5, lineHeight: 20 },
  faces: { gap: 14, paddingVertical: 2 },
  face: { alignItems: 'center', width: 56, gap: 4 },
  faceName: { fontSize: 13 },
  faceSent: { fontSize: 11, marginTop: -3 },
  note: { borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 4, minHeight: 44, justifyContent: 'center' },
  input: { fontSize: 16, paddingVertical: 6, maxHeight: 110 },
  button: { alignSelf: 'flex-start', height: 38, paddingHorizontal: 18, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 15 },
});
