// An invite link: pinky.expo.app/i/?c=CODE (or places://i?c=CODE) opens here. The code waits on
// the phone through sign-in and first run (first run asks itself, app/welcome.tsx); then this
// says who invited you, and "See Mo's map" makes you friends both ways and opens Mo's map.
import * as Haptics from 'expo-haptics';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { Logo } from '@/components/Logo';
import { Text } from '@/components/Text';
import { invites, type Inviter } from '@/data/invite';
import { LIVE } from '@/data/live/config';
import { useSession } from '@/data/live/session';
import { onboarding } from '@/data/onboarding';
import { requestOnMap } from '@/features/map/openOnMap';
import { fonts, radius, usePalette } from '@/theme';

/** Leave this screen for the tabs, on Home or (with a request waiting) the map. */
function leave(to: '/' | '/home') {
  if (router.canDismiss()) {
    router.dismissAll();
    router.navigate(to);
  } else router.replace(to);
}

export default function Invite() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const { c } = useLocalSearchParams<{ c?: string }>();
  // Keep the code before anything else, so it survives signing in and first run.
  const [code] = useState(() => {
    const fresh = typeof c === 'string' && c.trim() ? c.trim() : null;
    if (fresh) invites.remember(fresh);
    return fresh ?? invites.pending();
  });
  const session = useSession();
  const signedIn = !LIVE || session.status === 'ready';
  const onboarded = onboarding.done();
  const [inviter, setInviter] = useState<Inviter | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!code || !signedIn || !onboarded) return;
    let live = true;
    invites.preview(code).then((who) => {
      if (!live) return;
      setInviter(who);
      if (!who) invites.forget();
    });
    return () => {
      live = false;
    };
  }, [code, signedIn, onboarded]);

  if (!code) return <Redirect href="/home" />;
  if (LIVE && session.status === 'loading') return null;
  if (!signedIn) return <Redirect href="/sign-in" />;
  if (!onboarded) return <Redirect href="/welcome" />;

  const yes = async () => {
    setBusy(true);
    const who = await invites.accept(code).catch(() => null);
    invites.forget();
    setBusy(false);
    if (!who) return setInviter(null);
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    requestOnMap({ person: who.id });
    leave('/');
  };
  const notNow = () => {
    invites.forget();
    leave('/home');
  };

  return (
    <View style={[styles.root, { backgroundColor: p.bg, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 16 }]}>
      <View style={styles.pad}>
        <Logo size={30} />
      </View>
      {inviter === undefined ? (
        <View style={[styles.flex, styles.center]}>
          <ActivityIndicator color={p.ink3} />
        </View>
      ) : inviter ? (
        <Animated.View entering={FadeIn.duration(320)} style={styles.flex}>
          <View style={[styles.pad, styles.body]}>
            <Avatar person={{ id: inviter.id, name: inviter.name, handle: inviter.handle, color: 0 }} size={64} />
            <Text style={[styles.title, { color: p.ink }]}>{inviter.name} invited you.</Text>
            <Text style={[styles.text, { color: p.ink2 }]}>
              Say yes and you’re friends on Pinky: you’ll see {inviter.name}’s map, and {inviter.name} will see yours. Places you mark Just me stay yours.
            </Text>
          </View>
          <View style={styles.flex} />
          <View style={styles.pad}>
            <Pressable
              onPress={yes}
              disabled={busy}
              accessibilityRole="button"
              style={({ pressed }) => [styles.primary, { backgroundColor: p.ink, transform: [{ scale: pressed ? 0.98 : 1 }] }]}
            >
              {busy ? <ActivityIndicator color={p.bg} /> : <Text style={[styles.primaryText, { color: p.bg }]}>See {inviter.name}’s map</Text>}
            </Pressable>
            <Pressable onPress={notNow} hitSlop={8} accessibilityRole="button" style={styles.secondary}>
              <Text style={[styles.secondaryText, { color: p.ink2 }]}>Not now</Text>
            </Pressable>
          </View>
        </Animated.View>
      ) : (
        <Animated.View entering={FadeIn.duration(320)} style={styles.flex}>
          <View style={[styles.pad, styles.body]}>
            <Text style={[styles.title, { color: p.ink }]}>This invite doesn’t work anymore.</Text>
            <Text style={[styles.text, { color: p.ink2 }]}>
              Someone else used it, or it’s more than 30 days old. Ask your friend to send a new one, or find them by their @handle in Friends.
            </Text>
          </View>
          <View style={styles.flex} />
          <View style={styles.pad}>
            <Pressable onPress={notNow} accessibilityRole="button" style={({ pressed }) => [styles.primary, { backgroundColor: p.ink, transform: [{ scale: pressed ? 0.98 : 1 }] }]}>
              <Text style={[styles.primaryText, { color: p.bg }]}>Go to Pinky</Text>
            </Pressable>
          </View>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  pad: { paddingHorizontal: 24 },
  body: { marginTop: 40, gap: 0 },
  title: { ...fonts.display, fontSize: 40, lineHeight: 44, letterSpacing: -1.3, marginTop: 22 },
  text: { fontSize: 17, lineHeight: 24, marginTop: 12 },
  primary: { height: 54, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 17, letterSpacing: -0.2 },
  secondary: { alignItems: 'center', paddingVertical: 14 },
  secondaryText: { fontSize: 15.5, textDecorationLine: 'underline' },
});
