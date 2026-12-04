// Three tabs: Home (where the app opens), Map, Friends. In the live app you
// sign in first (app/sign-in.tsx); someone new then goes through first run (app/welcome.tsx).
import { Redirect, Tabs, router, usePathname } from 'expo-router';
import { useContext, useEffect, useState } from 'react';

import { LIVE } from '@/data/live/config';
import { useSession } from '@/data/live/session';
import { invites } from '@/data/invite';
import { shares } from '@/data/shared';
import { onboarding } from '@/data/onboarding';
import { hasMapRequest } from '@/features/map/openOnMap';
import { LaunchPath } from '@/features/tabs/launch';
import { TabBar } from '@/features/tabs/TabBar';

// The app opens on Home (Robert, Oct 12, 2026). Only the first time this layout renders in a
// launch: after that, "/" is the Map tab like any other tab.
const launch = { done: false };

export default function TabsLayout() {
  const [isNew] = useState(() => !onboarding.done());
  const session = useSession();
  const pathname = usePathname();
  // Where the launch started (read by the root layout, which mounts once). Not this layout's
  // own first path: it can mount later, from a friend's "See their map", and while the session
  // loads the path falls back to "/".
  const launchedAt = useContext(LaunchPath);
  const ready = !(LIVE && session.status !== 'ready') && !isNew;
  // An invite you opened before signing in goes first (app/i.tsx). Not to Home either when
  // something is waiting to open on the map (an invite you just said yes to).
  const invite = ready ? invites.pending() : null;
  // Something shared into Pinky before you signed in (app/save.tsx).
  const shared = ready && !invite ? shares.pending() : null;
  const goHome = ready && !invite && !shared && !launch.done && launchedAt === '/' && pathname === '/' && !hasMapRequest();
  useEffect(() => {
    if (!ready) return;
    launch.done = true;
    if (goHome) router.replace('/home');
  }, [ready, goHome]);
  if (LIVE && session.status === 'loading') return null;
  if (LIVE && session.status !== 'ready') return <Redirect href="/sign-in" />;
  if (isNew) return <Redirect href="/welcome" />;
  if (invite) return <Redirect href={{ pathname: '/i', params: { c: invite } }} />;
  if (shared) return <Redirect href="/save" />;
  if (goHome) return null;
  return (
    <Tabs
      initialRouteName="home"
      screenOptions={{ headerShown: false }}
      tabBar={(props) => <TabBar state={props.state} navigation={props.navigation as never} />}
    >
      <Tabs.Screen name="home" />
      <Tabs.Screen name="index" />
      <Tabs.Screen name="friends" />
    </Tabs>
  );
}
