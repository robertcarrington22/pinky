// A short native choice: "Delete your account?", "Block Mo?", report reasons. iPhone shows
// Apple's alert with the buttons stacked; the web preview has its own (choose.web.ts).
import { Alert } from 'react-native';

export type Choice = { label: string; destructive?: boolean; cancel?: boolean; onPress?: () => void };

export function choose(title: string, message: string | undefined, choices: Choice[]) {
  Alert.alert(
    title,
    message,
    choices.map((c) => ({ text: c.label, style: c.cancel ? 'cancel' : c.destructive ? 'destructive' : 'default', onPress: c.onPress })),
  );
}
