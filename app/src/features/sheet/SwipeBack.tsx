// Swipe in from the left edge to go back, like iOS navigation: it does exactly what the open
// sheet's X does (Robert, Oct 12, 2026: drop a pin, then swipe back to the map). A narrow strip
// on the left edge catches the swipe so the rest of the map still pans freely.
import * as Haptics from 'expo-haptics';
import { Platform, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

const EDGE = 22;

export function SwipeBack({ onBack, top = 0, bottom = 0 }: { onBack: () => void; top?: number; bottom?: number }) {
  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX(12)
    .failOffsetY([-24, 24])
    .onEnd((e) => {
      if (e.translationX < 70 && e.velocityX < 600) return;
      if (Platform.OS !== 'web') Haptics.selectionAsync();
      onBack();
    });
  return (
    <GestureDetector gesture={pan}>
      <View style={[styles.edge, { top, bottom }]} collapsable={false} />
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  edge: { position: 'absolute', left: 0, width: EDGE, zIndex: 50 },
});
