// Notifications (proposal 5, Oct 21, 2026; migration *_notifications.sql). This phone's Expo push
// token goes in push_tokens once you've allowed notifications, so the server can tell you when a
// friend sends you a place, and on Sunday mornings, how your week went. Two switches
// (notify_prefs), both on until you turn one off. Nothing is asked for until you flip one on
// (or allow notifications for auto check-in).
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { supabase } from './client';

export type NotifyPrefs = { sends: boolean; weekly: boolean };

const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;

/** Save this phone's push token if notifications are already allowed. Never asks. */
export async function registerPush(): Promise<boolean> {
  if (Platform.OS === 'web' || !projectId) return false;
  const perm = await Notifications.getPermissionsAsync().catch(() => null);
  if (!perm?.granted) return false;
  const { data: s } = await supabase.auth.getSession();
  const me = s.session?.user.id;
  if (!me) return false;
  const token = await Notifications.getExpoPushTokenAsync({ projectId }).catch(() => null);
  if (!token?.data) return false;
  const { error } = await supabase
    .from('push_tokens')
    .upsert({ user_id: me, token: token.data, platform: Platform.OS === 'ios' ? 'ios' : 'android', updated_at: new Date().toISOString() }, { onConflict: 'user_id,token' });
  return !error;
}

/** Ask to allow notifications (iOS shows its prompt once), then save the token. */
export async function allowPush(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const perm = await Notifications.requestPermissionsAsync().catch(() => null);
  if (!perm?.granted) return false;
  return registerPush();
}

export async function getNotifyPrefs(): Promise<NotifyPrefs> {
  const { data } = await supabase.from('notify_prefs').select('sends, weekly').maybeSingle();
  return { sends: data?.sends ?? true, weekly: data?.weekly ?? true };
}

export async function setNotifyPrefs(prefs: NotifyPrefs): Promise<boolean> {
  const { data: s } = await supabase.auth.getSession();
  const me = s.session?.user.id;
  if (!me) return false;
  const { error } = await supabase.from('notify_prefs').upsert({ user_id: me, ...prefs, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  return !error;
}
