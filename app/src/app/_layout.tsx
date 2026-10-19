import { Gloock_400Regular } from '@expo-google-fonts/gloock';
import { HedvigLettersSans_400Regular } from '@expo-google-fonts/hedvig-letters-sans';
import { HedvigLettersSerif_400Regular, useFonts } from '@expo-google-fonts/hedvig-letters-serif';
import { Stack, usePathname } from 'expo-router';
import { ShareIntentProvider } from 'expo-share-intent';
import * as SplashScreen from 'expo-splash-screen';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { LaunchPath } from '@/features/tabs/launch';
import { UndoBar } from '@/features/undo/UndoBar';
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
  const [launchedAt] = useState(usePathname());
  const [loaded, error] = useFonts({ HedvigLettersSerif_400Regular, HedvigLettersSans_400Regular, Gloock_400Regular });

  useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync().catch(() => undefined);
  }, [loaded, error]);

  if (!loaded && !error) return null;
  return (
    // Share → Pinky (app/save.tsx) reads what was shared through this; off on web.
    <ShareIntentProvider>
    <LaunchPath.Provider value={launchedAt}>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: p.bg }}>
        <StatusBar style={p.scheme === 'dark' ? 'light' : 'dark'} />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: p.bg } }} />
        <UndoBar />
      </GestureHandlerRootView>
    </LaunchPath.Provider>
    </ShareIntentProvider>
  );
}
