// Three tabs: Home (your New York), Map (where the app opens), Friends. In the live app you
// sign in first (app/sign-in.tsx); someone new then goes through first run (app/welcome.tsx).
import { Redirect, Tabs } from 'expo-router';
import { useState } from 'react';

import { LIVE } from '@/data/live/config';
import { useSession } from '@/data/live/session';
import { onboarding } from '@/data/onboarding';
import { TabBar } from '@/features/tabs/TabBar';

export default function TabsLayout() {
  const [isNew] = useState(() => !onboarding.done());
  const session = useSession();
  if (LIVE && session.status === 'loading') return null;
  if (LIVE && session.status !== 'ready') return <Redirect href="/sign-in" />;
  if (isNew) return <Redirect href="/welcome" />;
  return (
    <Tabs
      initialRouteName="index"
      screenOptions={{ headerShown: false }}
      tabBar={(props) => <TabBar state={props.state} navigation={props.navigation as never} />}
    >
      <Tabs.Screen name="home" />
      <Tabs.Screen name="index" />
      <Tabs.Screen name="friends" />
    </Tabs>
  );
}
