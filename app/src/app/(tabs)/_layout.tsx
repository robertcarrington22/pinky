// Three tabs: Home (your New York), Map (where the app opens), Friends. Someone new goes
// through first run (app/welcome.tsx) before any of them.
import { Redirect, Tabs } from 'expo-router';
import { useState } from 'react';

import { onboarding } from '@/data/onboarding';
import { TabBar } from '@/features/tabs/TabBar';

export default function TabsLayout() {
  const [isNew] = useState(() => !onboarding.done());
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
