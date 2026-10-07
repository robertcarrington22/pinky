import { FragmentMono_400Regular } from '@expo-google-fonts/fragment-mono';
import {
  InstrumentSans_500Medium,
  InstrumentSans_600SemiBold,
  InstrumentSans_700Bold,
  useFonts,
} from '@expo-google-fonts/instrument-sans';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { usePalette } from '@/theme';

// Registers the auto check-in background task; must load before the app renders.
import '@/features/autopin/autopin';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

// Show the "At Lucali?" nudge even if the app happens to be open.
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  });
}

export default function RootLayout() {
  const p = usePalette();
  const [loaded, error] = useFonts({ InstrumentSans_500Medium, InstrumentSans_600SemiBold, InstrumentSans_700Bold, FragmentMono_400Regular });

  useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync().catch(() => undefined);
  }, [loaded, error]);

  if (!loaded && !error) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: p.bg }}>
      <StatusBar style={p.scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: p.bg } }} />
    </GestureHandlerRootView>
  );
}
