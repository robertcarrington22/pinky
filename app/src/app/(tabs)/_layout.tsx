// Three tabs: Home (your New York), Map (where the app opens), Friends.
import { Tabs } from 'expo-router';

import { TabBar } from '@/features/tabs/TabBar';

export default function TabsLayout() {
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
